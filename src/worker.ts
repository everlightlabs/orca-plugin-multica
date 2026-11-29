// Orca trusted-worker for Multica.
// Answers panel requests, manages the status bar count, and bridges Multica issues
// to Orca's worktree and agent launch flows (respecting Orca's canonical default agent
// and Chat | CLI surface preferences).
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import {
  buildAgentPrompt,
  buildIssueBranchName,
  MulticaClient,
  openInDesktopApp,
  parseOpenStatuses,
  type CliRunner
} from './multica-client.ts'
import { OrcaCliClient, OrcaCliUnavailableError } from './orca-cli.ts'
import type {
  LaunchSurface,
  OpenTarget,
  OrcaInstalledAgent,
  OrcaProjectOption,
  OrcaWorkspaceOption
} from './protocol.ts'

const REPO_MAP_KEY = 'projectRepoMap'
const POLL_INTERVAL_MS = 5 * 60 * 1000

let injectedRunner: CliRunner | undefined
let injectedOrcaRunner: CliRunner | undefined
let pollTimer: ReturnType<typeof setInterval> | null = null
let startupTimer: ReturnType<typeof setTimeout> | null = null

/** Test hook: injects a stub Multica CLI runner so worker tests never shell out to the real CLI. */
export function setCliRunnerForTests(runner: CliRunner | undefined): void {
  injectedRunner = runner
}

/** Test hook: injects a stub Orca CLI runner so worker tests never shell out to the real Orca CLI. */
export function setOrcaCliRunnerForTests(runner: CliRunner | undefined): void {
  injectedOrcaRunner = runner
}

type PluginSettings = {
  cliPath: string
  workspaceSlug: string
  defaultProjectFilter: string
  openTarget: OpenTarget
  openStatuses: string[]
}

async function readSettings(orca: OrcaWorkerApi): Promise<PluginSettings> {
  const raw = await orca.settings.get()
  return {
    cliPath: typeof raw.cliPath === 'string' ? raw.cliPath : '',
    workspaceSlug:
      typeof raw.workspaceSlug === 'string' && raw.workspaceSlug.trim()
        ? raw.workspaceSlug.trim()
        : '',
    defaultProjectFilter:
      typeof raw.defaultProjectFilter === 'string' ? raw.defaultProjectFilter.trim() : '',
    openTarget: raw.openTarget === 'desktop' ? 'desktop' : 'web',
    openStatuses: parseOpenStatuses(typeof raw.openStatuses === 'string' ? raw.openStatuses : undefined)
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

async function makeClient(
  orca: OrcaWorkerApi
): Promise<{ client: MulticaClient; orcaCli: OrcaCliClient; settings: PluginSettings }> {
  const settings = await readSettings(orca)
  const client = new MulticaClient({
    cliPath: settings.cliPath,
    workspaceSlug: settings.workspaceSlug,
    openStatuses: settings.openStatuses,
    runner: injectedRunner
  })
  const orcaCli = new OrcaCliClient({ runner: injectedOrcaRunner })
  return { client, orcaCli, settings }
}

async function resolveTargetAgent(
  orcaCli: OrcaCliClient,
  requestedAgent: string | undefined,
  signal?: AbortSignal
): Promise<{ id: string; label: string }> {
  const explicit = requestedAgent?.trim()
  if (explicit && explicit !== 'orca-default') {
    return { id: explicit, label: explicit }
  }
  try {
    const { defaultAgent } = await orcaCli.listInstalledAgents(signal)
    if (defaultAgent) {
      return { id: defaultAgent.id, label: defaultAgent.name }
    }
  } catch {
    // Fall back below if Orca CLI is unavailable.
  }
  return { id: 'claude', label: 'Claude' }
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
    const { client, orcaCli, settings } = await makeClient(orca)
    const [
      workspace,
      currentUser,
      projects,
      orcaProjectsResult,
      orcaWorkspacesResult,
      installedResult,
      projectRepoMap
    ] = await Promise.all([
      client.resolveWorkspace(signal),
      client.getCurrentUser(signal),
      client.listProjects(signal),
      orca.host.call('project.list', undefined, { signal }).catch(() => ({ projects: [], truncated: false })),
      orca.host.call('workspace.list', undefined, { signal }).catch(() => ({ workspaces: [], truncated: false })),
      orcaCli
        .listInstalledAgents(signal)
        .catch((): { agents: OrcaInstalledAgent[]; defaultAgent: OrcaInstalledAgent | null } => ({
          agents: [],
          defaultAgent: null
        })),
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
      installedAgents: installedResult.agents,
      orcaDefaultAgent: installedResult.defaultAgent,
      defaultProjectFilter: settings.defaultProjectFilter,
      openTarget: settings.openTarget,
      openStatuses: settings.openStatuses,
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
    const { client, orcaCli } = await makeClient(orca)
    const [issue, targetAgent] = await Promise.all([
      client.getIssue(input.identifier, { signal, includeComments: false }),
      resolveTargetAgent(orcaCli, input.agent, signal)
    ])
    const branchName = buildIssueBranchName(issue.identifier, issue.title)
    const prompt = buildAgentPrompt(issue)

    let workspaceId = ''
    let terminalId: string | undefined
    let handle: string | undefined
    let surface: LaunchSurface = 'unknown'

    try {
      const created = await orcaCli.createWorktreeWithAgent(
        {
          projectId: input.projectId,
          ...(input.hostId ? { hostId: input.hostId } : {}),
          name: branchName,
          ...(input.baseBranch?.trim() ? { baseBranch: input.baseBranch.trim() } : {}),
          agent: targetAgent.id,
          prompt,
          comment: `${issue.identifier}: ${issue.title}`
        },
        signal
      )
      workspaceId = created.workspaceId
      handle = created.handle
      surface = created.surface
    } catch (error) {
      if (!(error instanceof OrcaCliUnavailableError)) throw error
      orca.log(`${error.message} Falling back to Host API workspace.create.`)
      const created = await orca.host.call(
        'workspace.create',
        {
          projectId: input.projectId,
          ...(input.hostId ? { hostId: input.hostId } : {}),
          name: branchName,
          ...(input.baseBranch?.trim() ? { baseBranch: input.baseBranch.trim() } : {}),
          agent: targetAgent.id,
          prompt,
          open: true
        },
        { signal }
      )
      workspaceId = created.workspaceId
      terminalId = created.terminalId
      surface = 'terminal'
    }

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

    const surfaceLabel = surface === 'chat' ? ' chat' : surface === 'terminal' ? ' terminal' : ''
    await orca.host
      .call('notifications.show', {
        title: `Started ${issue.identifier}`,
        body: `Created worktree "${branchName}" and launched ${targetAgent.label}${surfaceLabel}.`
      })
      .catch(() => {})

    return {
      workspaceId,
      ...(terminalId ? { terminalId } : {}),
      ...(handle ? { handle } : {}),
      branchName,
      agent: targetAgent.label,
      surface,
      statusUpdated
    }
  })

  orca.panels.handle('multica.workspace.launchAgent', async (input, { signal }) => {
    const { client, orcaCli } = await makeClient(orca)
    const [issue, targetAgent] = await Promise.all([
      client.getIssue(input.identifier, { signal, includeComments: false }),
      resolveTargetAgent(orcaCli, input.agent, signal)
    ])
    const prompt = buildAgentPrompt(issue)

    let terminalId: string | undefined
    let handle: string | undefined
    let surface: LaunchSurface = 'unknown'

    try {
      const launched = await orcaCli.launchAgentInWorkspace(
        {
          workspaceId: input.workspaceId,
          agent: targetAgent.id,
          prompt
        },
        signal
      )
      handle = launched.handle
      surface = launched.surface
    } catch (error) {
      if (!(error instanceof OrcaCliUnavailableError)) throw error
      orca.log(`${error.message} Falling back to Host API agent.launch.`)
      const launched = await orca.host.call(
        'agent.launch',
        {
          workspaceId: input.workspaceId,
          agent: targetAgent.id,
          prompt
        },
        { signal }
      )
      await orca.host.call('workspace.open', { workspaceId: input.workspaceId }, { signal }).catch(() => {})
      terminalId = launched.terminalId
      surface = 'terminal'
    }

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
      ...(terminalId ? { terminalId } : {}),
      ...(handle ? { handle } : {}),
      agent: targetAgent.label,
      surface,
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
