// The only module (besides worker.ts) that touches the Orca worker API: implements the ports.
import type { OrcaWorkerApi } from 'orca/worker'
import type { KeyValueStore, OrcaWorkspaces, PanelPoster, SecretStore, SettingsReader } from './ports'

export function keyValueStore(orca: OrcaWorkerApi): KeyValueStore {
  return {
    get: (key) => orca.storage.get(key),
    set: (key, value) => orca.storage.set(key, value),
    delete: (key) => orca.storage.delete(key)
  }
}

export function secretStore(orca: OrcaWorkerApi): SecretStore {
  return {
    get: (key) => orca.secrets.get(key),
    set: (key, value) => orca.secrets.set(key, value),
    delete: (key) => orca.secrets.delete(key),
    protection: async () => (await orca.host.call('secrets.protection', {})).status
  }
}

export function panelPoster(orca: OrcaWorkerApi): PanelPoster {
  return (event, payload) => orca.panels.post(event, payload)
}

export function settingsReader(orca: OrcaWorkerApi): SettingsReader {
  return { read: () => orca.settings.get() }
}

export function orcaWorkspaces(orca: OrcaWorkerApi): OrcaWorkspaces {
  return {
    listProjects: async () => {
      const { projects } = await orca.host.call('project.list', {})
      return projects
        .filter((p) => p.kind === 'git' && !p.hidden)
        .map((p) => ({ id: p.id, name: p.name, hostId: p.hostId, path: p.path }))
    },
    listWorktrees: async () => {
      const { workspaces } = await orca.host.call('workspace.list', {})
      return workspaces
        .filter((w) => w.kind === 'worktree')
        .map((w) => ({ id: w.id, name: w.name, projectId: w.projectId ?? null, hostId: w.hostId, branch: w.branch }))
    },
    create: async (input) => {
      // Orca refuses unknown or empty optional fields, so only the given ones are sent.
      const { workspaceId } = await orca.host.call('workspace.create', {
        projectId: input.projectId,
        name: input.name,
        open: true,
        ...(input.hostId ? { hostId: input.hostId } : {}),
        ...(input.baseBranch ? { baseBranch: input.baseBranch } : {}),
        ...(input.agent ? { agent: input.agent, ...(input.prompt ? { prompt: input.prompt } : {}) } : {})
      })
      return { workspaceId }
    },
    open: async (workspaceId) => {
      await orca.host.call('workspace.open', { workspaceId })
    }
  }
}
