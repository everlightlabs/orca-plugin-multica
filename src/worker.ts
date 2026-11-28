// Orca trusted-worker for Multica.
// Answers panel requests, manages the status bar count, and bridges Multica issues
// to Orca's workspace/worktree and agent launch APIs.
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import {
  buildAgentPrompt,
  buildIssueBranchName,
  MulticaClient,
  openInDesktopApp,
  type CliRunner
} from './multica-client.ts'
import type { OpenTarget, OrcaProjectOption, OrcaWorkspaceOption } from './protocol.ts'

const REPO_MAP_KEY = 'projectRepoMap'
const POLL_INTERVAL_MS = 5 * 60 * 1000

let injectedRunner: CliRunner | undefined
let pollTimer: ReturnType<typeof setInterval> | null = null
let startupTimer: ReturnType<typeof setTimeout> | null = null

/** Test hook: injects a stub CLI runner so worker tests never shell out to the real CLI. */
export function setCliRunnerForTests(runner: CliRunner | undefined): void {
  injectedRunner = runner
}

type PluginSettings = {
  cliPath: string
  workspaceSlug: string
  defaultAgent: string
  defaultProjectFilter: string
  openTarget: OpenTarget
}

async function readSettings(orca: OrcaWorkerApi): Promise<PluginSettings> {
  const raw = await orca.settings.get()
  return {
    cliPath: typeof raw.cliPath === 'string' ? raw.cliPath : '',
    workspaceSlug:
      typeof raw.workspaceSlug === 'string' && raw.workspaceSlug.trim()
        ? raw.workspaceSlug.trim()
        : '',
    defaultAgent:
      typeof raw.defaultAgent === 'string' && raw.defaultAgent.trim()
        ? raw.defaultAgent.trim()
        : 'claude',
    defaultProjectFilter:
      typeof raw.defaultProjectFilter === 'string' ? raw.defaultProjectFilter.trim() : '',
    openTarget: raw.openTarget === 'desktop' ? 'desktop' : 'web'
  }
}

async function readRepoMap(orca: OrcaWorkerApi): Promise<Record<string, string>> {
  const stored = await orca.storage.get(REPO_MAP_KEY)
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  const map: Record<string, string> = {}
  for (const [k, v] of Object.entries(stored)) {
    if (typeof v === 'string') map[k] = v
  }
  return map
}

async function saveRepoMapping(
  orca: OrcaWorkerApi,
  multicaProjectId: string | null,
  orcaProjectId: string
): Promise<void> {
  if (!multicaProjectId) return
  const current = await readRepoMap(orca)
  current[multicaProjectId] = orcaProjectId
  await orca.storage.set(REPO_MAP_KEY, current as JsonValue)
}

async function makeClient(orca: OrcaWorkerApi): Promise<{ client: MulticaClient; settings: PluginSettings }> {
  const settings = await readSettings(orca)
  const client = new MulticaClient({
    cliPath: settings.cliPath,
    workspaceSlug: settings.workspaceSlug,
    runner: injectedRunner
  })
  return { client, settings }
}

async function refreshStatusBar(orca: OrcaWorkerApi, signal?: AbortSignal): Promise<number> {
  try {
    const { client } = await makeClient(orca)
    const result = await client.listIssues({ status: 'in_progress', limit: 50 }, signal)
    const count = result.issues.length
    await orca.host.call('statusBar.update', {
      id: 'multica-active',
      text: count > 0 ? `Multica (${count})` : 'Multica',
      tone: count > 0 ? 'accent' : 'neutral',
      tooltip: `${count} Multica issue${count === 1 ? '' : 's'} in progress — click to refresh`
    })
    orca.panels.post('multica.refreshed', { activeCount: count, refreshedAt: Date.now() })
    return count
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    orca.log(`statusBar refresh skipped: ${message}`)
    return 0
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('multica.bootstrap', async (_input, { signal }) => {
    const { client, settings } = await makeClient(orca)
    const [workspace, currentUser, projects, orcaProjectsResult, orcaWorkspacesResult, projectRepoMap] =
      await Promise.all([
        client.resolveWorkspace(signal),
        client.getCurrentUser(signal),
        client.listProjects(signal),
        orca.host.call('project.list', undefined, { signal }).catch(() => ({ projects: [], truncated: false })),
        orca.host.call('workspace.list', undefined, { signal }).catch(() => ({ workspaces: [], truncated: false })),
        readRepoMap(orca)
      ])

    await client.loadMembers(signal)

    const orcaProjects: OrcaProjectOption[] = orcaProjectsResult.projects
      .filter((p) => p.kind === 'git' && !p.hidden)
      .map((p) => ({
        id: p.id,
        name: p.name,
        path: p.path,
        hostId: p.hostId
      }))

    const orcaWorkspaces: OrcaWorkspaceOption[] = orcaWorkspacesResult.workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      projectId: w.projectId ?? null,
      branch: w.branch,
      hostId: w.hostId
    }))

    return {
      workspaceSlug: workspace.slug,
      workspaceName: workspace.name,
      currentUser,
      projects,
      orcaProjects,
      orcaWorkspaces,
      projectRepoMap,
      defaultAgent: settings.defaultAgent,
      defaultProjectFilter: settings.defaultProjectFilter,
      openTarget: settings.openTarget,
      cliPath: client.cliPath
    }
  })

  orca.panels.handle('multica.issues.list', async (input, { signal }) => {
    const { client } = await makeClient(orca)
    return client.listIssues(input ?? {}, signal)
  })

  orca.panels.handle('multica.issues.get', async ({ identifier }, { signal }) => {
    const { client } = await makeClient(orca)
    const issue = await client.getIssue(identifier, signal)
    return { issue }
  })

  orca.panels.handle('multica.issues.setStatus', async ({ identifier, status }, { signal }) => {
    const { client } = await makeClient(orca)
    const updated = await client.setIssueStatus(identifier, status, signal)
    void refreshStatusBar(orca)
    return updated
  })

  orca.panels.handle('multica.issues.addComment', async ({ identifier, content }, { signal }) => {
    const trimmed = content.trim()
    if (!trimmed) {
      const error = new Error('Comment cannot be empty.') as Error & { code: string }
      error.code = 'invalid_params'
      throw error
    }
    const { client } = await makeClient(orca)
    const comment = await client.addComment(identifier, trimmed, signal)
    return { comment }
  })

  orca.panels.handle('multica.worktree.start', async (input, { signal }) => {
    const { client, settings } = await makeClient(orca)
    const issue = await client.getIssue(input.identifier, { signal, includeComments: false })
    const branchName = buildIssueBranchName(issue.identifier, issue.title)
    const prompt = buildAgentPrompt(issue)
    const agent = input.agent?.trim() || settings.defaultAgent

    const created = await orca.host.call(
      'workspace.create',
      {
        projectId: input.projectId,
        ...(input.hostId ? { hostId: input.hostId } : {}),
        name: branchName,
        ...(input.baseBranch?.trim() ? { baseBranch: input.baseBranch.trim() } : {}),
        agent,
        prompt,
        open: true
      },
      { signal }
    )

    await saveRepoMapping(orca, issue.projectId, input.projectId)

    let statusUpdated = false
    if (input.markInProgress && issue.status !== 'in_progress') {
      try {
        await client.setIssueStatus(issue.identifier, 'in_progress', signal)
        statusUpdated = true
        void refreshStatusBar(orca)
      } catch (error) {
        orca.log(
          `Created worktree for ${issue.identifier}, but status update failed: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }
    }

    await orca.host
      .call('notifications.show', {
        title: `Started ${issue.identifier}`,
        body: `Created worktree "${branchName}" and launched ${agent}.`
      })
      .catch(() => {})

    return {
      workspaceId: created.workspaceId,
      ...(created.terminalId ? { terminalId: created.terminalId } : {}),
      branchName,
      statusUpdated
    }
  })

  orca.panels.handle('multica.workspace.launchAgent', async (input, { signal }) => {
    const { client, settings } = await makeClient(orca)
    const issue = await client.getIssue(input.identifier, { signal, includeComments: false })
    const prompt = buildAgentPrompt(issue)
    const agent = input.agent?.trim() || settings.defaultAgent

    const launched = await orca.host.call(
      'agent.launch',
      {
        workspaceId: input.workspaceId,
        agent,
        prompt
      },
      { signal }
    )

    await orca.host.call('workspace.open', { workspaceId: input.workspaceId }, { signal }).catch(() => {})

    let statusUpdated = false
    if (input.markInProgress && issue.status !== 'in_progress') {
      try {
        await client.setIssueStatus(issue.identifier, 'in_progress', signal)
        statusUpdated = true
        void refreshStatusBar(orca)
      } catch (error) {
        orca.log(
          `Launched agent for ${issue.identifier}, but status update failed: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }
    }

    return {
      workspaceId: input.workspaceId,
      terminalId: launched.terminalId,
      statusUpdated
    }
  })

  orca.panels.handle('multica.workspace.open', async ({ workspaceId }, { signal }) => {
    return orca.host.call('workspace.open', { workspaceId }, { signal })
  })

  orca.panels.handle('multica.issues.openDesktop', async ({ url }, { signal }) => {
    const desktopUrl = await openInDesktopApp(url, injectedRunner, signal)
    return { opened: true as const, desktopUrl }
  })

  orca.commands.register('multica.refresh', async (_args, { signal }) => {
    const count = await refreshStatusBar(orca, signal)
    return `Multica refreshed (${count} in progress)`
  })

  // Keep status bar fresh in live Orca; timers are unref'd and cleared in deactivate().
  if (!injectedRunner) {
    startupTimer = setTimeout(() => {
      void refreshStatusBar(orca)
    }, 500)
    ;(startupTimer as unknown as { unref?: () => void }).unref?.()

    pollTimer = setInterval(() => {
      void refreshStatusBar(orca)
    }, POLL_INTERVAL_MS)
    ;(pollTimer as unknown as { unref?: () => void }).unref?.()
  }
}

export function deactivate(): void {
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}
