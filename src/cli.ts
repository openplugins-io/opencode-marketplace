import { execFile } from "node:child_process"
import { constants as fsConstants } from "node:fs"
import { access, stat } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

export const CLI_CANDIDATE_ENV = "OPENPLUGINS_OPENCODE_BIN"
const DEFAULT_TIMEOUT_MS = 120_000
const MAX_BUFFER = 10 * 1024 * 1024

export type PluginAction = "add" | "remove" | "update"

export interface CommandResult {
  ok: boolean
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  error?: string
}

export interface ResolveCliDeps {
  env: NodeJS.ProcessEnv
  platform: NodeJS.Platform
  home: string
  isExecutable: (path: string) => Promise<boolean>
  findOnPath: (name: string) => Promise<string | null>
  listDir: (path: string) => Promise<string[]>
}

export interface ResolvedCli {
  path: string
  source: "env" | "path" | "desktop"
}

export type CommandExec = (
  file: string,
  args: readonly string[],
  options: { timeout: number; maxBuffer: number; encoding: "utf8" },
) => Promise<{ stdout: string; stderr: string }>

const execFileAsync = promisify(execFile) as unknown as CommandExec

export async function isExecutableFile(file: string): Promise<boolean> {
  try {
    const info = await stat(file)
    if (!info.isFile()) return false
    await access(file, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

function joinFor(platform: NodeJS.Platform, ...parts: string[]): string {
  return platform === "win32" ? path.win32.join(...parts) : path.posix.join(...parts)
}

async function scanForCli(
  platform: NodeJS.Platform,
  startDir: string,
  fileName: string,
  deps: ResolveCliDeps,
  depth = 4,
): Promise<string | null> {
  if (depth < 0) return null
  let entries: string[]
  try {
    entries = await deps.listDir(startDir)
  } catch {
    return null
  }
  for (const entry of [...entries].sort()) {
    const full = joinFor(platform, startDir, entry)
    if (entry === fileName) {
      if (await deps.isExecutable(full)) return full
      continue
    }
    const nested = await scanForCli(platform, full, fileName, deps, depth - 1)
    if (nested) return nested
  }
  return null
}

async function scanDesktopRoot(
  platform: NodeJS.Platform,
  parentDir: string,
  fileName: string,
  deps: ResolveCliDeps,
): Promise<string | null> {
  let entries: string[]
  try {
    entries = await deps.listDir(parentDir)
  } catch {
    return null
  }
  const channels = entries.filter((entry) => entry.startsWith("rune-opencode.")).sort()
  for (const channel of channels) {
    const found = await scanForCli(
      platform,
      joinFor(platform, parentDir, channel, "cli"),
      fileName,
      deps,
    )
    if (found) return found
  }
  return null
}

async function findDesktopCli(deps: ResolveCliDeps): Promise<string | null> {
  const { platform, home, env } = deps
  if (platform === "darwin") {
    const found = await scanDesktopRoot(
      platform,
      joinFor(platform, home, "Library", "Application Support"),
      "opencode-cli",
      deps,
    )
    if (found) return found
    for (const candidate of [
      "/Applications/OpenCode.app/Contents/Resources/opencode-cli",
      joinFor(platform, home, "Applications", "OpenCode.app", "Contents", "Resources", "opencode-cli"),
    ]) {
      if (await deps.isExecutable(candidate)) return candidate
    }
    return null
  }

  if (platform === "win32") {
    const local = env.LOCALAPPDATA?.trim() || joinFor(platform, home, "AppData", "Local")
    const roaming = env.APPDATA?.trim() || joinFor(platform, home, "AppData", "Roaming")
    for (const root of [local, roaming]) {
      const found = await scanDesktopRoot(platform, root, "opencode-cli.exe", deps)
      if (found) return found
    }
    return null
  }

  const dataHome = env.XDG_DATA_HOME?.trim() || joinFor(platform, home, ".local", "share")
  const configHome = env.XDG_CONFIG_HOME?.trim() || joinFor(platform, home, ".config")
  for (const root of [dataHome, configHome]) {
    const found = await scanDesktopRoot(platform, root, "opencode-cli", deps)
    if (found) return found
  }
  return null
}

export async function resolveOpenCodeCli(deps: ResolveCliDeps): Promise<ResolvedCli | null> {
  const override = deps.env[CLI_CANDIDATE_ENV]?.trim()
  if (override && (await deps.isExecutable(override))) {
    return { path: override, source: "env" }
  }

  const onPath = await deps.findOnPath("opencode")
  if (onPath && (await deps.isExecutable(onPath))) {
    return { path: onPath, source: "path" }
  }

  const desktop = await findDesktopCli(deps)
  if (desktop) return { path: desktop, source: "desktop" }

  return null
}

export function pluginCommandArgs(action: PluginAction, target: string): string[] {
  return ["plugin", action, target]
}

export async function runPluginCommand(
  cliPath: string,
  action: PluginAction,
  target: string,
  opts: { timeoutMs?: number; exec?: CommandExec } = {},
): Promise<CommandResult> {
  const exec = opts.exec ?? execFileAsync
  const timeout = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  try {
    const output = await exec(cliPath, pluginCommandArgs(action, target), {
      timeout,
      maxBuffer: MAX_BUFFER,
      encoding: "utf8",
    })
    return {
      ok: true,
      exitCode: 0,
      stdout: output.stdout ?? "",
      stderr: output.stderr ?? "",
      timedOut: false,
    }
  } catch (cause) {
    const error = cause as {
      message?: string
      code?: unknown
      killed?: boolean
      stdout?: string
      stderr?: string
    }
    return {
      ok: false,
      exitCode: typeof error.code === "number" ? error.code : null,
      stdout: typeof error.stdout === "string" ? error.stdout : "",
      stderr: typeof error.stderr === "string" ? error.stderr : "",
      timedOut: error.killed === true,
      error: typeof error.message === "string" ? error.message : String(cause),
    }
  }
}
