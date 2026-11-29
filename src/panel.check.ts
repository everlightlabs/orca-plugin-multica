// Visual and structural scenarios checked by `orca plugin check`.
import { defineCheck, hostError } from 'orca/testing'
import type { MulticaBootstrap, MulticaIssueSummary } from './protocol.ts'

const SAMPLE_BOOTSTRAP: MulticaBootstrap = {
  workspaceSlug: 'acme',
  workspaceName: 'Acme Corp',
  currentUser: { id: 'user-1', name: 'Alex Rivera' },
  projects: [
    {
      id: 'proj-web',
      title: 'Web App',
      icon: '🌐',
      status: 'in_progress',
      issueCount: 14,
      doneCount: 7
    },
    {
      id: 'proj-ops',
      title: 'Platform Engineering',
      icon: '⚙️',
      status: 'in_progress',
      issueCount: 9,
      doneCount: 4
    }
  ],
  orcaProjects: [{ id: 'repo-acme', name: 'acme-app', path: '/workspace/acme-app', hostId: 'local' }],
  orcaWorkspaces: [
    {
      id: 'ws-main',
      name: 'acme-main',
      projectId: 'repo-acme',
      branch: 'main',
      hostId: 'local'
    }
  ],
  projectRepoMap: { 'proj-web': 'repo-acme' },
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

const SAMPLE_ISSUES: MulticaIssueSummary[] = [
  {
    id: 'iss-1',
    identifier: 'MUL-142',
    number: 142,
    title: 'Add webhook retry backoff for failed deliveries',
    status: 'in_progress',
    priority: 'high',
    projectId: 'proj-ops',
    projectTitle: 'Platform Engineering',
    assigneeId: 'user-1',
    assigneeName: 'Alex Rivera',
    updatedAt: '2026-11-24T19:00:00Z',
    lastActivityAt: '2026-11-24T19:00:00Z',
    url: 'https://multica.ai/acme/issues/MUL-142'
  },
  {
    id: 'iss-2',
    identifier: 'MUL-143',
    number: 143,
    title: 'Improve keyboard navigation in onboarding flow',
    status: 'todo',
    priority: 'medium',
    projectId: 'proj-web',
    projectTitle: 'Web App',
    assigneeId: null,
    assigneeName: null,
    updatedAt: '2026-11-24T18:10:00Z',
    lastActivityAt: '2026-11-24T18:10:00Z',
    url: 'https://multica.ai/acme/issues/MUL-143'
  }
]

export default defineCheck({
  populated: {
    requests: {
      'multica.bootstrap': SAMPLE_BOOTSTRAP,
      'multica.issues.list': { issues: SAMPLE_ISSUES, total: 2, hasMore: false }
    }
  },
  empty: {
    requests: {
      'multica.bootstrap': SAMPLE_BOOTSTRAP,
      'multica.issues.list': { issues: [], total: 0, hasMore: false }
    }
  },
  error: {
    requests: {
      'multica.bootstrap': () => {
        throw hostError('action_failed', 'Multica CLI not authenticated. Run `multica login`.')
      }
    }
  }
})
