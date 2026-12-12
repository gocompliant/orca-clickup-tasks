// The few Node APIs the worker uses, typed by hand: the plugin has no npm dependencies, so no @types/node.
declare module 'node:child_process' {
  interface Readable {
    on(event: 'data', listener: (chunk: { toString(): string }) => void): this
  }
  interface ChildProcess {
    stdin: { end(text: string): void }
    stdout: Readable | null
    stderr: Readable | null
    kill(): boolean
    on(event: 'error', listener: (error: Error) => void): this
    on(event: 'close', listener: (code: number | null) => void): this
  }
  export function spawn(
    command: string,
    args: readonly string[],
    options: { stdio: readonly string[]; cwd?: string }
  ): ChildProcess
}

declare module 'node:fs' {
  export const constants: { X_OK: number }
  export function accessSync(path: string, mode?: number): void
}

declare module 'node:os' {
  export function userInfo(): { username: string }
}

declare const process: { platform: string; execPath: string; env: Record<string, string | undefined> }
