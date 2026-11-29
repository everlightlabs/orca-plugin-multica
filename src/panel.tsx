// Multica sidebar panel built with Orca native TSX components (no build step).
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Checkbox,
  Collapsible,
  EmptyState,
  Field,
  Heading,
  IconButton,
  Input,
  List,
  ListItem,
  Markdown,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  settings,
  shell,
  Skeleton,
  Stack,
  Text,
  Textarea,
  type PanelContext
} from 'orca'
import type {
  MulticaBootstrap,
  MulticaIssueDetail,
  MulticaIssueSummary,
  OpenTarget
} from './protocol.ts'

const STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'todo', label: 'Todo' },
  { value: 'in_review', label: 'In Review' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'backlog', label: 'Backlog' },
  { value: 'done', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' }
] as const

const EDIT_STATUS_OPTIONS = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'todo', label: 'Todo' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'in_review', label: 'In Review' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'done', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' }
] as const

const ORCA_DEFAULT_AGENT = 'orca-default'

const bootstrap = atom<MulticaBootstrap | null>(null)
const issues = atom<MulticaIssueSummary[]>([])
const totalCount = atom<number>(0)
const listLoading = atom<boolean>(true)
const listError = atom<string | null>(null)

const searchQuery = atom('searchQuery', '')
const statusFilter = atom('statusFilter', 'open', { persist: 'plugin' })
const projectFilter = atom('projectFilter', 'all', { persist: 'plugin' })
const mineOnly = atom('mineOnly', false, { persist: 'plugin' })

const selectedIdentifier = atom<string | null>(null)
const selectedDetail = atom<MulticaIssueDetail | null>(null)
const detailLoading = atom<boolean>(false)
const detailError = atom<string | null>(null)

const targetOrcaProjectId = atom<string>('')
const agentOverride = atom<string>(ORCA_DEFAULT_AGENT)
const baseBranch = atom<string>('')
const markInProgress = atom('markInProgress', true, { persist: 'plugin' })
const targetWorkspaceId = atom<string>('')

const commentDraft = atom<string>('')
const openTarget = atom<OpenTarget>('web')
const actionPending = atom<boolean>(false)
const noticeMessage = atom<{ tone: 'success' | 'danger' | 'accent'; text: string } | null>(null)

function statusTone(status: string): 'neutral' | 'accent' | 'success' | 'warning' | 'danger' {
  switch (status) {
    case 'in_progress':
      return 'accent'
    case 'in_review':
      return 'warning'
    case 'done':
      return 'success'
    case 'blocked':
      return 'danger'
    default:
      return 'neutral'
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case 'in_progress':
      return 'In Progress'
    case 'in_review':
      return 'In Review'
    case 'backlog':
      return 'Backlog'
    case 'todo':
      return 'Todo'
    case 'blocked':
      return 'Blocked'
    case 'done':
      return 'Done'
    case 'cancelled':
      return 'Cancelled'
    default:
      return status
  }
}

function priorityTone(priority: string): 'neutral' | 'accent' | 'warning' | 'danger' {
  switch (priority) {
    case 'urgent':
      return 'danger'
    case 'high':
      return 'warning'
    case 'medium':
      return 'accent'
    default:
      return 'neutral'
  }
}

function parseTimestamp(iso: string | null | undefined): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function pickDefaultOrcaProject(issue: MulticaIssueDetail, data: MulticaBootstrap | null): string {
  if (!data || data.orcaProjects.length === 0) return ''
  if (issue.projectId && data.projectRepoMap[issue.projectId]) {
    const mapped = data.projectRepoMap[issue.projectId]
    if (data.orcaProjects.some((p) => p.id === mapped)) return mapped
  }
  return data.orcaProjects[0]?.id ?? ''
}

async function fetchIssues(): Promise<void> {
  set(listLoading, true)
  set(listError, null)
  try {
    const boot = read(bootstrap)
    const status = read(statusFilter)
    const project = read(projectFilter)
    const search = read(searchQuery).trim()
    const onlyMine = read(mineOnly)

    const result = await plugin.request('multica.issues.list', {
      status,
      ...(project !== 'all' ? { projectId: project } : {}),
      ...(onlyMine && boot?.currentUser?.name ? { assignee: boot.currentUser.name } : {}),
      ...(search ? { search } : {}),
      includeClosed: status === 'all' || status === 'done' || status === 'cancelled',
      limit: 50
    })
    set(issues, result.issues)
    set(totalCount, result.total)
  } catch (error) {
    set(listError, formatError(error))
  } finally {
    set(listLoading, false)
  }
}

async function loadBootstrapAndIssues(): Promise<void> {
  set(listLoading, true)
  set(listError, null)
  try {
    const data = await plugin.request('multica.bootstrap')
    set(bootstrap, data)
    set(openTarget, data.openTarget === 'desktop' ? 'desktop' : 'web')
    if (data.orcaWorkspaces.length > 0 && !read(targetWorkspaceId)) {
      set(targetWorkspaceId, data.orcaWorkspaces[0].id)
    }

    // Apply defaultProjectFilter setting only when user hasn't picked a project yet.
    if (read(projectFilter) === 'all' && data.defaultProjectFilter) {
      const q = data.defaultProjectFilter.toLowerCase()
      const matched = data.projects.find(
        (p) => p.id === data.defaultProjectFilter || p.title.toLowerCase().includes(q)
      )
      if (matched) set(projectFilter, matched.id)
    }
    await fetchIssues()
  } catch (error) {
    set(listError, formatError(error))
    set(listLoading, false)
  }
}

async function openIssue(identifier: string): Promise<void> {
  set(selectedIdentifier, identifier)
  set(detailLoading, true)
  set(detailError, null)
  set(noticeMessage, null)
  set(commentDraft, '')
  set(agentOverride, ORCA_DEFAULT_AGENT)
  set(baseBranch, '')
  try {
    const { issue } = await plugin.request('multica.issues.get', { identifier })
    set(selectedDetail, issue)
    const boot = read(bootstrap)
    const picked = pickDefaultOrcaProject(issue, boot)
    if (picked) set(targetOrcaProjectId, picked)
    if (boot?.orcaWorkspaces.length && !read(targetWorkspaceId)) {
      set(targetWorkspaceId, boot.orcaWorkspaces[0].id)
    }
  } catch (error) {
    set(detailError, formatError(error))
  } finally {
    set(detailLoading, false)
  }
}

function backToList(): void {
  set(selectedIdentifier, null)
  set(selectedDetail, null)
  set(detailError, null)
  set(noticeMessage, null)
}

async function handleStatusChange(nextStatus: string): Promise<void> {
  const detail = read(selectedDetail)
  if (!detail || nextStatus === detail.status) return
  set(actionPending, true)
  set(noticeMessage, null)
  try {
    await plugin.request('multica.issues.setStatus', {
      identifier: detail.identifier,
      status: nextStatus
    })
    set(selectedDetail, { ...detail, status: nextStatus })
    set(
      issues,
      read(issues).map((item) =>
        item.identifier === detail.identifier ? { ...item, status: nextStatus } : item
      )
    )
    set(noticeMessage, {
      tone: 'success',
      text: `Moved ${detail.identifier} to ${statusLabel(nextStatus)}.`
    })
  } catch (error) {
    set(noticeMessage, { tone: 'danger', text: formatError(error) })
  } finally {
    set(actionPending, false)
  }
}

async function handleStartWorktree(): Promise<void> {
  const detail = read(selectedDetail)
  const boot = read(bootstrap)
  const projectId = read(targetOrcaProjectId)
  if (!detail) return
  if (!projectId) {
    set(noticeMessage, {
      tone: 'danger',
      text: 'Select an Orca Git project first (add a Git repository in Orca if the list is empty).'
    })
    return
  }

  const orcaProject = boot?.orcaProjects.find((p) => p.id === projectId)
  const chosenAgent = read(agentOverride)
  set(actionPending, true)
  set(noticeMessage, null)
  try {
    const result = await plugin.request('multica.worktree.start', {
      identifier: detail.identifier,
      projectId,
      ...(orcaProject?.hostId ? { hostId: orcaProject.hostId } : {}),
      ...(read(baseBranch).trim() ? { baseBranch: read(baseBranch).trim() } : {}),
      ...(chosenAgent !== ORCA_DEFAULT_AGENT ? { agent: chosenAgent } : {}),
      markInProgress: read(markInProgress)
    })
    if (result.statusUpdated) {
      set(selectedDetail, { ...detail, status: 'in_progress' })
    }
    const surfaceText =
      result.surface === 'chat'
        ? ' chat'
        : result.surface === 'terminal'
          ? ' terminal'
          : ''
    set(noticeMessage, {
      tone: 'success',
      text: `Worktree "${result.branchName}" created — ${result.agent}${surfaceText} started.`
    })
  } catch (error) {
    set(noticeMessage, { tone: 'danger', text: formatError(error) })
  } finally {
    set(actionPending, false)
  }
}

async function handleLaunchInWorkspace(): Promise<void> {
  const detail = read(selectedDetail)
  const workspaceId = read(targetWorkspaceId)
  if (!detail || !workspaceId) return
  const chosenAgent = read(agentOverride)
  set(actionPending, true)
  set(noticeMessage, null)
  try {
    const result = await plugin.request('multica.workspace.launchAgent', {
      identifier: detail.identifier,
      workspaceId,
      ...(chosenAgent !== ORCA_DEFAULT_AGENT ? { agent: chosenAgent } : {}),
      markInProgress: read(markInProgress)
    })
    if (result.statusUpdated) {
      set(selectedDetail, { ...detail, status: 'in_progress' })
    }
    const surfaceText =
      result.surface === 'chat'
        ? ' chat'
        : result.surface === 'terminal'
          ? ' terminal'
          : ''
    set(noticeMessage, {
      tone: 'success',
      text: `Launched ${result.agent}${surfaceText} in workspace.`
    })
  } catch (error) {
    set(noticeMessage, { tone: 'danger', text: formatError(error) })
  } finally {
    set(actionPending, false)
  }
}

async function handleOpenWorkspace(): Promise<void> {
  const workspaceId = read(targetWorkspaceId)
  if (!workspaceId) return
  set(actionPending, true)
  try {
    await plugin.request('multica.workspace.open', { workspaceId })
  } catch (error) {
    set(noticeMessage, { tone: 'danger', text: formatError(error) })
  } finally {
    set(actionPending, false)
  }
}

async function handleAddComment(): Promise<void> {
  const detail = read(selectedDetail)
  const content = read(commentDraft).trim()
  if (!detail || !content) return
  set(actionPending, true)
  set(noticeMessage, null)
  try {
    const { comment } = await plugin.request('multica.issues.addComment', {
      identifier: detail.identifier,
      content
    })
    set(selectedDetail, {
      ...detail,
      comments: [...detail.comments, comment]
    })
    set(commentDraft, '')
    set(noticeMessage, { tone: 'success', text: 'Comment posted to Multica.' })
  } catch (error) {
    set(noticeMessage, { tone: 'danger', text: formatError(error) })
  } finally {
    set(actionPending, false)
  }
}

async function handleOpenIssue(detail: MulticaIssueDetail, target: OpenTarget): Promise<void> {
  set(noticeMessage, null)
  if (target === 'desktop') {
    try {
      await plugin.request('multica.issues.openDesktop', { url: detail.url })
    } catch (error) {
      set(noticeMessage, { tone: 'danger', text: formatError(error) })
    }
    return
  }
  await shell.openExternal(detail.url)
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('multica.refreshed', () => {
      if (!read(selectedIdentifier)) {
        void fetchIssues()
      }
    }),
    settings.onDidChange(({ key }) => {
      if (key === 'openTarget') {
        void settings.get('openTarget').then((val) => {
          set(openTarget, val === 'desktop' ? 'desktop' : 'web')
        })
      } else if (key === 'openStatuses' && read(statusFilter) === 'open' && !read(selectedIdentifier)) {
        void fetchIssues()
      }
    })
  )
  void loadBootstrapAndIssues()
}

function renderDetailView(identifier: string) {
  const detail = read(selectedDetail)
  const loading = read(detailLoading)
  const error = read(detailError)
  const boot = read(bootstrap)
  const pending = read(actionPending)
  const notice = read(noticeMessage)
  const target = read(openTarget)

  const orcaProjectOptions = (boot?.orcaProjects ?? []).map((p) => ({
    value: p.id,
    label: p.name
  }))
  const orcaWorkspaceOptions = (boot?.orcaWorkspaces ?? []).map((w) => ({
    value: w.id,
    label: w.branch ? `${w.name} (${w.branch})` : w.name
  }))
  const defaultAgentLabel = boot?.orcaDefaultAgent?.name ?? 'Orca default'
  const installedAgentOptions = [
    {
      value: ORCA_DEFAULT_AGENT,
      label: boot?.orcaDefaultAgent
        ? `Orca default (${boot.orcaDefaultAgent.name})`
        : 'Orca default'
    },
    ...(boot?.installedAgents ?? []).map((agent) => ({
      value: agent.id,
      label: agent.isDefault ? `${agent.name} (default)` : agent.name
    }))
  ]
  const currentOverride = read(agentOverride)
  const overrideAgentName =
    currentOverride === ORCA_DEFAULT_AGENT
      ? null
      : (boot?.installedAgents.find((a) => a.id === currentOverride)?.name ?? currentOverride)

  return (
    <Stack gap="md">
      <Row justify="between" align="center" gap="xs">
        <Row gap="xs" align="center">
          <Button variant="ghost" size="xs" onPress={backToList}>
            Back
          </Button>
          <Badge tone="accent">{identifier}</Badge>
        </Row>
        <Row gap="xs" align="center">
          <IconButton
            icon="refresh"
            label="Reload issue"
            variant="ghost"
            size="xs"
            disabled={loading || pending}
            onPress={() => void openIssue(identifier)}
          />
          {detail ? (
            <Button
              icon="open-external"
              tooltip={target === 'desktop' ? 'Open in Multica Desktop' : 'Open in web browser'}
              variant="ghost"
              size="xs"
              onPress={() => void handleOpenIssue(detail, target)}
            >
              {target === 'desktop' ? 'Desktop' : 'Web'}
            </Button>
          ) : null}
        </Row>
      </Row>

      {notice ? (
        <Callout tone={notice.tone} title={notice.tone === 'danger' ? 'Action failed' : 'Multica'}>
          <Text size="xs">{notice.text}</Text>
        </Callout>
      ) : null}

      {loading ? (
        <Skeleton shape="text" lines={5} label="Loading issue details" />
      ) : error ? (
        <Callout tone="danger" title="Could not load issue">
          <Text size="xs">{error}</Text>
        </Callout>
      ) : detail ? (
        <Stack gap="md">
          <Stack gap="xs">
            <Heading level={2}>{detail.title}</Heading>
            <Row gap="xs" wrap align="center">
              <Badge tone={statusTone(detail.status)}>{statusLabel(detail.status)}</Badge>
              {detail.priority && detail.priority !== 'none' ? (
                <Badge tone={priorityTone(detail.priority)}>{detail.priority}</Badge>
              ) : null}
              {detail.projectTitle ? <Badge tone="neutral">{detail.projectTitle}</Badge> : null}
            </Row>
            <Row gap="sm" wrap align="center">
              <Text muted size="xs">
                Assignee: {detail.assigneeName ?? 'Unassigned'}
              </Text>
              {parseTimestamp(detail.updatedAt) !== null ? (
                <Text muted size="xs">
                  Updated <RelativeTime at={parseTimestamp(detail.updatedAt) as number} />
                </Text>
              ) : null}
            </Row>
          </Stack>

          <Card
            title="Start in Orca"
            description="Create a branch worktree and launch an agent with this issue's context."
          >
            <Stack gap="sm">
              {orcaProjectOptions.length > 0 ? (
                <Field label="Orca repository">
                  <Select
                    label="Orca repository"
                    labelHidden
                    value={read(targetOrcaProjectId)}
                    options={orcaProjectOptions}
                    disabled={pending}
                    onChange={(value) => set(targetOrcaProjectId, value)}
                  />
                </Field>
              ) : (
                <Callout tone="warning" title="No Git projects in Orca">
                  <Text size="xs">Add a Git repository to Orca to create a worktree from here.</Text>
                </Callout>
              )}

              <Text muted size="xs">
                {overrideAgentName
                  ? `Agent override: ${overrideAgentName} (uses Orca Chat / CLI preference)`
                  : `Uses Orca default: ${defaultAgentLabel} (Chat / CLI per Orca Settings)`}
              </Text>

              <Checkbox
                label="Move ticket to In Progress"
                checked={read(markInProgress)}
                disabled={pending}
                onChange={(checked) => set(markInProgress, checked)}
              />

              <Button
                variant="solid"
                tone="accent"
                icon="rocket"
                disabled={pending || orcaProjectOptions.length === 0}
                onPress={() => void handleStartWorktree()}
              >
                Start in New Worktree
              </Button>

              <Collapsible title="Launch options" defaultOpen={false}>
                <Stack gap="sm">
                  {installedAgentOptions.length > 1 ? (
                    <Field label="Agent">
                      <Select
                        label="Agent"
                        labelHidden
                        value={currentOverride}
                        options={installedAgentOptions}
                        disabled={pending}
                        onChange={(value) => set(agentOverride, value)}
                      />
                    </Field>
                  ) : null}
                  <Field label="Base branch">
                    <Input
                      label="Base branch"
                      labelHidden
                      value={read(baseBranch)}
                      placeholder="default branch"
                      disabled={pending}
                      onChange={(value) => set(baseBranch, value)}
                    />
                  </Field>
                </Stack>
              </Collapsible>

              {orcaWorkspaceOptions.length > 0 ? (
                <Collapsible title="Use an existing workspace" defaultOpen={false}>
                  <Stack gap="xs">
                    <Select
                      label="Workspace"
                      value={read(targetWorkspaceId)}
                      options={orcaWorkspaceOptions}
                      disabled={pending}
                      onChange={(value) => set(targetWorkspaceId, value)}
                    />
                    <Row gap="xs">
                      <Button
                        variant="outline"
                        size="sm"
                        icon="agent"
                        disabled={pending || !read(targetWorkspaceId)}
                        onPress={() => void handleLaunchInWorkspace()}
                      >
                        Launch Agent
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="folder"
                        disabled={pending || !read(targetWorkspaceId)}
                        onPress={() => void handleOpenWorkspace()}
                      >
                        Open
                      </Button>
                    </Row>
                  </Stack>
                </Collapsible>
              ) : null}
            </Stack>
          </Card>

          <Field label="Workflow status">
            <Select
              label="Workflow status"
              labelHidden
              value={detail.status}
              options={EDIT_STATUS_OPTIONS}
              disabled={pending}
              onChange={(value) => void handleStatusChange(value)}
            />
          </Field>

          <Collapsible title="Description" defaultOpen>
            {detail.description.trim() ? (
              <Markdown content={detail.description} />
            ) : (
              <Text muted size="xs">
                No description provided.
              </Text>
            )}
          </Collapsible>

          <Collapsible
            title={`Comments (${detail.comments.length})`}
            defaultOpen={detail.comments.length > 0}
          >
            <Stack gap="sm">
              {detail.comments.length === 0 ? (
                <Text muted size="xs">
                  No comments yet.
                </Text>
              ) : (
                detail.comments.map((comment) => {
                  const ts = parseTimestamp(comment.createdAt)
                  return (
                    <Box key={comment.id} padding="sm" border radius="sm" background="muted">
                      <Stack gap="xs">
                        <Row justify="between" align="center">
                          <Text size="xs" weight="semibold">
                            {comment.authorName}
                          </Text>
                          <Row gap="xs" align="center">
                            {comment.resolved ? <Badge tone="success">Resolved</Badge> : null}
                            {comment.replyCount > 0 ? (
                              <Badge tone="neutral">{comment.replyCount} replies</Badge>
                            ) : null}
                            {ts !== null ? <RelativeTime at={ts} /> : null}
                          </Row>
                        </Row>
                        <Markdown content={comment.content} />
                      </Stack>
                    </Box>
                  )
                })
              )}

              <Separator />

              <Stack gap="xs">
                <Textarea
                  label="Add comment"
                  placeholder="Write an update for this Multica ticket..."
                  rows={3}
                  value={read(commentDraft)}
                  disabled={pending}
                  onChange={(value) => set(commentDraft, value)}
                />
                <Row justify="end">
                  <Button
                    variant="outline"
                    size="sm"
                    icon="add"
                    disabled={pending || !read(commentDraft).trim()}
                    onPress={() => void handleAddComment()}
                  >
                    Post Comment
                  </Button>
                </Row>
              </Stack>
            </Stack>
          </Collapsible>
        </Stack>
      ) : null}
    </Stack>
  )
}

function renderListView() {
  const boot = read(bootstrap)
  const items = read(issues)
  const loading = read(listLoading)
  const error = read(listError)
  const total = read(totalCount)

  const projectOptions = [
    { value: 'all', label: 'All projects' },
    ...(boot?.projects ?? []).map((p) => ({
      value: p.id,
      label: p.icon ? `${p.icon} ${p.title}` : p.title
    }))
  ]

  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Row gap="xs" align="center">
          <Heading level={2}>{boot?.workspaceName ?? 'Multica'}</Heading>
          <Badge tone="neutral">{items.length}</Badge>
        </Row>
        <IconButton
          icon="refresh"
          label="Refresh issues"
          tooltip="Reload projects and issues from Multica"
          variant="ghost"
          size="xs"
          disabled={loading}
          onPress={() => void loadBootstrapAndIssues()}
        />
      </Row>

      <Row gap="xs" align="center">
        <Box grow>
          <Input
            label="Search issues"
            labelHidden
            type="search"
            placeholder="Search MUL-123 or keywords..."
            value={read(searchQuery)}
            onChange={(value) => set(searchQuery, value)}
            onSubmit={() => void fetchIssues()}
          />
        </Box>
        <IconButton
          icon="search"
          label="Run search"
          variant="outline"
          size="sm"
          disabled={loading}
          onPress={() => void fetchIssues()}
        />
      </Row>

      <Row gap="xs" wrap>
        <Box grow>
          <Select
            label="Status"
            labelHidden
            value={read(statusFilter)}
            options={STATUS_OPTIONS}
            disabled={loading}
            onChange={(value) => {
              set(statusFilter, value)
              void fetchIssues()
            }}
          />
        </Box>
        <Box grow>
          <Select
            label="Project"
            labelHidden
            value={read(projectFilter)}
            options={projectOptions}
            disabled={loading}
            onChange={(value) => {
              set(projectFilter, value)
              void fetchIssues()
            }}
          />
        </Box>
      </Row>

      {boot?.currentUser ? (
        <Checkbox
          label={`Assigned to me (${boot.currentUser.name})`}
          checked={read(mineOnly)}
          disabled={loading}
          onChange={(checked) => {
            set(mineOnly, checked)
            void fetchIssues()
          }}
        />
      ) : null}

      <Separator />

      {error ? (
        <Callout tone="danger" title="Multica connection error">
          <Stack gap="xs">
            <Text size="xs">{error}</Text>
            <Text muted size="xs">
              Verify `multica auth status` in a terminal or configure the CLI path in Plugin Settings.
            </Text>
            <Row>
              <Button size="xs" variant="outline" onPress={() => void loadBootstrapAndIssues()}>
                Retry
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : loading ? (
        <Skeleton shape="text" lines={6} label="Loading Multica issues" />
      ) : items.length === 0 ? (
        <EmptyState
          icon="layers"
          title="No matching work items"
          description="Try clearing the search query or widening the status and project filters."
        >
          <Button
            variant="outline"
            size="sm"
            onPress={() => {
              set(searchQuery, '')
              set(statusFilter, 'open')
              set(projectFilter, 'all')
              set(mineOnly, false)
              void fetchIssues()
            }}
          >
            Reset Filters
          </Button>
        </EmptyState>
      ) : (
        <Stack gap="xs">
          <List label="Multica work items">
            {items.map((issue) => {
              const metaParts = [issue.identifier, statusLabel(issue.status)]
              if (issue.projectTitle) metaParts.push(issue.projectTitle)
              if (issue.assigneeName) metaParts.push(issue.assigneeName)
              return (
                <ListItem
                  key={issue.identifier}
                  title={issue.title}
                  description={metaParts.join(' · ')}
                  icon="file-text"
                  onPress={() => void openIssue(issue.identifier)}
                />
              )
            })}
          </List>
          {total > items.length ? (
            <Text muted size="xs">
              Showing {items.length} of {total} issues. Narrow with search or filters to see more.
            </Text>
          ) : null}
        </Stack>
      )}
    </Stack>
  )
}

export default function Panel() {
  const currentId = read(selectedIdentifier)
  return currentId ? renderDetailView(currentId) : renderListView()
}
