import { assert, test } from 'orca/testing'
import { cliArgs, cliCandidates, cliError } from './orca-cli'

test('cliArgs: repo by id, no parent, shown, JSON; optional parts only when given', () => {
  const base = { projectId: 'p1', name: 'PR-1-fix', agent: 'claude', cliPath: '' }
  assert.deepEqual(cliArgs({ ...base, baseBranch: null, prompt: null }), [
    'worktree', 'create', '--repo', 'id:p1', '--name', 'PR-1-fix', '--agent', 'claude', '--no-parent', '--activate', '--json'
  ])
  assert.deepEqual(cliArgs({ ...base, baseBranch: 'main', prompt: 'Do it' }), [
    'worktree', 'create', '--repo', 'id:p1', '--name', 'PR-1-fix', '--base-branch', 'main', '--agent', 'claude', '--prompt', 'Do it',
    '--no-parent', '--activate', '--json'
  ])
})

test('cliCandidates: setting, session CLI, the running app, the usual install, then PATH', () => {
  const list = cliCandidates('/opt/orca', { ORCA_CLI_COMMAND: '/s/orca' }, '/Applications/Orca.app/Contents/MacOS/Orca', 'darwin')
  assert.deepEqual(list, ['/opt/orca', '/s/orca', '/Applications/Orca.app/Contents/Resources/bin/orca', 'orca'])
  assert.deepEqual(cliCandidates('', { ORCA_CLI_COMMAND: 'relative' }, '/usr/bin/node', 'linux'), ['orca'])
})

test('cliError prefers the JSON error message, then the printed text', () => {
  assert.equal(cliError('{"ok":false,"error":{"code":"x","message":"Repo not found"}}', '', 1), 'Repo not found')
  assert.equal(cliError('', 'boom\n', 2), 'boom')
  assert.equal(cliError('', '', 3), 'orca exited with code 3')
})
