// Unit tests for the Multica CLI adapter and Orca worker handlers.
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import {
  buildAgentPrompt,
  buildIssueBranchName,
  buildIssueUrl,
  type CliRunner
} from './multica-client.ts'
import * as workerModule from './worker.ts'

afterEach(() => {
  workerModule.setCliRunnerForTests(undefined)
})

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
    buildIssueBranchName('MUL-142', 'API: Add Webhook Retry Backoff for Failed Event Deliveries!'),
    'mul-142-api-add-webhook-retry-backoff-for'
  )
  const prompt = buildAgentPrompt({
    id: 'iss-1',
    identifier: 'MUL-142',
    number: 142,
    title: 'Build Orca Multica plugin',
    description: 'Implement sidebar panel',
    status: 'todo',
    priority: 'high',
    projectId: 'proj-ops',
    projectTitle: 'Platform Engineering',
    assigneeId: 'u-alex',
    assigneeName: 'Alex Rivera',
    updatedAt: '2026-11-24T19:00:00Z',
    lastActivityAt: null,
    url: 'https://multica.ai/acme/issues/MUL-142',
    comments: [
      {
        id: 'c-1',
        authorId: 'u-alex',
        authorName: 'Alex Rivera',
        content: 'Keep client adapter decoupled.',
        createdAt: '2026-11-24T19:05:00Z',
        replyCount: 0,
        resolved: false
      }
    ]
  })
  assert.match(prompt, /MUL-142/)
  assert.match(prompt, /Implement sidebar panel/)
  assert.match(prompt, /Keep client adapter decoupled/)
})

test('bootstraps workspace, filters open issues, and starts a worktree with --no-start status update', async () => {
  const cliCalls: { binary: string; args: readonly string[]; stdin?: string }[] = []
  workerModule.setCliRunnerForTests(createStubRunner({ calls: cliCalls }))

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
      'workspace.create': { workspaceId: 'ws-new', terminalId: 'term-1' },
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

  const listed = await worker.request('multica.issues.list', { status: 'open' })
  assert.equal(listed.issues.length, 1)
  assert.equal(listed.issues[0].identifier, 'MUL-142')
  assert.equal(listed.issues[0].assigneeName, 'Alex Rivera')

  // Verify server-side open status filter & JSON user profile flags were passed.
  const profileCall = cliCalls.find((c) => c.args[0] === 'user' && c.args[1] === 'profile')
  assert.ok(profileCall?.args.includes('--output'), 'user profile get should request JSON')
  const listCall = cliCalls.find((c) => c.args[0] === 'issue' && c.args[1] === 'list')
  assert.ok(
    listCall?.args.includes('in_progress,in_review,blocked,todo,backlog'),
    'open filter should query open statuses server-side'
  )

  const started = await worker.request('multica.worktree.start', {
    identifier: 'MUL-142',
    projectId: 'repo-1',
    hostId: 'local',
    agent: 'claude',
    markInProgress: true
  })
  assert.equal(started.workspaceId, 'ws-new')
  assert.equal(started.terminalId, 'term-1')
  assert.equal(started.statusUpdated, true)
  assert.equal(started.branchName, 'mul-142-build-orca-multica-plugin')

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

test('caps huge issue descriptions so workspace.create never rejects with prompt too big', async () => {
  const hugeDescription = 'Acceptance criteria line.\n'.repeat(300) // ~7,800 chars
  workerModule.setCliRunnerForTests(async (_binary, args) => {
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
    if (cmd === 'issue comment') {
      return {
        code: 0,
        stdout: JSON.stringify([
          {
            id: 'c-1',
            author_id: 'u-1',
            content: 'Detailed discussion comment.\n'.repeat(100),
            created_at: '2026-11-26T10:01:00Z',
            reply_count: 0,
            resolved_at: null
          }
        ]),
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
  assert.ok(createParams.prompt.length <= 3800, `prompt too long: ${createParams.prompt.length}`)
  assert.match(createParams.prompt, /multica issue get MUL-999/)

  const launched = await worker.request('multica.workspace.launchAgent', {
    identifier: 'MUL-999',
    workspaceId: 'ws-big',
    agent: 'claude',
    markInProgress: false
  })
  assert.equal(launched.terminalId, 'term-existing')
  const launchParams = host.callsOf('agent.launch')[0] as { prompt?: string }
  assert.ok(launchParams.prompt && launchParams.prompt.length <= 3800)

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
