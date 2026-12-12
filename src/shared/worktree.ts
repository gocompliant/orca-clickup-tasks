// "Start in worktree": settings, template rendering, slugs and worktree names. Pure: panel and worker.
// Every team-specific part (name format, prompt, slug rules, agent, project per List) is a setting,
// so the defaults work for any team.
import type { OrcaProject, TaskDetail } from './model'

/** Agents the form and the `defaultAgent` setting offer; 'none' creates the worktree only. */
export const AGENTS: readonly { id: string; label: string }[] = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 'copilot', label: 'GitHub Copilot' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'droid', label: 'Droid' },
  { id: 'qwen-code', label: 'Qwen Code' },
  { id: 'kimi', label: 'Kimi' },
  { id: 'grok', label: 'Grok' },
  { id: 'none', label: 'No agent (worktree only)' }
]

export function isAgent(value: string): boolean {
  return AGENTS.some((a) => a.id === value)
}

export type UmlautMode = 'strip' | 'expand'

export interface SlugOptions {
  maxLength: number
  /** One of '-', '_', '.'. */
  separator: string
  /** 'strip': ä → a. 'expand': ä → ae. */
  umlauts: UmlautMode
}

/** The plugin's settings for this feature, read from Orca's Settings with these defaults. */
export interface WorktreeSettings {
  worktreeNameTemplate: string
  promptTemplate: string
  slug: SlugOptions
  defaultAgent: string
  /** Raw `id = project` lines; see parseProjectMap. */
  projectByList: string
  /** ClickUp status to set when a worktree starts; '' keeps the status. */
  statusOnStart: string
  /** Value of `{user}`; '' means the OS user name. */
  userName: string
  /**
   * 'cli' (default): Orca's CLI, which follows the person's Chat or terminal choice. 'api': the
   * plugin API (agent in a terminal). Temporary until the API can start a chat; then 'api' only.
   */
  launchVia: 'api' | 'cli'
  /** Path to the `orca` CLI for launchVia 'cli'; '' finds it. */
  orcaCliPath: string
}

export const DEFAULT_NAME_TEMPLATE = '{customId|id}-{title}'

export const DEFAULT_PROMPT_TEMPLATE = [
  'Work on this ClickUp task.',
  '',
  '# {rawTitle}',
  '',
  '- Task: {customId|id}',
  '- Link: {url}',
  '- List: {list}',
  '- Status: {status}',
  '',
  '## Description',
  '',
  '{description}',
  '',
  '## Checklists',
  '',
  '{checklists}'
].join('\n')

export const SEPARATORS: readonly string[] = ['-', '_', '.']

export const DEFAULT_SETTINGS: WorktreeSettings = {
  worktreeNameTemplate: DEFAULT_NAME_TEMPLATE,
  promptTemplate: DEFAULT_PROMPT_TEMPLATE,
  slug: { maxLength: 60, separator: '-', umlauts: 'strip' },
  defaultAgent: 'claude',
  projectByList: '',
  statusOnStart: '',
  userName: '',
  launchVia: 'cli',
  orcaCliPath: ''
}

const text = (value: unknown, fallback: string): string => (typeof value === 'string' && value.trim() !== '' ? value : fallback)

/** Settings as Orca stores them (flat keys), narrowed; anything missing or malformed takes its default. */
export function parseSettings(raw: Record<string, unknown>): WorktreeSettings {
  const d = DEFAULT_SETTINGS
  const max = raw.slugMaxLength
  const separator = raw.slugSeparator
  const agent = raw.defaultAgent
  return {
    worktreeNameTemplate: text(raw.worktreeNameTemplate, d.worktreeNameTemplate).trim(),
    promptTemplate: text(raw.promptTemplate, d.promptTemplate),
    slug: {
      maxLength: typeof max === 'number' && Number.isInteger(max) && max >= 10 && max <= 200 ? max : d.slug.maxLength,
      separator: typeof separator === 'string' && SEPARATORS.includes(separator) ? separator : d.slug.separator,
      umlauts: raw.slugUmlauts === 'expand' ? 'expand' : 'strip'
    },
    defaultAgent: typeof agent === 'string' && isAgent(agent) ? agent : d.defaultAgent,
    projectByList: typeof raw.projectByList === 'string' ? raw.projectByList : '',
    statusOnStart: typeof raw.statusOnStart === 'string' ? raw.statusOnStart.trim() : '',
    userName: typeof raw.userName === 'string' ? raw.userName.trim() : '',
    launchVia: raw.launchVia === 'api' ? 'api' : 'cli',
    orcaCliPath: typeof raw.orcaCliPath === 'string' ? raw.orcaCliPath.trim() : ''
  }
}

// ── Slugs ──────────────────────────────────────────────────────────────────

const EXPAND: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue' }

/** Latin letters with accents to plain ASCII; ß is always ss (there is no one-letter form). */
export function transliterate(value: string, umlauts: UmlautMode): string {
  let out = value.replace(/ß/g, 'ss').replace(/ẞ/g, 'SS')
  if (umlauts === 'expand') out = out.replace(/[äöüÄÖÜ]/g, (c) => EXPAND[c] ?? c)
  // NFD splits "é" into "e" + a combining accent; dropping the accents leaves the base letter.
  return out.normalize('NFD').replace(/[̀-ͯ]/g, '')
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Words of `value` joined by the separator: ASCII letters and digits only, case kept, cut at a word end. */
export function slugify(value: string, options: SlugOptions): string {
  const sep = options.separator
  const words = transliterate(value, options.umlauts)
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w !== '')
  let slug = ''
  for (const word of words) {
    const next = slug === '' ? word : `${slug}${sep}${word}`
    if (next.length <= options.maxLength) {
      slug = next
      continue
    }
    // The first word alone is too long: cut it rather than return nothing.
    if (slug === '') slug = word.slice(0, options.maxLength)
    break
  }
  return slug.replace(new RegExp(`^(${escapeRe(sep)})+|(${escapeRe(sep)})+$`, 'g'), '')
}

// ── Templates ──────────────────────────────────────────────────────────────

/** Values the `{token}` placeholders take. Missing or empty values make a `{a|b}` chain fall through. */
export type TemplateTokens = Record<string, string>

/**
 * Replaces `{name}` and fallback chains `{a|b|c}` (first non-empty value wins). An unknown name stays
 * as written, so a typo shows in the preview instead of vanishing.
 */
export function renderTemplate(template: string, tokens: TemplateTokens): string {
  return template.replace(/\{([A-Za-z]+(?:\|[A-Za-z]+)*)\}/g, (whole, chain: string) => {
    const names = chain.split('|')
    if (!names.every((n) => Object.prototype.hasOwnProperty.call(tokens, n))) return whole
    for (const n of names) {
      const v = tokens[n]
      if (v) return v
    }
    return ''
  })
}

/** Markdown task lists, one heading per checklist. */
export function checklistsMarkdown(task: Pick<TaskDetail, 'checklists'>): string {
  return task.checklists
    .filter((c) => c.items.length > 0)
    .map((c) => [`### ${c.name}`, '', ...c.items.map((i) => `- [${i.resolved ? 'x' : ' '}] ${i.name}`)].join('\n'))
    .join('\n\n')
}

export interface TokenContext {
  slug: SlugOptions
  /** The `{user}` value. */
  user: string
}

/** Every token a template can use, for one task. Name tokens are slugged; prompt tokens are raw. */
export function taskTokens(task: TaskDetail, ctx: TokenContext): TemplateTokens {
  return {
    id: task.id,
    customId: task.customId ?? '',
    title: slugify(task.name, ctx.slug),
    rawTitle: task.name,
    url: task.url,
    list: task.list.name,
    status: task.status.name,
    user: ctx.user,
    description: task.description.trim(),
    checklists: checklistsMarkdown(task)
  }
}

/** Drops Markdown headings whose section ended up empty, and runs of blank lines. */
export function tidyMarkdown(markdown: string): string {
  const lines = markdown.split('\n')
  const level = (line: string) => /^(#{1,6})\s/.exec(line)?.[1]?.length ?? 0
  const keep: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const own = level(lines[i]!)
    if (own > 0) {
      let j = i + 1
      while (j < lines.length && lines[j]!.trim() === '') j++
      const next = j < lines.length ? level(lines[j]!) : -1
      // Empty when the next non-blank line ends the section (a heading at the same level or above) or the text.
      if (next === -1 || (next > 0 && next <= own)) continue
    }
    keep.push(lines[i]!)
  }
  return keep.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** The prompt for a task. Prompt tokens are inserted as they are (no slugging). */
export function renderPrompt(template: string, tokens: TemplateTokens): string {
  return tidyMarkdown(renderTemplate(template, tokens))
}

// ── Worktree names ─────────────────────────────────────────────────────────

export const MAX_NAME_LENGTH = 200

/**
 * A rendered name made safe for Git: accents transliterated, every run of characters outside
 * letters, digits, `.`, `_`, `-` and `/` turned into the separator, and no separator, dot or slash at
 * either end.
 */
export function cleanWorktreeName(value: string, options: SlugOptions): string {
  const sep = options.separator
  return transliterate(value, options.umlauts)
    .replace(/[^A-Za-z0-9._/-]+/g, sep)
    .replace(/\/{2,}/g, '/')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-_./]+|[-_./]+$/g, '')
    .slice(0, MAX_NAME_LENGTH)
    .replace(/[-_./]+$/, '')
}

/** The worktree name for a task: the template rendered, then cleaned for Git. */
export function renderWorktreeName(template: string, tokens: TemplateTokens, options: SlugOptions): string {
  return cleanWorktreeName(renderTemplate(template, tokens), options)
}

/** Why a name typed in the form cannot be used, or null when it can. */
export function worktreeNameProblem(name: string): string | null {
  if (name.trim() === '') return 'Enter a name.'
  if (name.length > MAX_NAME_LENGTH) return `Use at most ${MAX_NAME_LENGTH} characters.`
  if (!/^[A-Za-z0-9._/-]+$/.test(name)) return 'Use only letters, digits, and . _ - /'
  if (/^[-./]|[./]$|\.\.|\/\/|\.lock$/.test(name)) return 'Git does not allow this name. Check the start, end, and any ".." or "//".'
  return null
}

/** Why a base branch typed in the form cannot be used, or null when it can ('' means the project default). */
export function baseBranchProblem(branch: string): string | null {
  if (branch === '') return null
  if (branch.length > 255 || /[\s~^:?*[\\]|\.\.|@\{/.test(branch)) return 'That is not a valid branch name.'
  return null
}

// ── Projects ───────────────────────────────────────────────────────────────

/** A project's identity: the same project id can be set up on several hosts. */
export function projectKey(project: Pick<OrcaProject, 'id' | 'hostId'>): string {
  return `${project.hostId ?? 'local'}|${project.id}`
}

/**
 * The project a `projectByList` value names: an id first, then a name (any case). With one id or
 * name on several hosts, the local one wins.
 */
export function findProject(projects: readonly OrcaProject[], ref: string): OrcaProject | null {
  const local = (list: OrcaProject[]) => list.find((p) => (p.hostId ?? 'local') === 'local') ?? list[0] ?? null
  const lower = ref.toLowerCase()
  return local(projects.filter((p) => p.id === ref)) ?? local(projects.filter((p) => p.name.toLowerCase() === lower))
}

/** `ClickUp List or Space id = Orca project name or id`, one per line; `#` starts a comment. */
export function parseProjectMap(value: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const raw of value.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim()
    const at = line.indexOf('=')
    if (at <= 0) continue
    const key = line.slice(0, at).trim()
    const project = line.slice(at + 1).trim()
    if (key && project) map.set(key, project)
  }
  return map
}
