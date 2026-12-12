// Narrow interfaces over the Orca worker API, so services and stores are unit-testable with plain
// fakes and never touch `orca` directly. src/worker/orca-adapters.ts implements them over OrcaWorkerApi.
import type { JsonValue } from 'orca'

/** The plugin's private JSON store (orca.storage). */
export interface KeyValueStore {
  get(key: string): Promise<JsonValue | null>
  set(key: string, value: JsonValue): Promise<void>
  delete(key: string): Promise<void>
}

/** The plugin's encrypted secrets (orca.secrets). */
export interface SecretStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
  /** 'unavailable': the OS has no keyring and `set` would fail. */
  protection(): Promise<'os-keyring' | 'unavailable'>
}

/** Pushes an event to every open panel (orca.panels.post). Typed by src/protocol.ts. */
export type PanelPoster = <E extends keyof import('orca').PluginPanelEvents>(
  event: E,
  payload: import('orca').PluginPanelEvents[E]
) => void

/** Injected clock, so time-based logic is testable. */
export type Clock = () => number

/** The OS clipboard. `write` answers false when no clipboard command worked. */
export interface Clipboard {
  write(text: string): Promise<boolean>
}

/** The plugin's own settings as Orca's Settings holds them (orca.settings, with declared defaults). */
export interface SettingsReader {
  read(): Promise<Record<string, JsonValue>>
}

/** A Git worktree workspace Orca knows. */
export interface OrcaWorktree {
  id: string
  name: string
  projectId: string | null
  hostId: string | null
  branch: string | null
}

/** Orca's projects and worktrees (workspace.* and project.list host calls). Errors are host errors. */
export interface OrcaWorkspaces {
  /** Git projects that are not hidden. */
  listProjects(): Promise<import('../shared/model').OrcaProject[]>
  /** Every worktree workspace Orca lists. */
  listWorktrees(): Promise<OrcaWorktree[]>
  /** Creates a worktree and, with `agent`, starts it there with `prompt`; Orca shows the new worktree. */
  create(input: {
    projectId: string
    hostId: string | null
    name: string
    baseBranch: string | null
    agent: string | null
    prompt: string | null
  }): Promise<{ workspaceId: string }>
  /** Shows a workspace in Orca. */
  open(workspaceId: string): Promise<void>
}

/**
 * Orca's own CLI (`orca worktree create`). Temporary: the plugin API starts agents only in a
 * terminal, while the CLI follows the person's Chat or terminal choice. Local projects only.
 */
export interface OrcaCli {
  /** Creates the worktree, shows it, and starts the agent with the prompt. Rejects with the CLI's message. */
  createWorktree(input: {
    projectId: string
    name: string
    baseBranch: string | null
    agent: string
    prompt: string | null
    /** The `orcaCliPath` setting; '' finds the CLI itself. */
    cliPath: string
  }): Promise<void>
}
