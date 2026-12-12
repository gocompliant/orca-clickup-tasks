// Wiring: the real activate(orca) over Orca's mock host. Service behaviour is tested beside each service.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const CAPABILITIES = ['secrets:own', 'storage:own', 'settings:own', 'workspace:read', 'workspace:create', 'workspace:write', 'agent:launch']

test('answers Result envelopes: disconnected state and a typed error', async () => {
  const host = mockHost({ capabilities: CAPABILITIES, results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })

  const state = await worker.request('auth.state')
  assert.deepEqual(state, {
    ok: true,
    value: { connected: false, user: null, teams: [], teamId: null, secretProtection: 'os-keyring' }
  })

  const list = await worker.request('tasks.list', {})
  assert.equal(list.ok, false)
  assert.equal(list.ok === false && list.error.code, 'not_connected')

  const bad = await worker.request('auth.connect', { token: '' })
  assert.equal(bad.ok === false && bad.error.code, 'invalid_input')

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('Browse and comment requests validate their input before needing a connection', async () => {
  const host = mockHost({ capabilities: CAPABILITIES, results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const code = (r: unknown) => (r as { ok: boolean; error?: { code: string } }).error?.code

  assert.equal(code(await worker.request('browse.tasks', { listId: 'L1', page: -1, includeClosed: false })), 'invalid_input')
  assert.equal(code(await worker.request('browse.tasks', { listId: '', page: 0, includeClosed: false })), 'invalid_input')
  assert.equal(code(await worker.request('browse.children', { spaceId: '' })), 'invalid_input')
  assert.equal(
    code(await worker.request('tasks.comments', { taskId: 't', before: { start: 'x', startId: 'c' } as never })),
    'invalid_input'
  )
  assert.equal(code(await worker.request('browse.spaces', {})), 'not_connected')
  assert.equal(code(await worker.request('tasks.comments', { taskId: 't' })), 'not_connected')
  await worker.deactivate()
})

test('clipboard.copyTaskUrl copies only ClickUp task links', async () => {
  const host = mockHost({ capabilities: CAPABILITIES })
  const worker = await mountWorker(main, { host })
  for (const url of ['', 'https://evil.test/x', 'http://app.clickup.com/t/1', 'https://app.clickup.com/t/1 rm -rf']) {
    const refused = await worker.request('clipboard.copyTaskUrl', { url })
    assert.equal(refused.ok === false && refused.error.code, 'invalid_input')
  }
  await worker.deactivate()
})

test('cache.clear answers ok without a connection', async () => {
  const host = mockHost({ capabilities: CAPABILITIES, results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const cleared = await worker.request('cache.clear')
  assert.deepEqual(cleared, { ok: true, value: { ok: true } })
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

const LINK = { taskId: 't1', projectId: 'p1', hostId: 'local', workspaceId: 'ws1', name: 'PR-1-fix', createdAt: 1 }
const WORKSPACES = {
  workspaces: [{ id: 'ws1', kind: 'worktree', name: 'PR-1-fix', projectId: 'p1', path: '/w/PR-1-fix', branch: 'jm/PR-1-fix', hostId: 'local' }],
  truncated: false
}

test('worktree.link and worktree.open reach Orca through the adapters without refusals', async () => {
  const host = mockHost({
    capabilities: CAPABILITIES,
    storage: { 'worktree.link.t1': LINK },
    results: { 'workspace.list': WORKSPACES, 'workspace.open': { opened: true } }
  })
  const worker = await mountWorker(main, { host })
  assert.deepEqual(await worker.request('worktree.link', { taskId: 't1' }), { ok: true, value: { link: LINK, exists: true } })
  assert.deepEqual(await worker.request('worktree.link', { taskId: 't2' }), { ok: true, value: { link: null, exists: false } })
  const opened = await worker.request('worktree.open', { taskId: 't1' })
  assert.equal(opened.ok, true)
  assert.deepEqual(host.callsOf('workspace.open'), [{ workspaceId: 'ws1' }])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('worktree.start refuses a bad form before reading the task', async () => {
  const host = mockHost({ capabilities: CAPABILITIES })
  const worker = await mountWorker(main, { host })
  const good = { taskId: 't1', projectKey: 'local|p1', baseBranch: '', agent: 'claude', name: 'PR-1-fix', prompt: 'x' }
  const code = (r: unknown) => (r as { ok: boolean; error?: { code: string; message: string } }).error
  for (const bad of [{ name: 'has space' }, { name: '' }, { agent: 'vim' }, { baseBranch: 'a..b' }, { projectKey: '' }, { prompt: 'x'.repeat(16_001) }]) {
    const answer = code(await worker.request('worktree.start', { ...good, ...bad }))
    assert.equal(answer?.code, 'invalid_input', JSON.stringify(bad))
  }
  assert.equal(host.callsOf('workspace.create').length, 0)
  await worker.deactivate()
})
