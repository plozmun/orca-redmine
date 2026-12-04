// Finds Orca workspaces for the worker. The stable workspace key and, from host API 1.7, the Orca
// project come from the host's `workspace.list`; the Orca CLI (`orca worktree list`, `orca project
// list`) is the fallback for older Orca. Creating workspaces is the host's (`workspace.create`).
import { RedmineError } from './redmine'

export interface WorktreeRow {
  id: string
  identity?: { key?: string } | null
  projectId?: string | null
  displayName?: string
  branch?: string
  /** Where the worktree lives, as the CLI reports it; used to remember the workspace ids. */
  path?: string | null
}

export interface OrcaProjectRow {
  id: string
  displayName?: string
  /** The host's ids for this project's repositories (`workspace.list` `projectId`, `project.list` `id`). */
  sourceRepoIds?: string[]
}

export interface LocatedWorkspace {
  /** Stable worktree id: survives renaming the workspace. */
  workspaceKey: string
  orcaProjectId: string | null
  orcaProjectName: string | null
}

export interface OrcaListing {
  worktrees: WorktreeRow[]
  projects: OrcaProjectRow[]
}

export function shortBranch(branch: string | null | undefined): string {
  return (branch ?? '').replace(/^refs\/heads\//, '')
}

function fallbackProjectName(projectId: string): string {
  return projectId.split('/').filter(Boolean).pop() ?? projectId
}

export interface FocusedContext {
  displayName: string
  branch: string
  /** The focused workspace's `workspace.list` id, when Orca gives it (host API 1.7). */
  workspaceId?: string
}

/**
 * The one matching rule for every listing: the row with that name (and branch, when several share
 * it); else the only one on that branch.
 */
function pickRow<T>(rows: readonly T[], nameOf: (row: T) => string | undefined, branchOf: (row: T) => string | null | undefined, context: FocusedContext): T | null {
  const branch = shortBranch(context.branch)
  const byName = rows.filter((r) => nameOf(r) === context.displayName)
  const candidates = byName.length > 0 ? byName : branch ? rows.filter((r) => shortBranch(branchOf(r)) === branch) : []
  return candidates.length === 1 ? candidates[0] : (candidates.find((r) => branch && shortBranch(branchOf(r)) === branch) ?? null)
}

/** The key links are stored under, as the CLI gives it. */
function cliKey(row: WorktreeRow): string {
  return row.identity?.key || row.id
}

function projectOf(listing: OrcaListing, row: WorktreeRow): Pick<LocatedWorkspace, 'orcaProjectId' | 'orcaProjectName'> {
  const projectId = row.projectId ?? null
  const project = projectId ? listing.projects.find((p) => p.id === projectId) : undefined
  return {
    orcaProjectId: projectId,
    orcaProjectName: projectId ? (project?.displayName ?? fallbackProjectName(projectId)) : null
  }
}

/** A matched CLI row, kept so its id and path can be remembered with the link key. */
export interface MatchedWorktree {
  located: LocatedWorkspace
  /** The CLI's `<repoId>::<path>` id, as workspace events may name it. */
  id: string
  path: string | null
}

/** Locates the focused workspace in the CLI listing, with the row it came from. */
export function matchWorktreeWithRow(listing: OrcaListing, context: FocusedContext): MatchedWorktree | null {
  const row = pickRow(listing.worktrees, (w) => w.displayName, (w) => w.branch, context)
  if (!row) return null
  return {
    located: { workspaceKey: cliKey(row), ...projectOf(listing, row) },
    id: row.id,
    path: row.path ?? null
  }
}

/** Locates the focused workspace in the CLI listing (key and Orca project). */
export function matchWorktree(listing: OrcaListing, context: FocusedContext): LocatedWorkspace | null {
  return matchWorktreeWithRow(listing, context)?.located ?? null
}

/** The Orca project of the worktree stored under `key`, or null when the CLI does not list it. */
export function projectForKey(listing: OrcaListing, key: string): Pick<LocatedWorkspace, 'orcaProjectId' | 'orcaProjectName'> | null {
  const row = listing.worktrees.find((w) => cliKey(w) === key)
  return row ? projectOf(listing, row) : null
}

/**
 * A worktree named the way Orca's workspace events name it. `workspace.created` gives the CLI row's
 * `id` (`<repoId>::<path>`, checked on Orca 1.4.255), not the `identity:` form of `workspace.list`,
 * so it is matched by `id`, or by link key when one is known.
 */
export function describeWorktree(
  listing: OrcaListing,
  ref: { id?: string; key?: string | null }
): (LocatedWorkspace & { name: string | null }) | null {
  const row = listing.worktrees.find((w) => (ref.id && w.id === ref.id) || (ref.key && cliKey(w) === ref.key))
  return row ? { workspaceKey: cliKey(row), name: row.displayName ?? null, ...projectOf(listing, row) } : null
}

/** Agent state of a workspace, as `workspace.list { includeStatus: true }` reports it (host API 1.7). */
export interface HostWorkspaceStatus {
  state: 'working' | 'permission' | 'done' | 'active' | 'inactive'
  unread: boolean
}

/** A row of the host's `workspace.list`. `project`/`projectId` arrive with host API 1.7. */
export interface HostWorkspaceRow {
  id: string
  kind: 'worktree' | 'folder'
  name: string
  path?: string
  branch: string | null
  project?: string | null
  projectId?: string | null
  status?: HostWorkspaceStatus
}

/** A row of the host's `project.list` (host API 1.7). */
export interface HostProjectRow {
  id: string
  name: string
  kind: 'git' | 'folder'
  hidden?: boolean
}

const HOST_ID_PREFIX = 'identity:'

/**
 * The link key for a `workspace.list` id: the host id is `identity:` + the CLI's `identity.key`
 * (checked on Orca 1.4.255). Any other shape is not trusted, so the caller falls back to the CLI.
 */
export function keyFromHostId(id: string): string | null {
  return id.startsWith(HOST_ID_PREFIX) && id.length > HOST_ID_PREFIX.length ? id.slice(HOST_ID_PREFIX.length) : null
}

/**
 * The host's `workspace.list` id of the focused worktree (`identity:<key>`), or null. It is what
 * every other host workspace method takes, `agent.launch` included. Folders never match.
 */
export function findWorkspaceId(rows: readonly HostWorkspaceRow[], context: FocusedContext): string | null {
  return findWorkspaceRow(rows, context)?.id ?? null
}

/**
 * The focused worktree's row: by the `workspaceId` Orca gives the focused workspace (host API 1.7),
 * else by name and branch. Folders never match.
 */
export function findWorkspaceRow(rows: readonly HostWorkspaceRow[], context: FocusedContext): HostWorkspaceRow | null {
  const worktrees = rows.filter((r) => r.kind === 'worktree')
  const byId = context.workspaceId ? worktrees.find((r) => r.id === context.workspaceId) : undefined
  return byId ?? pickRow(worktrees, (r) => r.name, (r) => r.branch, context)
}

/**
 * The Orca project of a host row, or null when this Orca does not report it (host API before 1.7:
 * no `projectId` field at all). A row that reports `projectId: null` has no project.
 */
export function projectFromHostRow(row: HostWorkspaceRow): Pick<LocatedWorkspace, 'orcaProjectId' | 'orcaProjectName'> | null {
  if (row.projectId === undefined) return null
  const projectId = row.projectId
  return {
    orcaProjectId: projectId,
    orcaProjectName: projectId ? (row.project || fallbackProjectName(projectId)) : null
  }
}

/**
 * Copies project mappings stored under ids the host does not know (the CLI's logical project ids,
 * `git:<host>/<path>`, used up to 0.2.0) to the host ids of that project's repositories. Old keys
 * are kept, and a host id that already has a mapping keeps it. Null when nothing changes.
 */
export function migrateProjectKeys(
  map: Readonly<Record<string, string>>,
  hostIds: ReadonlySet<string>,
  cliProjects: readonly OrcaProjectRow[]
): Record<string, string> | null {
  const next = { ...map }
  let changed = false
  for (const [key, redmineProject] of Object.entries(map)) {
    if (hostIds.has(key)) continue
    const project = cliProjects.find((p) => p.id === key)
    for (const repoId of project?.sourceRepoIds ?? []) {
      if (next[repoId] !== undefined) continue
      next[repoId] = redmineProject
      changed = true
    }
  }
  return changed ? next : null
}

/** Project ids in a mapping that the host does not list: the ones a migration would look up. */
export function unknownProjectKeys(map: Readonly<Record<string, string>>, hostIds: ReadonlySet<string>): string[] {
  return Object.keys(map).filter((key) => !hostIds.has(key))
}

/** The link key of the focused worktree in the host's listing, or null. Folders are never linked. */
export function matchHostWorkspace(rows: readonly HostWorkspaceRow[], context: FocusedContext): string | null {
  const id = findWorkspaceId(rows, context)
  return id ? keyFromHostId(id) : null
}

// Read lazily: the panel imports this module too, and it runs where `process` does not exist.
function cliCandidates(): string[] {
  return [process.env.ORCA_CLI, 'orca', '/usr/local/bin/orca', '/opt/homebrew/bin/orca'].filter((c): c is string =>
    Boolean(c)
  )
}

/** Runs `orca <args> --json` and returns `result`. Failures throw RedmineError('orca_cli' | 'timeout'). */
export async function runOrcaJson(args: string[], timeoutMs = 10_000): Promise<any> {
  const { execFile } = await import('node:child_process')
  let lastError: unknown
  for (const cli of cliCandidates()) {
    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        execFile(cli, [...args, '--json'], { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, out) =>
          // The CLI may exit non-zero and still print `ok: true` JSON (host scope notes).
          out ? resolve(out) : reject(err ?? new Error('no output'))
        )
      })
      const data = JSON.parse(stdout)
      if (!data.ok) throw new Error(data.error?.message ?? 'orca returned an error')
      return data.result
    } catch (error) {
      lastError = error
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') break
    }
  }
  const killed = (lastError as { killed?: boolean } | undefined)?.killed
  const detail = lastError instanceof Error ? lastError.message : String(lastError)
  throw new RedmineError(killed ? 'timeout' : 'orca_cli', detail)
}

let cache: { at: number; listing: OrcaListing } | null = null

/** Orca worktrees and projects, cached for 15 s. */
export async function listOrca(): Promise<OrcaListing> {
  if (cache && Date.now() - cache.at < 15_000) return cache.listing
  const [wt, pr] = await Promise.all([runOrcaJson(['worktree', 'list', '--limit', '1000']), runOrcaJson(['project', 'list'])])
  const listing = { worktrees: wt.worktrees ?? [], projects: pr.projects ?? [] }
  cache = { at: Date.now(), listing }
  return listing
}

export function clearOrcaCache(): void {
  cache = null
}

/**
 * What the task list shows about a linked workspace's agent: working, needing the person, done and
 * not yet seen, or idle (done and seen, or terminals open with no news).
 */
export type AgentState = 'working' | 'permission' | 'done' | 'idle'

const AGENT_STATE_RANK: Record<AgentState, number> = { permission: 4, working: 3, done: 2, idle: 1 }

/** What a workspace status says, before asking for its agents; null when it has no terminals. */
function agentStateOf(status: HostWorkspaceStatus | undefined): AgentState | null {
  if (!status || status.state === 'inactive') return null
  if (status.state === 'working' || status.state === 'permission') return status.state
  return status.state === 'done' && status.unread ? 'done' : 'idle'
}

/** A linked workspace that may hold an agent: its task, `workspace.list` id and status state. */
export interface TaskAgentSource {
  issueId: number
  workspaceId: string
  state: AgentState
}

/**
 * The linked workspaces worth asking for agents, from `workspace.list { includeStatus: true }` and
 * the link store: those with terminals open. A workspace without status (an older Orca) is left out.
 */
export function agentSourcesFor(
  rows: readonly HostWorkspaceRow[],
  links: Readonly<Record<string, { id: number }>>
): TaskAgentSource[] {
  const sources: TaskAgentSource[] = []
  for (const row of rows) {
    const key = keyFromHostId(row.id)
    const issue = key ? links[key] : undefined
    const state = agentStateOf(row.status)
    if (issue && state) sources.push({ issueId: issue.id, workspaceId: row.id, state })
  }
  return sources
}

/** What the task list shows about a linked task's agent: its state, kind (`claude`…) and since when. */
export interface TaskAgentBadge {
  state: AgentState
  /** The agent kind `agents.list` reports, or null when Orca does not say. */
  agent: string | null
  /** When the agent entered its state (ms since the epoch), or null when unknown. */
  since: number | null
}

/** An `agents.list` row, as far as the badge needs it. */
export interface ListedAgent {
  agent: string | null
  state: 'working' | 'blocked' | 'waiting' | 'done'
  stateStartedAt: number
}

/**
 * An agent's state in the list: `blocked` and `waiting` both need the person; `done` is news only
 * while its workspace is unread, idle after.
 */
function badgeStateOf(state: ListedAgent['state'], workspace: AgentState): AgentState {
  if (state === 'blocked' || state === 'waiting') return 'permission'
  if (state === 'done') return workspace === 'done' ? 'done' : 'idle'
  return state
}

/**
 * The badge of one workspace: its agent that most needs the person, the newest on a tie. Without
 * listed agents (an Orca without `agents.list`, or an agent it does not detect), the workspace
 * state alone, and nothing when that only says terminals are open.
 */
export function agentBadgeFor(workspace: AgentState, agents: readonly ListedAgent[] | null): TaskAgentBadge | null {
  const ranked = (agents ?? [])
    .map((a) => ({ ...a, badge: badgeStateOf(a.state, workspace) }))
    .sort((a, b) => AGENT_STATE_RANK[b.badge] - AGENT_STATE_RANK[a.badge] || b.stateStartedAt - a.stateStartedAt)
  const chosen = ranked[0]
  if (!chosen) return workspace === 'idle' ? null : { state: workspace, agent: null, since: null }
  return { state: chosen.badge, agent: chosen.agent, since: chosen.stateStartedAt }
}

/** Of several badges for one task (several linked workspaces), the one that most needs the person. */
export function strongestBadge(badges: readonly (TaskAgentBadge | null)[]): TaskAgentBadge | null {
  let best: TaskAgentBadge | null = null
  for (const badge of badges) {
    if (!badge) continue
    if (
      !best ||
      AGENT_STATE_RANK[badge.state] > AGENT_STATE_RANK[best.state] ||
      (AGENT_STATE_RANK[badge.state] === AGENT_STATE_RANK[best.state] && (badge.since ?? 0) > (best.since ?? 0))
    ) {
      best = badge
    }
  }
  return best
}
