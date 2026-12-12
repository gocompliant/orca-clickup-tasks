import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { orcaWorkspaces } from './orca-adapters'

function recordingOrca(results: Record<string, unknown>) {
  const calls: { method: string; params: unknown }[] = []
  const orca = { host: { call: async (method: string, params: unknown) => { calls.push({ method, params }); return results[method] } } }
  return { calls, orca: orca as unknown as OrcaWorkerApi }
}

test('create sends only the given fields, opens the worktree, and sends a prompt only with an agent', async () => {
  const { calls, orca } = recordingOrca({ 'workspace.create': { workspaceId: 'ws1' } })
  const port = orcaWorkspaces(orca)
  await port.create({ projectId: 'p1', hostId: null, name: 'n', baseBranch: null, agent: null, prompt: 'ignored' })
  await port.create({ projectId: 'p1', hostId: 'ssh:box', name: 'n', baseBranch: 'main', agent: 'claude', prompt: 'go' })
  assert.deepEqual(calls.map((c) => c.params), [
    { projectId: 'p1', name: 'n', open: true },
    { projectId: 'p1', name: 'n', open: true, hostId: 'ssh:box', baseBranch: 'main', agent: 'claude', prompt: 'go' }
  ])
})

test('projects are Git projects that are not hidden; worktrees leave folders out', async () => {
  const { orca } = recordingOrca({
    'project.list': {
      projects: [
        { id: 'p1', name: 'web', kind: 'git', hostId: 'local', path: '/w' },
        { id: 'p2', name: 'notes', kind: 'folder', hostId: 'local', path: '/n' },
        { id: 'p3', name: 'old', kind: 'git', hostId: 'local', path: '/o', hidden: true }
      ],
      truncated: false
    },
    'workspace.list': {
      workspaces: [
        { id: 'ws1', kind: 'worktree', name: 'a', projectId: 'p1', path: '/w/a', branch: 'a', hostId: 'local' },
        { id: 'f1', kind: 'folder', name: 'n', path: '/n', branch: null, hostId: null }
      ],
      truncated: true
    }
  })
  const port = orcaWorkspaces(orca)
  assert.deepEqual((await port.listProjects()).map((p) => p.id), ['p1'])
  assert.deepEqual(await port.listWorktrees(), [{ id: 'ws1', name: 'a', projectId: 'p1', hostId: 'local', branch: 'a' }])
})
