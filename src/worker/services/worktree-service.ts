// "Start in worktree": renders the task into a worktree name and an agent prompt, asks Orca to create
// the worktree and start the agent, and keeps the task ↔ worktree link so a second start opens it.
import { messageOf, PluginError } from '../../shared/errors'
import type {
  OrcaProject,
  TaskDetail,
  WorktreeDraft,
  WorktreeLink,
  WorktreeLinkState,
  WorktreeStartRequest,
  WorktreeStartResult
} from '../../shared/model'
import {
  findProject,
  parseProjectMap,
  parseSettings,
  projectKey,
  renderPrompt,
  renderWorktreeName,
  taskTokens,
  type WorktreeSettings
} from '../../shared/worktree'
import type { Clock, OrcaCli, OrcaWorkspaces, OrcaWorktree, SettingsReader } from '../ports'
import type { WorktreeStore } from '../stores/worktree-store'

/** The two TaskService calls this service needs, so tests can pass a small fake. */
export interface TaskReader {
  get(taskId: string, options?: { reuse?: boolean }): Promise<TaskDetail>
  update(request: { taskId: string; status?: string }): Promise<void>
}

export interface WorktreeServiceDeps {
  tasks: TaskReader
  orca: OrcaWorkspaces
  /** Orca's CLI, for the `launchVia: 'cli'` setting. */
  cli: OrcaCli
  settings: SettingsReader
  store: WorktreeStore
  /** The OS user name, for `{user}` when the `userName` setting is empty. */
  osUser: () => string
  clock: Clock
}

const sameHost = (a: string | null, b: string | null) => (a ?? 'local') === (b ?? 'local')

/** Orca may add its branch prefix or a suffix; the worktree still carries the name or ends its branch with it. */
const hasName = (w: OrcaWorktree, name: string) => w.name === name || w.branch === name || (w.branch?.endsWith(`/${name}`) ?? false)

/** Runs an Orca host call; its failure becomes 'orca_failed' with Orca's own message. */
async function orcaCall<T>(what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof PluginError) throw error
    throw new PluginError('orca_failed', `${what}: ${messageOf(error)}`)
  }
}

export class WorktreeService {
  /** Task ids with a start in flight: a double press must not create two worktrees. */
  private readonly starting = new Set<string>()

  constructor(private readonly deps: WorktreeServiceDeps) {}

  private async settings(): Promise<WorktreeSettings> {
    return parseSettings(await this.deps.settings.read())
  }

  private async projects(): Promise<OrcaProject[]> {
    const projects = await orcaCall('Could not list Orca projects', () => this.deps.orca.listProjects())
    return [...projects].sort((a, b) => a.name.localeCompare(b.name))
  }

  private async worktrees(): Promise<OrcaWorktree[]> {
    return orcaCall('Could not list Orca worktrees', () => this.deps.orca.listWorktrees())
  }

  /** The worktree a link points at, if Orca still has it. A link whose create answer was lost is found by name. */
  private async resolve(link: WorktreeLink): Promise<OrcaWorktree | null> {
    const worktrees = await this.worktrees()
    if (link.workspaceId) return worktrees.find((w) => w.id === link.workspaceId) ?? null
    const matches = worktrees.filter(
      (w) => w.projectId === link.projectId && sameHost(w.hostId, link.hostId) && hasName(w, link.name)
    )
    return matches.length === 1 ? matches[0]! : null
  }

  /** The task's link, and whether Orca still has its worktree. Repairs a link that lost its id. */
  async linkState(taskId: string): Promise<WorktreeLinkState> {
    const link = await this.deps.store.link(taskId)
    if (!link) return { link: null, exists: false }
    const found = await this.resolve(link)
    if (!found) return { link, exists: false }
    if (link.workspaceId === found.id) return { link, exists: true }
    const repaired = { ...link, workspaceId: found.id }
    await this.deps.store.setLink(repaired)
    return { link: repaired, exists: true }
  }

  /** What the Start form opens with: projects, a suggested project and base branch, and the rendered name and prompt. */
  async prepare(taskId: string): Promise<WorktreeDraft> {
    const [settings, task, projects] = await Promise.all([
      this.settings(),
      this.deps.tasks.get(taskId, { reuse: true }),
      this.projects()
    ])
    const tokens = taskTokens(task, { slug: settings.slug, user: settings.userName || this.deps.osUser() })

    const map = parseProjectMap(settings.projectByList)
    const mapped = map.get(task.list.id) ?? (task.spaceId ? map.get(task.spaceId) : undefined) ?? null
    const mappedProject = mapped ? findProject(projects, mapped) : null
    const last = await this.deps.store.last(task.list.id)
    const lastProject = last ? projects.find((p) => projectKey(p) === last.projectKey) ?? null : null
    const chosen = mappedProject ?? lastProject ?? (projects.length === 1 ? projects[0]! : null)
    const key = chosen ? projectKey(chosen) : ''

    return {
      taskId,
      projects,
      projectKey: key,
      baseBranch: last && last.projectKey === key ? last.baseBranch : '',
      agent: settings.defaultAgent,
      name: renderWorktreeName(settings.worktreeNameTemplate, tokens, settings.slug),
      prompt: renderPrompt(settings.promptTemplate, tokens),
      unknownMappedProject: mapped && !mappedProject ? mapped : null
    }
  }

  /** Opens the task's worktree when it still exists; otherwise creates it and starts the agent. */
  async start(request: WorktreeStartRequest): Promise<WorktreeStartResult> {
    if (this.starting.has(request.taskId)) {
      throw new PluginError('conflict', 'A worktree for this task is already being created.')
    }
    this.starting.add(request.taskId)
    try {
      return await this.startOnce(request)
    } finally {
      this.starting.delete(request.taskId)
    }
  }

  /** Shows the task's linked worktree in Orca. */
  async open(taskId: string): Promise<WorktreeLinkState> {
    const state = await this.linkState(taskId)
    if (!state.exists || !state.link?.workspaceId) {
      throw new PluginError('not_found', 'The worktree for this task no longer exists in Orca.')
    }
    const workspaceId = state.link.workspaceId
    await orcaCall('Could not open the worktree', () => this.deps.orca.open(workspaceId))
    return state
  }

  private async startOnce(request: WorktreeStartRequest): Promise<WorktreeStartResult> {
    const existing = await this.linkState(request.taskId)
    if (existing.exists && existing.link?.workspaceId) {
      const workspaceId = existing.link.workspaceId
      await orcaCall('Could not open the worktree', () => this.deps.orca.open(workspaceId))
      return { workspaceId, created: false, link: existing.link, warning: null }
    }

    const [settings, task, projects] = await Promise.all([
      this.settings(),
      this.deps.tasks.get(request.taskId, { reuse: true }),
      this.projects()
    ])
    const project = projects.find((p) => projectKey(p) === request.projectKey)
    if (!project) throw new PluginError('not_found', 'That Orca project is no longer available. Pick another one.')

    const worktrees = await this.worktrees()
    const taken = worktrees.some(
      (w) => w.projectId === project.id && sameHost(w.hostId, project.hostId) && hasName(w, request.name)
    )
    if (taken) {
      throw new PluginError('conflict', `${project.name} already has a worktree named "${request.name}". Change the name.`)
    }

    // Saved before the create, so a lost answer can be found again by name (see resolve).
    const pending: WorktreeLink = {
      taskId: request.taskId,
      projectId: project.id,
      hostId: project.hostId,
      workspaceId: null,
      name: request.name,
      createdAt: this.deps.clock()
    }
    await this.deps.store.setLink(pending)

    const agent = request.agent === 'none' ? null : request.agent
    const prompt = agent && request.prompt.trim() ? request.prompt : null
    // The CLI starts the agent as the person's Chat or terminal setting says; the API only in a terminal.
    const viaCli = settings.launchVia === 'cli' && agent !== null && (project.hostId ?? 'local') === 'local'
    let workspaceId: string | null
    let warning: string | null = null
    try {
      if (viaCli) {
        await this.deps.cli.createWorktree({
          projectId: project.id,
          name: request.name,
          baseBranch: request.baseBranch || null,
          agent,
          prompt,
          cliPath: settings.orcaCliPath
        })
        // The CLI names worktrees by another id; the plugin finds its own id by name below.
        workspaceId = null
      } else {
        const created = await this.deps.orca.create({
          projectId: project.id,
          hostId: project.hostId,
          name: request.name,
          baseBranch: request.baseBranch || null,
          agent,
          prompt
        })
        workspaceId = created.workspaceId
      }
    } catch (error) {
      // Orca answers an error when the agent fails after the worktree exists, or the answer can be lost.
      const found = await this.resolve(pending).catch(() => null)
      if (!found) {
        await this.deps.store.deleteLink(request.taskId)
        throw new PluginError('orca_failed', `Orca could not create the worktree: ${messageOf(error)}`)
      }
      workspaceId = found.id
      warning = `The worktree was created, but Orca reported: ${messageOf(error)}`
    }
    if (workspaceId === null) {
      const found = await this.resolve(pending).catch(() => null)
      // The pending link stays: the next linkState finds the worktree by name once Orca lists it.
      if (!found) {
        throw new PluginError('orca_failed', 'Orca created the worktree, but the plugin could not find it yet. Press Start in worktree again to link it.')
      }
      workspaceId = found.id
    }

    const link = { ...pending, workspaceId }
    await this.deps.store.setLink(link)
    await this.deps.store.setLast(task.list.id, { projectKey: request.projectKey, baseBranch: request.baseBranch })

    const status = settings.statusOnStart
    if (status && status.toLowerCase() !== task.status.name.toLowerCase()) {
      try {
        await this.deps.tasks.update({ taskId: task.id, status })
      } catch (error) {
        const note = `The ClickUp status could not change to "${status}": ${messageOf(error)}`
        warning = warning ? `${warning} ${note}` : note
      }
    }
    return { workspaceId, created: true, link, warning }
  }
}
