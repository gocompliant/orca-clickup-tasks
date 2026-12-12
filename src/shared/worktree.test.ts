import { assert, describe, test } from 'orca/testing'
import type { OrcaProject, TaskDetail } from './model'
import {
  baseBranchProblem,
  checklistsMarkdown,
  cleanWorktreeName,
  DEFAULT_SETTINGS,
  findProject,
  parseProjectMap,
  parseSettings,
  renderPrompt,
  renderTemplate,
  renderWorktreeName,
  slugify,
  taskTokens,
  tidyMarkdown,
  transliterate,
  worktreeNameProblem,
  type SlugOptions
} from './worktree'

const slug: SlugOptions = { maxLength: 60, separator: '-', umlauts: 'strip' }

function task(overrides: Partial<TaskDetail> = {}): TaskDetail {
  return {
    id: '86c1x2a',
    customId: 'PR-2811',
    name: 'Workflow-Schritt geht bei Abschliessen auf Error',
    status: { name: 'to do', type: 'open' },
    priority: null,
    dueDate: null,
    url: 'https://app.clickup.com/t/86c1x2a',
    list: { id: 'L1', name: 'Backlog' },
    location: 'Product › Backlog',
    parentId: null,
    updatedAt: 1,
    createdAt: null,
    timeEstimateMs: null,
    description: 'Steps to reproduce.',
    checklists: [],
    subtasks: [],
    tags: [],
    assignees: [],
    watchers: [],
    startDate: null,
    spaceId: 'S1',
    timeSpentMs: null,
    attachments: [],
    customFields: [],
    ...overrides
  }
}

describe('slugify', () => {
  test('joins words with the separator and keeps case', () => {
    assert.equal(slugify('Fix: login redirect (Safari)!', slug), 'Fix-login-redirect-Safari')
    assert.equal(slugify('Fix login', { ...slug, separator: '_' }), 'Fix_login')
  })

  test('strip mode drops accents: Ä → A, é → e, ß → ss', () => {
    assert.equal(slugify('Änderungen für Öffnungszeiten', slug), 'Anderungen-fur-Offnungszeiten')
    assert.equal(slugify('Café straße', slug), 'Cafe-strasse')
  })

  test('expand mode writes umlauts out: Ä → Ae, ü → ue', () => {
    assert.equal(slugify('Änderungen für Öffnungszeiten', { ...slug, umlauts: 'expand' }), 'Aenderungen-fuer-Oeffnungszeiten')
    assert.equal(transliterate('Grüsse', 'expand'), 'Gruesse')
  })

  test('cuts at a word end within the maximum length', () => {
    const cut = slugify('one two three four five', { ...slug, maxLength: 14 })
    assert.equal(cut, 'one-two-three')
    assert.ok(cut.length <= 14)
  })

  test('a single word longer than the maximum is cut, not dropped', () => {
    assert.equal(slugify('Donaudampfschifffahrt', { ...slug, maxLength: 10 }), 'Donaudampf')
  })

  test('nothing usable gives an empty slug', () => {
    assert.equal(slugify('  ??? !!  ', slug), '')
  })
})

describe('renderTemplate', () => {
  const tokens = { id: '86c1', customId: '', title: 'Fix-login' }

  test('a fallback chain takes the first non-empty value', () => {
    assert.equal(renderTemplate('{customId|id}-{title}', tokens), '86c1-Fix-login')
    assert.equal(renderTemplate('{customId|id}', { ...tokens, customId: 'PR-1' }), 'PR-1')
  })

  test('a missing custom ID renders empty', () => {
    assert.equal(renderTemplate('[{customId}]', tokens), '[]')
  })

  test('an unknown token stays as written so the preview shows the typo', () => {
    assert.equal(renderTemplate('{titel}-{id}', tokens), '{titel}-86c1')
    assert.equal(renderTemplate('{customId|nope}', tokens), '{customId|nope}')
  })
})

describe('worktree names', () => {
  test('the default template: custom ID, else ID, then the slugged title', () => {
    const tokens = taskTokens(task(), { slug, user: 'jmattes' })
    assert.equal(
      renderWorktreeName(DEFAULT_SETTINGS.worktreeNameTemplate, tokens, slug),
      'PR-2811-Workflow-Schritt-geht-bei-Abschliessen-auf-Error'
    )
    const plain = taskTokens(task({ customId: null }), { slug, user: '' })
    assert.equal(renderWorktreeName('{customId|id}-{title}', plain, slug), '86c1x2a-Workflow-Schritt-geht-bei-Abschliessen-auf-Error')
  })

  test('a user, custom ID and title template with umlauts stripped', () => {
    const t = task({ name: 'Änderungen am Workflow' })
    const tokens = taskTokens(t, { slug: { ...slug, maxLength: 100 }, user: 'Jorg' })
    assert.equal(renderWorktreeName('{user}_{customId}_{title}', tokens, slug), 'Jorg_PR-2811_Anderungen-am-Workflow')
  })

  test('raw tokens are cleaned for Git', () => {
    const tokens = taskTokens(task({ name: 'Fix: a/b ~ c' }), { slug, user: '' })
    assert.equal(renderWorktreeName('{rawTitle}', tokens, slug), 'Fix-a/b-c')
    assert.equal(cleanWorktreeName('--/feature..x//y./', slug), 'feature.x/y')
  })

  test('worktreeNameProblem refuses what Git refuses', () => {
    assert.equal(worktreeNameProblem('PR-2811_fix-login'), null)
    assert.equal(worktreeNameProblem('feature/x'), null)
    assert.ok(worktreeNameProblem(''))
    assert.ok(worktreeNameProblem('has space'))
    assert.ok(worktreeNameProblem('a..b'))
    assert.ok(worktreeNameProblem('-start'))
    assert.ok(worktreeNameProblem('end.lock'))
    assert.ok(worktreeNameProblem('x'.repeat(201)))
  })

  test('baseBranchProblem: empty means the project default', () => {
    assert.equal(baseBranchProblem(''), null)
    assert.equal(baseBranchProblem('origin/main'), null)
    assert.ok(baseBranchProblem('main branch'))
    assert.ok(baseBranchProblem('a..b'))
  })
})

describe('prompt', () => {
  test('the default prompt lists the task, its description and checklists', () => {
    const t = task({
      checklists: [{ id: 'c', name: 'Done when', items: [{ id: 'i1', name: 'tests pass', resolved: true }, { id: 'i2', name: 'docs', resolved: false }] }]
    })
    const prompt = renderPrompt(DEFAULT_SETTINGS.promptTemplate, taskTokens(t, { slug, user: '' }))
    assert.ok(prompt.startsWith('Work on this ClickUp task.\n\n# Workflow-Schritt geht bei Abschliessen auf Error'))
    assert.ok(prompt.includes('- Task: PR-2811'))
    assert.ok(prompt.includes('- Link: https://app.clickup.com/t/86c1x2a'))
    assert.ok(prompt.includes('## Description\n\nSteps to reproduce.'))
    assert.ok(prompt.includes('### Done when\n\n- [x] tests pass\n- [ ] docs'))
  })

  test('empty sections are dropped', () => {
    const prompt = renderPrompt(DEFAULT_SETTINGS.promptTemplate, taskTokens(task({ description: '  ' }), { slug, user: '' }))
    assert.ok(!prompt.includes('## Description'))
    assert.ok(!prompt.includes('## Checklists'))
    assert.ok(!prompt.includes('\n\n\n'))
  })

  test('tidyMarkdown keeps a heading whose section has a subheading with content', () => {
    assert.equal(tidyMarkdown('## A\n\n### B\n\ntext'), '## A\n\n### B\n\ntext')
    assert.equal(tidyMarkdown('## A\n\n## B\n\ntext\n\n## C\n'), '## B\n\ntext')
  })

  test('checklists without items are left out', () => {
    assert.equal(checklistsMarkdown({ checklists: [{ id: 'c', name: 'Empty', items: [] }] }), '')
  })
})

describe('settings', () => {
  test('missing or malformed values take the defaults', () => {
    assert.deepEqual(parseSettings({}), DEFAULT_SETTINGS)
    const s = parseSettings({ slugMaxLength: 3, slugSeparator: '/', slugUmlauts: 'x', defaultAgent: 'vim', worktreeNameTemplate: '  ' })
    assert.deepEqual(s.slug, DEFAULT_SETTINGS.slug)
    assert.equal(s.defaultAgent, 'claude')
    assert.equal(s.worktreeNameTemplate, DEFAULT_SETTINGS.worktreeNameTemplate)
    assert.equal(s.launchVia, 'cli')
    assert.equal(parseSettings({ launchVia: 'api' }).launchVia, 'api')
  })

  test('valid values are kept', () => {
    const s = parseSettings({ slugMaxLength: 100, slugSeparator: '_', slugUmlauts: 'expand', defaultAgent: 'none', userName: ' Jorg ', statusOnStart: 'in progress' })
    assert.deepEqual(s.slug, { maxLength: 100, separator: '_', umlauts: 'expand' })
    assert.equal(s.defaultAgent, 'none')
    assert.equal(s.userName, 'Jorg')
    assert.equal(s.statusOnStart, 'in progress')
  })

  test('parseProjectMap reads "id = project" lines and skips comments and junk', () => {
    const map = parseProjectMap('# Lists\n901 = my-repo\n\n  902=  other repo  # comment\nno equals\n= nothing\n903 =')
    assert.deepEqual([...map], [['901', 'my-repo'], ['902', 'other repo']])
  })

  test('findProject matches an id, then a name in any case, local first', () => {
    const projects: OrcaProject[] = [
      { id: 'p1', name: 'Web', hostId: 'ssh:box', path: '/srv/web' },
      { id: 'p1', name: 'Web', hostId: 'local', path: '/code/web' },
      { id: 'p2', name: 'API', hostId: 'local', path: '/code/api' }
    ]
    assert.equal(findProject(projects, 'p1')?.hostId, 'local')
    assert.equal(findProject(projects, 'api')?.id, 'p2')
    assert.equal(findProject(projects, 'nope'), null)
  })
})
