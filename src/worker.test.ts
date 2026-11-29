// Unit tests for the Multica CLI adapter and Orca worker handlers.
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import {
  buildAgentPrompt,
  buildDesktopIssueUrl,
  buildIssueBranchName,
  buildIssueUrl,
  parseOpenStatuses,
  type CliRunner
} from './multica-client.ts'
import * as workerModule from './worker.ts'

afterEach(() => {
  workerModule.setCliRunnerForTests(undefined)
  workerModule.setOrcaCliRunnerForTests(undefined)
})

function createStubOrcaRunner(overrides?: {
  calls?: { binary: string; args: readonly string[] }[]
  defaultAgentId?: string
}): CliRunner {
  const calls = overrides?.calls ?? []
  const defaultId = overrides?.defaultAgentId ?? 'antigravity'
  return async (binary, args) => {
    calls.push({ binary, args: [...args] })
    const cmd = args.slice(0, 2).join(' ')
    if (cmd === 'agent installed') {
      return {
        code: 0,
        stdout: JSON.stringify({
          ok: true,
          result: {
            agents: [
              { id: 'claude', name: 'Claude', default: defaultId === 'claude' },
              { id: 'codex', name: 'Codex', default: defaultId === 'codex' },
              { id: 'antigravity', name: 'Antigravity', default: defaultId === 'antigravity' }
            ]
          }
        }),
        stderr: ''
      }
    }
    if (cmd === 'worktree create') {
      return {
        code: 0,
        stdout: JSON.stringify({
          ok: true,
          result: {
            worktree: { id: 'repo-1::/workspace/acme-app.mul-142' },
            launch: {
              outcome: { kind: 'structured', handle: 'session-chat-1' },
              receipt: { detail: 'opened as chat per user setting' }
            }
          }
        }),
        stderr: ''
      }
    }
    if (cmd === 'agent launch') {
      return {
        code: 0,
        stdout: JSON.stringify({
          ok: true,
          result: {
            launch: {
              outcome: { kind: 'structured', handle: 'session-chat-2' },
              receipt: { detail: 'opened as chat per user setting' }
            }
          }
        }),
        stderr: ''
      }
    }
    return { code: 1, stdout: '', stderr: `Unhandled test Orca CLI command: ${args.join(' ')}` }
  }
}

function createStubRunner(overrides?: {
  calls?: { binary: string; args: readonly string[]; stdin?: string }[]
}): CliRunner {
  const calls = overrides?.calls ?? []
  return async (binary, args, options) => {
    calls.push({ binary, args: [...args], stdin: options?.stdin })
    const cmd = args.slice(0, 2).join(' ')
    if (cmd === 'config list') {
      return {
        code: 0,
        stdout: [
          'app_url: https://multica.ai',
          'workspace_id: 11111111-1111-1111-1111-111111111111'
        ].join('\n'),
        stderr: ''
      }
    }
    if (cmd === 'workspace list') {
      return {
        code: 0,
        stdout: JSON.stringify([
          { id: '11111111-1111-1111-1111-111111111111', name: 'Acme Corp', slug: 'acme' }
        ]),
        stderr: ''
      }
    }
    if (cmd === 'user profile') {
      return {
        code: 0,
        stdout: JSON.stringify({ id: 'u-alex', name: 'Alex Rivera', email: 'alex@example.com' }),
        stderr: ''
      }
    }
    if (cmd === 'project list') {
      return {
        code: 0,
        stdout: JSON.stringify([
          {
            id: 'proj-ops',
            title: 'Platform Engineering',
            icon: '⚙️',
            status: 'in_progress',
            issue_count: 5,
            done_count: 2
          }
        ]),
        stderr: ''
      }
    }
    if (cmd === 'workspace member') {
      return {
        code: 0,
        stdout: JSON.stringify([
          { id: 'm-1', user_id: 'u-alex', name: 'Alex Rivera', email: 'alex@example.com', role: 'owner' }
        ]),
        stderr: ''
      }
    }
    if (cmd === 'issue list') {
      return {
        code: 0,
        stdout: JSON.stringify({
          issues: [
            {
              id: 'iss-1',
              identifier: 'MUL-142',
              number: 142,
              title: 'Build Orca Multica plugin',
              status: 'in_progress',
              priority: 'high',
              project_id: 'proj-ops',
              assignee_id: 'u-alex',
              updated_at: '2026-11-24T19:00:00Z'
            },
            {
              id: 'iss-2',
              identifier: 'MUL-141',
              number: 141,
              title: 'Completed cleanup task',
              status: 'done',
              priority: 'low',
              project_id: 'proj-ops',
              assignee_id: 'u-alex',
              updated_at: '2026-11-24T18:00:00Z'
            }
          ],
          total: 2,
          has_more: false
        }),
        stderr: ''
      }
    }
    if (cmd === 'issue search') {
      return {
        code: 0,
        stdout: JSON.stringify([
          {
            id: 'iss-1',
            identifier: 'MUL-142',
            number: 142,
            title: 'Build Orca Multica plugin',
            status: 'in_progress',
            priority: 'high',
            project_id: 'proj-ops',
            assignee_id: 'u-alex',
            updated_at: '2026-11-24T19:00:00Z'
          }
        ]),
        stderr: ''
      }
    }
    if (cmd === 'issue get') {
      return {
        code: 0,
        stdout: JSON.stringify({
          id: 'iss-1',
          identifier: 'MUL-142',
          number: 142,
          title: 'Build Orca Multica plugin',
          description: '## Scope\nWire Multica into Orca sidebar.',
          status: 'todo',
          priority: 'high',
          project_id: 'proj-ops',
          assignee_id: 'u-alex',
          updated_at: '2026-11-24T19:00:00Z'
        }),
        stderr: ''
      }
    }
    if (cmd === 'issue comment' && args[2] === 'list') {
      return {
        code: 0,
        stdout: JSON.stringify([
          {
            id: 'c-1',
            author_id: 'u-alex',
            content: 'Use --no-start when updating status from Orca.',
            created_at: '2026-11-24T19:05:00Z',
            reply_count: 0,
            resolved_at: null
          }
        ]),
        stderr: ''
      }
    }
    if (cmd === 'issue comment' && args[2] === 'add') {
      return {
        code: 0,
        stdout: JSON.stringify({
          id: 'c-2',
          author_id: 'u-alex',
          content: options?.stdin ?? '',
          created_at: '2026-11-24T19:15:00Z',
          reply_count: 0,
          resolved_at: null
        }),
        stderr: ''
      }
    }
    if (cmd === 'issue status') {
      return { code: 0, stdout: JSON.stringify({ ok: true }), stderr: '' }
    }
    return { code: 1, stdout: '', stderr: `Unhandled test CLI command: ${args.join(' ')}` }
  }
}

test('helper functions build clean URLs, branch names, and prompts', () => {
  assert.equal(
    buildIssueUrl('acme', 'MUL-142'),
    'https://multica.ai/acme/issues/MUL-142'
  )
  assert.equal(
    buildIssueUrl('', 'MUL-142', 'https://multica.internal.example/'),
    'https://multica.internal.example/issues/MUL-142'
  )
  assert.equal(
    buildDesktopIssueUrl('https://multica.ai/acme/issues/MUL-142'),
    'multica://open/issue?url=https%3A%2F%2Fmultica.ai%2Facme%2Fissues%2FMUL-142'
  )
  assert.throws(() => buildDesktopIssueUrl('javascript:alert(1)'), /non-HTTP/)
  assert.deepEqual(parseOpenStatuses(''), ['todo', 'in_progress', 'in_review', 'blocked'])
  assert.deepEqual(parseOpenStatuses(' Todo, in_progress, blocked, todo '), [
    'todo',
    'in_progress',
    'blocked'
  ])
  assert.equal(
    buildIssueBranchName('MUL-142', 'API: Add Webhook Retry Backoff for Failed Event Deliveries!'),
    'mul-142-api-add-webhook-retry-backoff-for'
  )
  const prompt = buildAgentPrompt({
    identifier: 'MUL-142',
    title: 'Build Orca Multica plugin',
    url: 'https://multica.ai/acme/issues/MUL-142'
  })
  assert.match(prompt, /Work on Multica issue MUL-142: Build Orca Multica plugin/)
  assert.match(prompt, /multica issue get MUL-142/)
  assert.match(prompt, /multica issue comment list MUL-142/)
})

test('bootstraps workspace, filters open issues, and starts a worktree with canonical Orca default & chat surface', async () => {
  const cliCalls: { binary: string; args: readonly string[]; stdin?: string }[] = []
  const orcaCalls: { binary: string; args: readonly string[] }[] = []
  workerModule.setCliRunnerForTests(createStubRunner({ calls: cliCalls }))
  workerModule.setOrcaCliRunnerForTests(createStubOrcaRunner({ calls: orcaCalls }))

  const host = mockHost({
    results: {
      'project.list': {
        projects: [
          {
            id: 'repo-1',
            name: 'acme-app',
            kind: 'git',
            hostId: 'local',
            path: '/workspace/acme-app'
          }
        ],
        truncated: false
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-1',
            kind: 'worktree',
            name: 'main',
            projectId: 'repo-1',
            path: '/workspace/acme-app',
            branch: 'main',
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'notifications.show': { delivered: true },
      'statusBar.update': { ok: true }
    }
  })

  const worker = await mountWorker(workerModule, { host })

  const boot = await worker.request('multica.bootstrap')
  assert.equal(boot.workspaceSlug, 'acme')
  assert.equal(boot.currentUser?.name, 'Alex Rivera')
  assert.equal(boot.projects.length, 1)
  assert.equal(boot.orcaProjects.length, 1)
  assert.equal(boot.orcaDefaultAgent?.id, 'antigravity')
  assert.equal(boot.installedAgents.length, 3)

  const listed = await worker.request('multica.issues.list', { status: 'open' })
  assert.equal(listed.issues.length, 1)
  assert.equal(listed.issues[0].identifier, 'MUL-142')
  assert.equal(listed.issues[0].assigneeName, 'Alex Rivera')

  // Verify server-side open status filter & JSON user profile flags were passed.
  const profileCall = cliCalls.find((c) => c.args[0] === 'user' && c.args[1] === 'profile')
  assert.ok(profileCall?.args.includes('--output'), 'user profile get should request JSON')
  const listCall = cliCalls.find((c) => c.args[0] === 'issue' && c.args[1] === 'list')
  assert.ok(
    listCall?.args.includes('todo,in_progress,in_review,blocked'),
    'default open filter should exclude backlog and query todo,in_progress,in_review,blocked'
  )

  // Omit `agent` so worker resolves Orca's canonical default (`antigravity`) and honors Chat|CLI setting.
  const started = await worker.request('multica.worktree.start', {
    identifier: 'MUL-142',
    projectId: 'repo-1',
    hostId: 'local',
    markInProgress: true
  })
  assert.equal(started.workspaceId, 'repo-1::/workspace/acme-app.mul-142')
  assert.equal(started.handle, 'session-chat-1')
  assert.equal(started.agent, 'Antigravity')
  assert.equal(started.surface, 'chat')
  assert.equal(started.statusUpdated, true)
  assert.equal(started.branchName, 'mul-142-build-orca-multica-plugin')

  const createCall = orcaCalls.find((c) => c.args[0] === 'worktree' && c.args[1] === 'create')
  assert.ok(createCall, 'expected orca worktree create CLI call')
  assert.ok(createCall.args.includes('--no-parent'))
  assert.ok(createCall.args.includes('--activate'))
  assert.ok(createCall.args.includes('antigravity'))
  assert.equal(createCall.args.includes('--surface'), false, 'must not override Orca Chat|CLI setting')

  // Verify the saved repo mapping persists for future tickets in the same Multica project.
  assert.deepEqual(host.data().storage.projectRepoMap, { 'proj-ops': 'repo-1' })

  // Verify status update passed --no-start so Multica cloud agents aren't double-triggered.
  const statusCall = cliCalls.find((c) => c.args[0] === 'issue' && c.args[1] === 'status')
  assert.ok(statusCall, 'expected multica issue status call')
  assert.ok(statusCall.args.includes('--no-start'))

  // Verify comment uses stdin cleanly.
  const commentRes = await worker.request('multica.issues.addComment', {
    identifier: 'MUL-142',
    content: 'Started in Orca worktree.'
  })
  assert.equal(commentRes.comment.content, 'Started in Orca worktree.')

  // Verify refresh command updates status bar and notifies panels.
  const cmdResult = await worker.command('multica.refresh')
  assert.match(String(cmdResult), /Multica refreshed/)
  assert.ok(worker.posts.some((p) => p.event === 'multica.refreshed'))

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('launches agents with a concise CLI-fetch prompt and falls back to Host API when Orca CLI is unavailable', async () => {
  const cliCalls: readonly string[][] = []
  const hugeDescription = 'Acceptance criteria line.\n'.repeat(300) // ~7,800 chars
  workerModule.setOrcaCliRunnerForTests(async () => {
    throw new Error('spawn orca ENOENT')
  })
  workerModule.setCliRunnerForTests(async (_binary, args) => {
    ;(cliCalls as string[][]).push([...args])
    const cmd = args.slice(0, 2).join(' ')
    if (cmd === 'config list') {
      return { code: 0, stdout: 'workspace_id: 11111111-1111-1111-1111-111111111111\n', stderr: '' }
    }
    if (cmd === 'workspace list') {
      return {
        code: 0,
        stdout: JSON.stringify([
          { id: '11111111-1111-1111-1111-111111111111', name: 'Acme Corp', slug: 'acme' }
        ]),
        stderr: ''
      }
    }
    if (cmd === 'project list') return { code: 0, stdout: '[]', stderr: '' }
    if (cmd === 'workspace member') return { code: 0, stdout: '[]', stderr: '' }
    if (cmd === 'issue get') {
      return {
        code: 0,
        stdout: JSON.stringify({
          id: 'iss-big',
          identifier: 'MUL-999',
          number: 999,
          title: 'Very detailed specification issue',
          description: hugeDescription,
          status: 'todo',
          priority: 'high',
          project_id: null,
          assignee_id: null,
          updated_at: '2026-11-26T10:00:00Z'
        }),
        stderr: ''
      }
    }
    if (cmd === 'issue status') return { code: 0, stdout: '{}', stderr: '' }
    return { code: 1, stdout: '', stderr: `Unhandled: ${args.join(' ')}` }
  })

  const host = mockHost({
    results: {
      'workspace.create': { workspaceId: 'ws-big', terminalId: 'term-big' },
      'agent.launch': { terminalId: 'term-existing' },
      'workspace.open': { opened: true },
      'notifications.show': { delivered: true },
      'statusBar.update': { ok: true }
    }
  })

  const worker = await mountWorker(workerModule, { host })
  const res = await worker.request('multica.worktree.start', {
    identifier: 'MUL-999',
    projectId: 'repo-1',
    agent: 'claude',
    markInProgress: false
  })
  assert.equal(res.workspaceId, 'ws-big')
  const createParams = host.callsOf('workspace.create')[0] as { prompt?: string }
  assert.ok(createParams.prompt, 'expected prompt')
  assert.ok(createParams.prompt.length < 600, `expected concise prompt, got ${createParams.prompt.length}`)
  assert.match(createParams.prompt, /multica issue get MUL-999/)
  assert.match(createParams.prompt, /multica issue comment list MUL-999/)
  assert.equal(
    cliCalls.some((args) => args[0] === 'issue' && args[1] === 'comment'),
    false,
    'worktree start should not fetch comments upfront'
  )

  const launched = await worker.request('multica.workspace.launchAgent', {
    identifier: 'MUL-999',
    workspaceId: 'ws-big',
    agent: 'claude',
    markInProgress: false
  })
  assert.equal(launched.terminalId, 'term-existing')
  const launchParams = host.callsOf('agent.launch')[0] as { prompt?: string }
  assert.ok(launchParams.prompt && launchParams.prompt.length < 600)

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('opens issue in Multica Desktop via multica://open/issue deep link', async () => {
  const calls: { binary: string; args: readonly string[] }[] = []
  workerModule.setCliRunnerForTests(async (binary, args) => {
    calls.push({ binary, args: [...args] })
    return { code: 0, stdout: '', stderr: '' }
  })

  const host = mockHost({
    settings: { openTarget: 'desktop' }
  })
  const worker = await mountWorker(workerModule, { host })

  const res = await worker.request('multica.issues.openDesktop', {
    url: 'https://multica.ai/acme/issues/MUL-142'
  })
  assert.equal(res.opened, true)
  assert.equal(
    res.desktopUrl,
    'multica://open/issue?url=https%3A%2F%2Fmultica.ai%2Facme%2Fissues%2FMUL-142'
  )
  assert.equal(calls.length, 1)
  assert.ok(calls[0].args.includes(res.desktopUrl))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('respects custom openStatuses setting for Open filter', async () => {
  const cliCalls: { args: readonly string[] }[] = []
  workerModule.setCliRunnerForTests(async (_binary, args) => {
    cliCalls.push({ args: [...args] })
    const cmd = args.slice(0, 2).join(' ')
    if (cmd === 'config list') {
      return { code: 0, stdout: 'workspace_id: 11111111-1111-1111-1111-111111111111\n', stderr: '' }
    }
    if (cmd === 'workspace list') {
      return {
        code: 0,
        stdout: JSON.stringify([
          { id: '11111111-1111-1111-1111-111111111111', name: 'Acme Corp', slug: 'acme' }
        ]),
        stderr: ''
      }
    }
    if (cmd === 'project list' || cmd === 'workspace member') {
      return { code: 0, stdout: '[]', stderr: '' }
    }
    if (cmd === 'issue list') {
      return {
        code: 0,
        stdout: JSON.stringify({
          issues: [
            {
              id: 'iss-b',
              identifier: 'MUL-10',
              number: 10,
              title: 'Backlog item',
              status: 'backlog',
              priority: 'none',
              project_id: null,
              assignee_id: null,
              updated_at: '2026-11-29T00:00:00Z'
            },
            {
              id: 'iss-t',
              identifier: 'MUL-11',
              number: 11,
              title: 'Todo item',
              status: 'todo',
              priority: 'high',
              project_id: null,
              assignee_id: null,
              updated_at: '2026-11-29T00:00:00Z'
            }
          ],
          total: 2,
          has_more: false
        }),
        stderr: ''
      }
    }
    return { code: 1, stdout: '', stderr: `Unhandled: ${args.join(' ')}` }
  })

  const host = mockHost({
    settings: { openStatuses: 'todo, backlog' }
  })
  const worker = await mountWorker(workerModule, { host })
  const listed = await worker.request('multica.issues.list', { status: 'open' })
  assert.equal(listed.issues.length, 2)
  const listCall = cliCalls.find((c) => c.args[0] === 'issue' && c.args[1] === 'list')
  assert.ok(listCall?.args.includes('todo,backlog'))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
