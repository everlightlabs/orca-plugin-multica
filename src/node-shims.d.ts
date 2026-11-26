// Minimal Node built-in declarations so `tsc -p .` passes with zero external node_modules.
declare module 'node:child_process' {
  export interface SpawnOptions {
    env?: Record<string, string | undefined>
    stdio?: 'pipe' | 'ignore' | ('pipe' | 'ignore')[]
  }
  export interface ChildProcess {
    stdout: { on(event: 'data', listener: (chunk: Uint8Array | string) => void): void } | null
    stderr: { on(event: 'data', listener: (chunk: Uint8Array | string) => void): void } | null
    stdin: { write(data: string): void; end(): void } | null
    on(event: 'error', listener: (error: Error) => void): void
    on(event: 'close', listener: (code: number | null, signal: string | null) => void): void
    kill(signal?: string): boolean
  }
  export function spawn(command: string, args: readonly string[], options?: SpawnOptions): ChildProcess
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean
}

declare module 'node:os' {
  export function homedir(): string
}

declare module 'node:path' {
  export function join(...paths: string[]): string
}

declare const process: {
  readonly env: Record<string, string | undefined>
  readonly platform: string
}
