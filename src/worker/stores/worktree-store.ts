// Task ↔ worktree links and the last project and base branch per ClickUp List. Keys:
// 'worktree.link.<taskId>' (one WorktreeLink each) and 'worktree.lastByList' ({ [listId]: LastStart }).
// Kept on disconnect and cache.clear: they describe Orca worktrees, not ClickUp data. Worker-only.
import type { JsonValue } from 'orca'
import type { WorktreeLink } from '../../shared/model'
import type { KeyValueStore } from '../ports'

/** What the form remembers for a List. */
export interface LastStart {
  /** projectKey (src/shared/worktree.ts). */
  projectKey: string
  baseBranch: string
}

const linkKey = (taskId: string) => `worktree.link.${taskId}`
const LAST_KEY = 'worktree.lastByList'
/** Old Lists drop off so the map stays small. */
const MAX_LISTS = 200

const str = (v: unknown): v is string => typeof v === 'string'

function asLink(value: JsonValue | null): WorktreeLink | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (!str(v.taskId) || !str(v.projectId) || !str(v.name) || typeof v.createdAt !== 'number') return null
  if (v.hostId !== null && !str(v.hostId)) return null
  if (v.workspaceId !== null && !str(v.workspaceId)) return null
  return {
    taskId: v.taskId,
    projectId: v.projectId,
    hostId: v.hostId,
    workspaceId: v.workspaceId,
    name: v.name,
    createdAt: v.createdAt
  }
}

export class WorktreeStore {
  constructor(private readonly kv: KeyValueStore) {}

  async link(taskId: string): Promise<WorktreeLink | null> {
    return asLink(await this.kv.get(linkKey(taskId)))
  }

  async setLink(link: WorktreeLink): Promise<void> {
    await this.kv.set(linkKey(link.taskId), { ...link })
  }

  async deleteLink(taskId: string): Promise<void> {
    await this.kv.delete(linkKey(taskId))
  }

  private async lastMap(): Promise<Record<string, LastStart>> {
    const value = await this.kv.get(LAST_KEY)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
    const out: Record<string, LastStart> = {}
    for (const [listId, entry] of Object.entries(value)) {
      const e = entry as Record<string, unknown> | null
      if (e && str(e.projectKey) && str(e.baseBranch)) out[listId] = { projectKey: e.projectKey, baseBranch: e.baseBranch }
    }
    return out
  }

  async last(listId: string): Promise<LastStart | null> {
    return (await this.lastMap())[listId] ?? null
  }

  async setLast(listId: string, last: LastStart): Promise<void> {
    const map = await this.lastMap()
    delete map[listId]
    // Re-inserted last, so the oldest entries come first and are dropped first.
    const entries = [...Object.entries(map), [listId, last] as const].slice(-MAX_LISTS)
    await this.kv.set(LAST_KEY, Object.fromEntries(entries.map(([id, l]) => [id, { ...l }])))
  }
}
