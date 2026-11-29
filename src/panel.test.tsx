// Panel UI tests running against Orca's component test harness.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel.tsx'
import type { MulticaBootstrap, MulticaIssueDetail, MulticaIssueSummary } from './protocol.ts'

const BOOT: MulticaBootstrap = {
  workspaceSlug: 'acme',
  workspaceName: 'Acme Corp',
  currentUser: { id: 'u-1', name: 'Alex Rivera' },
  projects: [
    {
      id: 'proj-ops',
      title: 'Platform Engineering',
      icon: '⚙️',
      status: 'in_progress',
      issueCount: 4,
      doneCount: 1
    }
  ],
  orcaProjects: [{ id: 'repo-1', name: 'acme-app', path: '/workspace/acme-app', hostId: 'local' }],
  orcaWorkspaces: [
    { id: 'ws-1', name: 'main', projectId: 'repo-1', branch: 'main', hostId: 'local' }
  ],
  projectRepoMap: { 'proj-ops': 'repo-1' },
  installedAgents: [
    { id: 'antigravity', name: 'Antigravity', isDefault: true },
    { id: 'claude', name: 'Claude', isDefault: false },
    { id: 'codex', name: 'Codex', isDefault: false }
  ],
  orcaDefaultAgent: { id: 'antigravity', name: 'Antigravity', isDefault: true },
  defaultProjectFilter: '',
  openTarget: 'web',
  openStatuses: ['todo', 'in_progress', 'in_review', 'blocked'],
  cliPath: 'multica'
}

const SUMMARY: MulticaIssueSummary = {
  id: 'iss-1',
  identifier: 'MUL-142',
  number: 142,
  title: 'Build Orca Multica plugin',
  status: 'todo',
  priority: 'high',
  projectId: 'proj-ops',
  projectTitle: 'Platform Engineering',
  assigneeId: 'u-1',
  assigneeName: 'Alex Rivera',
  updatedAt: '2026-11-24T19:00:00Z',
  lastActivityAt: '2026-11-24T19:00:00Z',
  url: 'https://multica.ai/acme/issues/MUL-142'
}

const DETAIL: MulticaIssueDetail = {
  ...SUMMARY,
  description: 'Wire Multica issues into Orca.',
  comments: []
}

test('lists Multica issues, opens detail view, starts a worktree, and posts a comment', async () => {
  let startedPayload: unknown = null
  let postedComment: string | null = null

  const host = mockHost({
    requests: {
      'multica.bootstrap': BOOT,
      'multica.issues.list': { issues: [SUMMARY], total: 1, hasMore: false },
      'multica.issues.get': () => ({ issue: DETAIL }),
      'multica.worktree.start': (input) => {
        startedPayload = input
        return {
          workspaceId: 'ws-new',
          handle: 'session-1',
          branchName: 'mul-142-build-orca-multica-plugin',
          agent: 'Antigravity',
          surface: 'chat',
          statusUpdated: true
        }
      },
      'multica.issues.addComment': ({ content }) => {
        postedComment = content
        return {
          comment: {
            id: 'c-new',
            authorId: 'u-1',
            authorName: 'Alex Rivera',
            content,
            createdAt: '2026-11-24T19:30:00Z',
            replyCount: 0,
            resolved: false
          }
        }
      }
    }
  })

  const view = await mount(panel, { host })

  assert.ok(view.find({ text: /Build Orca Multica plugin/ }), 'issue row should render')

  await view.press({ text: /Build Orca Multica plugin/ })
  assert.ok(view.find({ text: 'MUL-142' }), 'detail badge should render')
  assert.ok(view.find({ text: 'Start in New Worktree' }), 'worktree button should render')

  await view.press({ text: 'Start in New Worktree' })
  assert.ok(startedPayload, 'multica.worktree.start should be called')
  assert.equal(
    (startedPayload as { agent?: string }).agent,
    undefined,
    'should omit agent by default so worker resolves Orca canonical default'
  )
  assert.ok(view.find({ text: /Antigravity chat started/ }), 'success notice should show agent & surface')

  await view.toggle({ label: /Comments/ })
  await view.type({ label: 'Add comment' }, 'Kickoff started from Orca.')
  await view.press({ text: 'Post Comment' })
  assert.equal(postedComment, 'Kickoff started from Orca.')

  await view.press({ text: 'Back' })
  assert.ok(view.find({ text: 'Acme Corp' }), 'should return to list view')

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('opens issues in Multica Desktop when openTarget setting is desktop', async () => {
  let openedUrl: string | null = null
  const host = mockHost({
    requests: {
      'multica.bootstrap': { ...BOOT, openTarget: 'desktop' },
      'multica.issues.list': { issues: [SUMMARY], total: 1, hasMore: false },
      'multica.issues.get': () => ({ issue: DETAIL }),
      'multica.issues.openDesktop': ({ url }) => {
        openedUrl = url
        return {
          opened: true,
          desktopUrl: `multica://open/issue?url=${encodeURIComponent(url)}`
        }
      }
    }
  })

  const view = await mount(panel, { host })
  await view.press({ text: /Build Orca Multica plugin/ })
  assert.ok(view.find({ text: 'Desktop' }), 'Desktop open button should render')

  await view.press({ text: 'Desktop' })
  assert.equal(openedUrl, SUMMARY.url)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
