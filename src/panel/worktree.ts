// "Start in worktree" actions: the Start form and opening the linked worktree. Atoms live in
// state.ts; api.ts loads the link when a task opens. Views call these and never the worker.
import { read, set, update } from 'orca'
import { toErrorShape, type PluginErrorShape } from '../shared/errors'
import { AGENTS, baseBranchProblem, worktreeNameProblem } from '../shared/worktree'
import { call, isOpen, loadWorktreeLink, messageFor, reloadTask } from './api'
import * as s from './state'

function patchView(taskId: string, patch: Partial<s.WorktreeView>): void {
  update(s.worktree, (w) => (w && w.taskId === taskId ? { ...w, ...patch } : w))
}

/** The worker writes these messages for people; ClickUp errors keep their fixed sentences. */
export function worktreeMessage(error: PluginErrorShape): string {
  const own = error.code === 'conflict' || error.code === 'not_found' || error.code === 'orca_failed' || error.code === 'invalid_input'
  return own && error.message ? error.message : messageFor(error)
}

/** Asks the worker for the draft (projects, rendered name and prompt) and opens the form. */
export async function openForm(taskId: string): Promise<void> {
  patchView(taskId, { busy: 'prepare', error: null, notice: null })
  try {
    const draft = await call('worktree.prepare', { taskId })
    if (!isOpen(taskId)) return
    set(s.worktreeForm, {
      taskId,
      draft,
      projectKey: draft.projectKey,
      baseBranch: draft.baseBranch,
      agent: draft.agent,
      name: draft.name,
      prompt: draft.prompt,
      starting: false,
      error: null
    })
  } catch (error) {
    patchView(taskId, { error: toErrorShape(error) })
  } finally {
    patchView(taskId, { busy: null })
  }
}

export type FormField = 'projectKey' | 'baseBranch' | 'agent' | 'name' | 'prompt'

export function patchForm(field: FormField, value: string): void {
  update(s.worktreeForm, (f) => (f ? { ...f, [field]: value, error: null } : f))
}

export function cancelForm(): void {
  set(s.worktreeForm, null)
}

/** Why Start is disabled, or null when the form can be sent. */
export function formProblem(form: s.WorktreeForm): string | null {
  if (!form.projectKey) return 'Pick an Orca project.'
  return worktreeNameProblem(form.name.trim()) ?? baseBranchProblem(form.baseBranch.trim())
}

const agentLabel = (id: string) => AGENTS.find((a) => a.id === id)?.label ?? id

export async function start(): Promise<void> {
  const form = read(s.worktreeForm)
  if (!form || form.starting || formProblem(form)) return
  const taskId = form.taskId
  update(s.worktreeForm, (f) => (f ? { ...f, starting: true, error: null } : f))
  try {
    const result = await call('worktree.start', {
      taskId,
      projectKey: form.projectKey,
      baseBranch: form.baseBranch.trim(),
      agent: form.agent,
      name: form.name.trim(),
      prompt: form.prompt
    })
    set(s.worktreeForm, null)
    const done = !result.created
      ? `Opened the existing worktree ${result.link.name}.`
      : form.agent === 'none'
        ? `Created worktree ${result.link.name}.`
        : `Created worktree ${result.link.name} and started ${agentLabel(form.agent)}.`
    patchView(taskId, {
      loading: false,
      state: { link: result.link, exists: true },
      error: null,
      notice: result.warning ? { tone: 'warning', text: `${done} ${result.warning}` } : { tone: 'success', text: done }
    })
    // The worker may have moved the task to the "status on start"; show it.
    if (result.created && isOpen(taskId)) void reloadTask()
  } catch (error) {
    update(s.worktreeForm, (f) => (f ? { ...f, starting: false, error: toErrorShape(error) } : f))
  }
}

/** Shows the linked worktree in Orca. When it is gone, the section falls back to Start. */
export async function openLinked(taskId: string): Promise<void> {
  patchView(taskId, { busy: 'open', error: null, notice: null })
  try {
    patchView(taskId, { state: await call('worktree.open', { taskId }) })
  } catch (error) {
    const shape = toErrorShape(error)
    patchView(taskId, { error: shape })
    if (shape.code === 'not_found') void loadWorktreeLink(taskId)
  } finally {
    patchView(taskId, { busy: null })
  }
}
