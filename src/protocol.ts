// Shared domain types and the panel <-> worker RPC contract.
// Both src/panel.tsx and src/worker.ts import from here.

export type IssueStatus =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'in_review'
  | 'blocked'
  | 'done'
  | 'cancelled'

export type IssuePriority = 'urgent' | 'high' | 'medium' | 'low' | 'none'

export type OpenTarget = 'web' | 'desktop'

export type LaunchSurface = 'chat' | 'terminal' | 'unknown'

export type OrcaInstalledAgent = {
  id: string
  name: string
  isDefault: boolean
}

export type MulticaProject = {
  id: string
  title: string
  icon: string | null
  status: string
  issueCount: number
  doneCount: number
}

export type MulticaIssueSummary = {
  id: string
  identifier: string
  number: number
  title: string
  status: string
  priority: string
  projectId: string | null
  projectTitle: string | null
  assigneeId: string | null
  assigneeName: string | null
  updatedAt: string
  lastActivityAt: string | null
  url: string
}

export type MulticaComment = {
  id: string
  authorId: string
  authorName: string
  content: string
  createdAt: string
  replyCount: number
  resolved: boolean
}

export type MulticaIssueDetail = MulticaIssueSummary & {
  description: string
  comments: MulticaComment[]
}

export type OrcaProjectOption = {
  id: string
  name: string
  path: string
  hostId: string | null
}

export type OrcaWorkspaceOption = {
  id: string
  name: string
  projectId: string | null
  branch: string | null
  hostId: string | null
}

export type MulticaBootstrap = {
  workspaceSlug: string
  workspaceName: string | null
  currentUser: { id: string; name: string } | null
  projects: MulticaProject[]
  orcaProjects: OrcaProjectOption[]
  orcaWorkspaces: OrcaWorkspaceOption[]
  projectRepoMap: Record<string, string>
  installedAgents: OrcaInstalledAgent[]
  orcaDefaultAgent: OrcaInstalledAgent | null
  defaultProjectFilter: string
  openTarget: OpenTarget
  openStatuses: string[]
  cliPath: string
}

export type IssueListInput = {
  status?: string
  projectId?: string
  assignee?: string
  search?: string
  includeClosed?: boolean
  limit?: number
}

export type IssueListOutput = {
  issues: MulticaIssueSummary[]
  total: number
  hasMore: boolean
}

export type StartWorktreeInput = {
  identifier: string
  projectId: string
  hostId?: string
  baseBranch?: string
  agent?: string
  markInProgress?: boolean
}

export type StartWorktreeOutput = {
  workspaceId: string
  terminalId?: string
  handle?: string
  branchName: string
  agent: string
  surface: LaunchSurface
  statusUpdated: boolean
}

export type LaunchInWorkspaceInput = {
  identifier: string
  workspaceId: string
  agent?: string
  markInProgress?: boolean
}

export type LaunchInWorkspaceOutput = {
  workspaceId: string
  terminalId?: string
  handle?: string
  agent: string
  surface: LaunchSurface
  statusUpdated: boolean
}

declare module 'orca' {
  interface PluginRequests {
    /** Loads workspace metadata, Multica projects, and Orca repos/workspaces. */
    'multica.bootstrap': { output: MulticaBootstrap }
    /** Lists or searches Multica issues with optional status/project/assignee filters. */
    'multica.issues.list': { input: IssueListInput; output: IssueListOutput }
    /** Fetches full issue description and top-level comments for one issue. */
    'multica.issues.get': { input: { identifier: string }; output: { issue: MulticaIssueDetail } }
    /** Updates an issue's workflow status without triggering a Multica cloud agent run. */
    'multica.issues.setStatus': {
      input: { identifier: string; status: string }
      output: { identifier: string; status: string }
    }
    /** Appends a top-level comment to an issue. */
    'multica.issues.addComment': {
      input: { identifier: string; content: string }
      output: { comment: MulticaComment }
    }
    /** Creates a new Orca Git worktree for the issue, launches an agent, and opens it. */
    'multica.worktree.start': {
      input: StartWorktreeInput
      output: StartWorktreeOutput
    }
    /** Launches an agent with the issue prompt in an existing Orca workspace. */
    'multica.workspace.launchAgent': {
      input: LaunchInWorkspaceInput
      output: LaunchInWorkspaceOutput
    }
    /** Focuses an existing Orca workspace in the desktop window. */
    'multica.workspace.open': {
      input: { workspaceId: string }
      output: { opened: true }
    }
    /** Opens an issue URL in the Multica Desktop app via the multica:// deep-link protocol. */
    'multica.issues.openDesktop': {
      input: { url: string }
      output: { opened: true; desktopUrl: string }
    }
  }

  interface PluginPanelEvents {
    /** Fired when the worker refreshes Multica counts (e.g. from the status bar or command palette). */
    'multica.refreshed': { activeCount: number; refreshedAt: number }
  }
}
