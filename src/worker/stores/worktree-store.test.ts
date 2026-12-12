import { assert, test } from 'orca/testing'
import { MemoryKeyValueStore } from '../testing/memory-kv'
import { WorktreeStore } from './worktree-store'

test('links round-trip; a malformed value reads as no link', async () => {
  const kv = new MemoryKeyValueStore()
  const store = new WorktreeStore(kv)
  const link = { taskId: 't1', projectId: 'p1', hostId: null, workspaceId: 'ws1', name: 'n', createdAt: 5 }
  await store.setLink(link)
  assert.deepEqual(await store.link('t1'), link)
  await kv.set('worktree.link.t2', { taskId: 't2', projectId: 7 })
  assert.equal(await store.link('t2'), null)
  await store.deleteLink('t1')
  assert.equal(await store.link('t1'), null)
})

test('the last start per List keeps the newest 200 Lists', async () => {
  const store = new WorktreeStore(new MemoryKeyValueStore())
  for (let i = 0; i < 205; i++) await store.setLast(`L${i}`, { projectKey: 'local|p1', baseBranch: '' })
  assert.equal(await store.last('L0'), null)
  assert.deepEqual(await store.last('L204'), { projectKey: 'local|p1', baseBranch: '' })
  await store.setLast('L5', { projectKey: 'local|p2', baseBranch: 'dev' })
  assert.deepEqual(await store.last('L5'), { projectKey: 'local|p2', baseBranch: 'dev' })
})
