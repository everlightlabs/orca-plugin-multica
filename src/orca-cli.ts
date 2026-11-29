// Thin wrapper around Orca's own CLI (`orca agent installed`, `orca worktree create`,
// `orca agent launch`). Using the CLI for worktree/agent launches ensures Orca honors
// the user's canonical default agent and Chat | CLI surface preference (the plugin Host API
// `workspace.create` and `agent.launch` methods currently always open CLI terminals).
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import type { CliRunResult, CliRunner } from './multica-client.ts'
import type { LaunchSurface, OrcaInstalledAgent } from './protocol.ts'

const KNOWN_ORCA_PATHS = ['/Applications/Orca.app/Contents/Resources/bin/orca']

export function resolveOrcaBinary(): string {
  const fromEnv = process.env.ORCA_CLI_COMMAND?.trim()
  if (fromEnv) return fromEnv
  for (const candidate of KNOWN_ORCA_PATHS) {
    if (existsSync(candidate)) return candidate
  }
  return 'orca'
}

function buildOrcaSpawnEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env }
  // Detach from any unrelated parent agent chat session so created worktrees stay top-level.
  delete env.ORCA_AGENT_SESSION_ID
  delete env.ORCA_AGENT_SESSION_SPAWN_TOKEN
  return env
}

export const defaultOrcaCliRunner: CliRunner = (binary, args, options) =>
  new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      env: buildOrcaSpawnEnv(),
      stdio: 'pipe'
    })

    let stdout = ''
    let stderr = ''
    let settled = false
    const timeoutMs = options?.timeoutMs ?? 60_000

    const finish = (fn: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options?.signal?.removeEventListener('abort', onAbort)
      fn()
    }

    const onAbort = (): void => {
      child.kill('SIGTERM')
      finish(() => reject(new Error('Orca CLI request was cancelled.')))
    }

    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      finish(() => reject(new Error(`Orca CLI timed out after ${Math.round(timeoutMs / 1000)}s.`)))
    }, timeoutMs)

    if (options?.signal) {
      if (options.signal.aborted) {
        onAbort()
        return
      }
      options.signal.addEventListener('abort', onAbort, { once: true })
    }

    child.stdout?.on('data', (chunk) => {
      stdout += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk)
    })
    child.stderr?.on('data', (chunk) => {
      stderr += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk)
    })
    child.on('error', (error) => {
      finish(() => reject(error))
    })
    child.on('close', (code) => {
      finish(() => resolve({ code: code ?? 1, stdout, stderr }))
    })
    child.stdin?.end()
  })

type OrcaEnvelope<T> = {
  ok?: boolean
  result?: T
  error?: { code?: string; message?: string }
}

type RawInstalledAgentsResult = {
  agents?: { id?: string; name?: string; default?: boolean }[]
}

type RawLaunchResult = {
  outcome?: { kind?: string; handle?: string }
  receipt?: { detail?: string }
}

type RawWorktreeCreateResult = {
  id?: string
  workspaceId?: string
  worktree?: { id?: string }
  agentTerminalHandle?: string
  launch?: RawLaunchResult
}

type RawAgentLaunchResult = {
  terminalHandle?: string
  handle?: string
  launch?: RawLaunchResult
  outcome?: { kind?: string; handle?: string }
}

function parseEnvelope<T>(raw: string, label: string): T {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error(`Orca CLI returned empty output for \`${label}\`.`)
  }
  let parsed: OrcaEnvelope<T>
  try {
    parsed = JSON.parse(trimmed) as OrcaEnvelope<T>
  } catch {
    throw new Error(`Could not parse JSON from \`${label}\`: ${trimmed.slice(0, 160)}`)
  }
  if (parsed.ok === false) {
    throw new Error(parsed.error?.message || `Orca CLI \`${label}\` failed.`)
  }
  if (parsed.result !== undefined) return parsed.result
  return parsed as unknown as T
}

function mapSurface(kind: string | undefined): LaunchSurface {
  if (kind === 'structured' || kind === 'chat') return 'chat'
  if (kind === 'terminal') return 'terminal'
  return 'unknown'
}

export class OrcaCliUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OrcaCliUnavailableError'
  }
}

export class OrcaCliClient {
  private readonly binary: string
  private readonly runner: CliRunner

  constructor(options?: { binary?: string; runner?: CliRunner }) {
    this.binary = options?.binary ?? resolveOrcaBinary()
    this.runner = options?.runner ?? defaultOrcaCliRunner
  }

  private async exec(args: readonly string[], signal?: AbortSignal): Promise<string> {
    let result: CliRunResult
    try {
      result = await this.runner(this.binary, args, { signal })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('ENOENT')) {
        throw new OrcaCliUnavailableError(`Orca CLI not found at "${this.binary}".`)
      }
      throw new Error(`Failed to run orca CLI: ${message}`)
    }
    if (result.code !== 0) {
      // Orca CLI returns structured JSON errors on stdout even on non-zero exit.
      const candidate = result.stdout.trim()
      if (candidate.startsWith('{')) {
        parseEnvelope(candidate, `orca ${args.slice(0, 2).join(' ')}`)
      }
      const detail = (result.stderr || result.stdout).trim() || `exit code ${result.code}`
      throw new Error(`orca ${args.slice(0, 2).join(' ')} failed: ${detail}`)
    }
    return result.stdout
  }

  async listInstalledAgents(
    signal?: AbortSignal
  ): Promise<{ agents: OrcaInstalledAgent[]; defaultAgent: OrcaInstalledAgent | null }> {
    const out = await this.exec(['agent', 'installed', '--json'], signal)
    const parsed = parseEnvelope<RawInstalledAgentsResult>(out, 'orca agent installed')
    const agents: OrcaInstalledAgent[] = (parsed.agents ?? [])
      .filter((a): a is { id: string; name?: string; default?: boolean } => typeof a.id === 'string' && a.id.length > 0)
      .map((a) => ({
        id: a.id,
        name: a.name?.trim() || a.id,
        isDefault: Boolean(a.default)
      }))
    const defaultAgent = agents.find((a) => a.isDefault) ?? agents[0] ?? null
    return { agents, defaultAgent }
  }

  async createWorktreeWithAgent(
    params: {
      projectId: string
      hostId?: string
      name: string
      baseBranch?: string
      agent: string
      prompt: string
      comment?: string
    },
    signal?: AbortSignal
  ): Promise<{ workspaceId: string; handle?: string; surface: LaunchSurface }> {
    const args: string[] = ['worktree', 'create', '--name', params.name, '--no-parent', '--activate']
    if (params.hostId && params.hostId !== 'local') {
      args.push('--project-host-setup', params.projectId)
    } else {
      args.push('--repo', `id:${params.projectId}`)
    }
    if (params.baseBranch?.trim()) {
      args.push('--base-branch', params.baseBranch.trim())
    }
    if (params.comment?.trim()) {
      args.push('--comment', params.comment.trim())
    }
    // Omit --surface so Orca honors the user's canonical Chat | CLI setting for this agent.
    args.push('--agent', params.agent, '--prompt', params.prompt, '--json')

    const out = await this.exec(args, signal)
    const parsed = parseEnvelope<RawWorktreeCreateResult>(out, 'orca worktree create')
    const workspaceId = parsed.worktree?.id ?? parsed.workspaceId ?? parsed.id ?? ''
    const handle = parsed.launch?.outcome?.handle ?? parsed.agentTerminalHandle
    const surface = mapSurface(parsed.launch?.outcome?.kind)
    return { workspaceId, ...(handle ? { handle } : {}), surface }
  }

  async launchAgentInWorkspace(
    params: {
      workspaceId: string
      agent: string
      prompt: string
    },
    signal?: AbortSignal
  ): Promise<{ workspaceId: string; handle?: string; surface: LaunchSurface }> {
    // Omit --surface so Orca honors the user's canonical Chat | CLI setting for this agent.
    const args = [
      'agent',
      'launch',
      '--agent',
      params.agent,
      '--worktree',
      `id:${params.workspaceId}`,
      '--prompt',
      params.prompt,
      '--focus',
      '--json'
    ]
    const out = await this.exec(args, signal)
    const parsed = parseEnvelope<RawAgentLaunchResult>(out, 'orca agent launch')
    const outcome = parsed.launch?.outcome ?? parsed.outcome
    const handle = outcome?.handle ?? parsed.handle ?? parsed.terminalHandle
    const surface = mapSurface(outcome?.kind)
    return { workspaceId: params.workspaceId, ...(handle ? { handle } : {}), surface }
  }
}
