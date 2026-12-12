import { assert, describe, test } from 'orca/testing'
import { PluginError } from '../../shared/errors'
import type { WorktreeStartRequest } from '../../shared/model'
import { CacheStore } from '../stores/cache-store'
import { PrefsStore } from '../stores/prefs-store'
import { WorktreeStore } from '../stores/worktree-store'
import { FakeCli, FakeSettings, FakeTracker, FakeWorkspaces, manualClock, MemorySecrets, recordingPoster } from '../testing/fakes'
import { MemoryKeyValueStore } from '../testing/memory-kv'
import { AuthService } from './auth-service'
import { TaskService } from './task-service'
import { WorktreeService } from './worktree-service'

const NAME = '86c1x2a-Migrate-billing-webhooks-to-v2'

async function world() {
  const kv = new MemoryKeyValueStore()
  const cache = new CacheStore(kv)
  const tracker = new FakeTracker()
  const { post } = recordingPoster()
  const clock = manualClock()
  const auth = new AuthService({ secrets: new MemorySecrets(), kv, prefs: new PrefsStore(kv), cache, post, trackerFor: () => tracker })
  await auth.connect('pk_1')
  const tasks = new TaskService({ auth, cache, post, clock: clock.now })
  const orca = new FakeWorkspaces()
  const cli = new FakeCli(orca)
  const settings = new FakeSettings()
  // Most tests cover the plugin API route; the 'cli' block below sets the default route itself.
  settings.values = { launchVia: 'api' }
  const store = new WorktreeStore(kv)
  const worktree = new WorktreeService({ tasks, orca, cli, settings, store, osUser: () => 'jmattes', clock: clock.now })
  return { kv, tracker, orca, cli, settings, store, worktree }
}

function request(overrides: Partial<WorktreeStartRequest> = {}): WorktreeStartRequest {
  return { taskId: '86c1x2a', projectKey: 'local|p1', baseBranch: '', agent: 'claude', name: NAME, prompt: 'Do it', ...overrides }
}

async function rejects(work: Promise<unknown>, code: string) {
  await assert.rejects(work, (e: unknown) => e instanceof PluginError && e.code === code)
}

describe('WorktreeService.prepare', () => {
  test('renders the default name and prompt and picks the only project', async () => {
    const w = await world()
    const draft = await w.worktree.prepare('86c1x2a')
    assert.equal(draft.name, NAME)
    assert.ok(draft.prompt.includes('# Migrate billing webhooks to v2'))
    assert.ok(draft.prompt.includes('Move /webhooks/stripe to thin events.'))
    assert.equal(draft.projectKey, 'local|p1')
    assert.equal(draft.agent, 'claude')
    assert.equal(draft.baseBranch, '')
    assert.equal(draft.unknownMappedProject, null)
  })

  test('the List entry of projectByList beats the Space entry; an unknown project is reported', async () => {
    const w = await world()
    w.orca.projects.push({ id: 'p2', name: 'API', hostId: 'local', path: '/code/api' })
    w.settings.values.projectByList = 's1 = web\nL1 = api'
    assert.equal((await w.worktree.prepare('86c1x2a')).projectKey, 'local|p2')
    w.settings.values.projectByList = 's1 = web'
    assert.equal((await w.worktree.prepare('86c1x2a')).projectKey, 'local|p1')
    w.settings.values.projectByList = 'L1 = gone'
    const draft = await w.worktree.prepare('86c1x2a')
    assert.equal(draft.projectKey, '')
    assert.equal(draft.unknownMappedProject, 'gone')
  })

  test('templates, slug and user come from the settings', async () => {
    const w = await world()
    w.tracker.detail = { ...w.tracker.detail, customId: 'PR-2811', name: 'Änderungen am Workflow' }
    w.settings.values = { launchVia: 'api', worktreeNameTemplate: '{user}_{customId}_{title}', userName: 'Jorg', slugSeparator: '-', slugUmlauts: 'strip', defaultAgent: 'codex' }
    const draft = await w.worktree.prepare('86c1x2a')
    assert.equal(draft.name, 'Jorg_PR-2811_Anderungen-am-Workflow')
    assert.equal(draft.agent, 'codex')
    w.settings.values.userName = ''
    assert.equal((await w.worktree.prepare('86c1x2a')).name, 'jmattes_PR-2811_Anderungen-am-Workflow')
  })

  test('the last project and base branch of the List come back', async () => {
    const w = await world()
    w.orca.projects.push({ id: 'p2', name: 'API', hostId: 'local', path: '/code/api' })
    assert.equal((await w.worktree.prepare('86c1x2a')).projectKey, '')
    await w.worktree.start(request({ projectKey: 'local|p2', baseBranch: 'develop' }))
    await w.store.deleteLink('86c1x2a')
    const draft = await w.worktree.prepare('86c1x2a')
    assert.equal(draft.projectKey, 'local|p2')
    assert.equal(draft.baseBranch, 'develop')
  })
})

describe('WorktreeService.start', () => {
  test('creates the worktree with the agent and prompt, links it and remembers the List', async () => {
    const w = await world()
    const result = await w.worktree.start(request({ baseBranch: 'main' }))
    assert.equal(result.created, true)
    assert.equal(result.workspaceId, 'ws1')
    assert.equal(result.warning, null)
    assert.deepEqual(w.orca.creates, [{ projectId: 'p1', hostId: 'local', name: NAME, baseBranch: 'main', agent: 'claude', prompt: 'Do it' }])
    assert.deepEqual(await w.worktree.linkState('86c1x2a'), { link: result.link, exists: true })
    assert.deepEqual(await w.store.last('L1'), { projectKey: 'local|p1', baseBranch: 'main' })
  })

  test('a second start opens the same worktree instead of creating another', async () => {
    const w = await world()
    await w.worktree.start(request())
    const again = await w.worktree.start(request({ name: 'other-name' }))
    assert.equal(again.created, false)
    assert.equal(again.workspaceId, 'ws1')
    assert.equal(w.orca.creates.length, 1)
    assert.deepEqual(w.orca.opened, ['ws1'])
  })

  test('a worktree removed in Orca is created again', async () => {
    const w = await world()
    await w.worktree.start(request())
    w.orca.worktrees = []
    assert.equal((await w.worktree.linkState('86c1x2a')).exists, false)
    const again = await w.worktree.start(request())
    assert.equal(again.created, true)
    assert.equal(again.workspaceId, 'ws2')
  })

  test('"No agent" creates only the worktree', async () => {
    const w = await world()
    await w.worktree.start(request({ agent: 'none' }))
    assert.equal(w.orca.creates[0]?.agent, null)
    assert.equal(w.orca.creates[0]?.prompt, null)
  })

  test('an error after the worktree exists still links it and warns', async () => {
    const w = await world()
    w.orca.createFails = { error: new Error('agent failed to start in ws1'), created: true }
    const result = await w.worktree.start(request())
    assert.equal(result.created, true)
    assert.equal(result.workspaceId, 'ws1')
    assert.ok(result.warning?.includes('agent failed to start'))
    assert.equal((await w.store.link('86c1x2a'))?.workspaceId, 'ws1')
  })

  test('a failed create leaves no link behind', async () => {
    const w = await world()
    w.orca.createFails = { error: new Error('not a git repository'), created: false }
    await rejects(w.worktree.start(request()), 'orca_failed')
    assert.equal(await w.store.link('86c1x2a'), null)
  })

  test('a taken name is refused before Orca is asked', async () => {
    const w = await world()
    w.orca.worktrees.push({ id: 'old', name: NAME, projectId: 'p1', hostId: 'local', branch: `jm/${NAME}` })
    await rejects(w.worktree.start(request()), 'conflict')
    assert.equal(w.orca.creates.length, 0)
    assert.equal(await w.store.link('86c1x2a'), null)
  })

  test('a double press creates one worktree', async () => {
    const w = await world()
    const first = w.worktree.start(request())
    await rejects(w.worktree.start(request()), 'conflict')
    await first
    assert.equal(w.orca.creates.length, 1)
  })

  test('an unknown project is not_found', async () => {
    const w = await world()
    await rejects(w.worktree.start(request({ projectKey: 'local|nope' })), 'not_found')
  })

  test('statusOnStart moves the task; a refused status is a warning, not a failure', async () => {
    const w = await world()
    w.settings.values.statusOnStart = 'in progress'
    await w.worktree.start(request())
    assert.deepEqual(w.tracker.calls.find((c) => c.method === 'setStatus')?.args, ['86c1x2a', 'in progress'])

    const v = await world()
    v.settings.values.statusOnStart = 'in progress'
    v.tracker.fail.setStatus = new PluginError('invalid_input', 'Status does not exist')
    const result = await v.worktree.start(request())
    assert.equal(result.created, true)
    assert.ok(result.warning?.includes('in progress'))
  })

  test('statusOnStart equal to the current status sends nothing', async () => {
    const w = await world()
    w.settings.values.statusOnStart = 'TO DO'
    await w.worktree.start(request())
    assert.equal(w.tracker.count('setStatus'), 0)
  })
})

describe('WorktreeService links', () => {
  test('a link that lost its create answer is repaired by name', async () => {
    const w = await world()
    await w.store.setLink({ taskId: '86c1x2a', projectId: 'p1', hostId: 'local', workspaceId: null, name: NAME, createdAt: 1 })
    w.orca.worktrees.push({ id: 'ws9', name: 'renamed in Orca', projectId: 'p1', hostId: null, branch: `jm/${NAME}` })
    const state = await w.worktree.linkState('86c1x2a')
    assert.equal(state.exists, true)
    assert.equal((await w.store.link('86c1x2a'))?.workspaceId, 'ws9')
  })

  test('open shows the linked worktree, or is not_found', async () => {
    const w = await world()
    await rejects(w.worktree.open('86c1x2a'), 'not_found')
    await w.worktree.start(request())
    await w.worktree.open('86c1x2a')
    assert.deepEqual(w.orca.opened, ['ws1'])
  })
})

describe('WorktreeService with launchVia "cli"', () => {
  test('by default, creates through the CLI and links the worktree it finds by name', async () => {
    const w = await world()
    w.settings.values = { orcaCliPath: '/opt/orca' }
    const result = await w.worktree.start(request({ baseBranch: 'main' }))
    assert.equal(w.orca.creates.length, 0)
    assert.deepEqual(w.cli.creates, [{ projectId: 'p1', name: NAME, baseBranch: 'main', agent: 'claude', prompt: 'Do it', cliPath: '/opt/orca' }])
    assert.equal(result.workspaceId, `identity:${NAME}`)
    assert.equal((await w.store.link('86c1x2a'))?.workspaceId, `identity:${NAME}`)
  })

  test('no agent, or a project on another host, uses the plugin API', async () => {
    const w = await world()
    w.settings.values = { launchVia: 'cli' }
    await w.worktree.start(request({ agent: 'none' }))
    assert.equal(w.cli.creates.length, 0)
    assert.equal(w.orca.creates.length, 1)

    const v = await world()
    v.settings.values = { launchVia: 'cli' }
    v.orca.projects = [{ id: 'p1', name: 'web', hostId: 'ssh:box', path: '/srv/web' }]
    await v.worktree.start(request({ projectKey: 'ssh:box|p1' }))
    assert.equal(v.cli.creates.length, 0)
    assert.equal(v.orca.creates.length, 1)
  })

  test('created but not listed yet: the link waits and the next look finds it', async () => {
    const w = await world()
    w.settings.values = { launchVia: 'cli' }
    w.cli.outcome = 'unlisted'
    await rejects(w.worktree.start(request()), 'orca_failed')
    assert.equal((await w.store.link('86c1x2a'))?.workspaceId, null)
    w.orca.worktrees.push({ id: 'identity:late', name: NAME, projectId: 'p1', hostId: 'local', branch: NAME })
    assert.equal((await w.worktree.linkState('86c1x2a')).exists, true)
  })

  test('a failing CLI leaves no link and passes its message on', async () => {
    const w = await world()
    w.settings.values = { launchVia: 'cli' }
    w.cli.outcome = new Error('Repo not found')
    await assert.rejects(w.worktree.start(request()), (e: unknown) => e instanceof PluginError && e.code === 'orca_failed' && e.message.includes('Repo not found'))
    assert.equal(await w.store.link('86c1x2a'), null)
  })
})
