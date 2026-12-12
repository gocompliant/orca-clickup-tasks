// Creates a worktree through Orca's own CLI, `orca worktree create`. Temporary: the plugin API's
// workspace.create always starts the agent in a terminal, while the CLI follows the person's Chat or
// terminal choice for that agent. Drop this module when the API gains that option.
import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import type { OrcaCli } from './ports'

type CreateInput = Parameters<OrcaCli['createWorktree']>[0]

/** Arguments for `orca worktree create`. `--no-parent`: the worker's folder is not the person's context. */
export function cliArgs(input: CreateInput): string[] {
  return [
    'worktree', 'create',
    '--repo', `id:${input.projectId}`,
    '--name', input.name,
    ...(input.baseBranch ? ['--base-branch', input.baseBranch] : []),
    '--agent', input.agent,
    ...(input.prompt ? ['--prompt', input.prompt] : []),
    '--no-parent',
    '--activate',
    '--json'
  ]
}

/** Where the CLI may be, best first: the setting, the session's CLI, the app the worker runs from, the usual install. */
export function cliCandidates(setting: string, env: Record<string, string | undefined>, execPath: string, platform: string): string[] {
  const list: string[] = []
  if (setting) list.push(setting)
  const session = env.ORCA_CLI_COMMAND
  if (session && session.startsWith('/')) list.push(session)
  const app = execPath.indexOf('.app/')
  if (app > 0) list.push(`${execPath.slice(0, app + 4)}/Contents/Resources/bin/orca`)
  if (platform === 'darwin') list.push('/Applications/Orca.app/Contents/Resources/bin/orca')
  list.push('orca')
  return [...new Set(list)]
}

function runnable(path: string): boolean {
  if (!path.includes('/') && !path.includes('\\')) return true // a bare name: let PATH decide
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** The CLI's own error message from its `--json` answer, else the end of what it printed. */
export function cliError(stdout: string, stderr: string, code: number | null): string {
  try {
    const answer = JSON.parse(stdout) as { error?: { message?: unknown } }
    if (typeof answer.error?.message === 'string') return answer.error.message
  } catch {
    // Not JSON: fall through to the raw text.
  }
  const text = (stderr.trim() || stdout.trim()).slice(-500)
  return text || `orca exited with code ${code ?? 'unknown'}`
}

/** Creating a worktree can run the project's setup script; past this the CLI is stopped. */
const TIMEOUT_MS = 110_000

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS)
    child.stdout?.on('data', (chunk) => { stdout += chunk.toString() })
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString() })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new Error(`Could not run the Orca CLI (${command}): ${error.message}`))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(cliError(stdout, stderr, code)))
    })
  })
}

export function orcaCli(env = process.env, execPath = process.execPath, platform = process.platform): OrcaCli {
  return {
    async createWorktree(input) {
      const command = cliCandidates(input.cliPath, env, execPath, platform).find(runnable) ?? 'orca'
      await run(command, cliArgs(input))
    }
  }
}
