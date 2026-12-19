import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  CLI_CANDIDATE_ENV,
  isExecutableFile,
  pluginCommandArgs,
  resolveOpenCodeCli,
  runPluginCommand,
  type CommandExec,
  type ResolveCliDeps,
} from "../src/cli"

function resolverDeps(overrides: Partial<ResolveCliDeps> = {}): ResolveCliDeps {
  return {
    env: {},
    platform: "darwin",
    home: "/Users/test",
    isExecutable: async () => false,
    findOnPath: async () => null,
    listDir: async () => {
      throw new Error("ENOENT")
    },
    ...overrides,
  }
}

describe("resolveOpenCodeCli", () => {
  it("prefers a valid env override", async () => {
    const result = await resolveOpenCodeCli(
      resolverDeps({
        env: { [CLI_CANDIDATE_ENV]: "/custom/opencode" },
        isExecutable: async (candidate) => candidate === "/custom/opencode",
        findOnPath: async () => "/usr/local/bin/opencode",
      }),
    )
    expect(result).toEqual({ path: "/custom/opencode", source: "env" })
  })

  it("skips missing env overrides and uses PATH next", async () => {
    const result = await resolveOpenCodeCli(
      resolverDeps({
        env: { [CLI_CANDIDATE_ENV]: "/missing/opencode" },
        findOnPath: async (name) => (name === "opencode" ? "/usr/local/bin/opencode" : null),
        isExecutable: async (candidate) => candidate === "/usr/local/bin/opencode",
      }),
    )
    expect(result).toEqual({ path: "/usr/local/bin/opencode", source: "path" })
  })

  it("finds Desktop's bundled macOS CLI under Application Support", async () => {
    const root = "/Users/test/Library/Application Support"
    const cli = `${root}/rune-opencode.stable/cli/1.2.3/opencode-cli`
    const dirs: Record<string, string[]> = {
      [root]: ["rune-opencode.stable", "Other"],
      [`${root}/rune-opencode.stable`]: ["cli"],
      [`${root}/rune-opencode.stable/cli`]: ["1.2.3"],
      [`${root}/rune-opencode.stable/cli/1.2.3`]: ["opencode-cli"],
    }
    const result = await resolveOpenCodeCli(
      resolverDeps({
        isExecutable: async (candidate) => candidate === cli,
        listDir: async (dir) => {
          if (dir in dirs) return dirs[dir]!
          throw new Error("ENOENT")
        },
      }),
    )
    expect(result).toEqual({ path: cli, source: "desktop" })
  })

  it("checks the macOS app bundle candidate", async () => {
    const cli = "/Applications/OpenCode.app/Contents/Resources/opencode-cli"
    const result = await resolveOpenCodeCli(
      resolverDeps({ isExecutable: async (candidate) => candidate === cli }),
    )
    expect(result).toEqual({ path: cli, source: "desktop" })
  })

  it("finds the bundled Linux CLI", async () => {
    const cli = "/Users/test/.local/share/rune-opencode.beta/cli/opencode-cli"
    const dirs: Record<string, string[]> = {
      "/Users/test/.local/share": ["rune-opencode.beta"],
      "/Users/test/.local/share/rune-opencode.beta": ["cli"],
      "/Users/test/.local/share/rune-opencode.beta/cli": ["opencode-cli"],
    }
    const result = await resolveOpenCodeCli(
      resolverDeps({
        platform: "linux",
        isExecutable: async (candidate) => candidate === cli,
        listDir: async (dir) => {
          if (dir in dirs) return dirs[dir]!
          throw new Error("ENOENT")
        },
      }),
    )
    expect(result).toEqual({ path: cli, source: "desktop" })
  })

  it("finds the bundled Windows CLI", async () => {
    const cli = "C:\\Users\\test\\AppData\\Local\\rune-opencode.stable\\cli\\opencode-cli.exe"
    const dirs: Record<string, string[]> = {
      "C:\\Users\\test\\AppData\\Local": ["rune-opencode.stable"],
      "C:\\Users\\test\\AppData\\Local\\rune-opencode.stable": ["cli"],
      "C:\\Users\\test\\AppData\\Local\\rune-opencode.stable\\cli": ["opencode-cli.exe"],
    }
    const result = await resolveOpenCodeCli(
      resolverDeps({
        platform: "win32",
        env: { LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local" },
        home: "C:\\Users\\test",
        isExecutable: async (candidate) => candidate === cli,
        listDir: async (dir) => {
          if (dir in dirs) return dirs[dir]!
          throw new Error("ENOENT")
        },
      }),
    )
    expect(result).toEqual({ path: cli, source: "desktop" })
  })

  it("returns null when nothing is found", async () => {
    expect(await resolveOpenCodeCli(resolverDeps())).toBeNull()
  })
})

describe("isExecutableFile", () => {
  it("accepts executable regular files and rejects directories and non-executable files", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "openplugins-exec-"))
    try {
      const file = path.join(dir, "opencode-cli")
      await writeFile(file, "#!/bin/sh\n", { mode: 0o644 })
      expect(await isExecutableFile(dir)).toBe(false)
      expect(await isExecutableFile(file)).toBe(false)
      await chmod(file, 0o755)
      expect(await isExecutableFile(file)).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe("pluginCommandArgs", () => {
  it("builds plugin subcommand args", () => {
    expect(pluginCommandArgs("add", "github:org/repo")).toEqual(["plugin", "add", "github:org/repo"])
    expect(pluginCommandArgs("remove", "pkg@1.0.0")).toEqual(["plugin", "remove", "pkg@1.0.0"])
    expect(pluginCommandArgs("update", "pkg")).toEqual(["plugin", "update", "pkg"])
  })
})

describe("runPluginCommand", () => {
  it("passes shell metacharacters as one literal argument without invoking a shell", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "openplugins-cli-"))
    try {
      const script = path.join(dir, "fake-opencode")
      await writeFile(script, '#!/bin/sh\nfor arg in "$@"; do printf \'%s\\n\' "$arg"; done\n')
      await chmod(script, 0o755)
      const pwned = path.join(dir, "pwned")
      const target = `github:org/repo; touch ${pwned} $(echo nope)`
      const result = await runPluginCommand(script, "add", target)
      expect(result.ok).toBe(true)
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trimEnd().split("\n")).toEqual(["plugin", "add", target])
      expect(result.stderr).toBe("")
      expect(existsSync(pwned)).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it("returns structured failure for a non-zero exit", async () => {
    const exec = vi.fn<CommandExec>(async () => {
      const error = Object.assign(new Error("exit 2"), {
        code: 2,
        stdout: "partial out",
        stderr: "bad things",
      })
      throw error
    })
    const result = await runPluginCommand("cli", "add", "x", { exec })
    expect(result).toEqual({
      ok: false,
      exitCode: 2,
      stdout: "partial out",
      stderr: "bad things",
      timedOut: false,
      error: "exit 2",
    })
  })

  it("marks killed/timeout failures", async () => {
    const exec = vi.fn<CommandExec>(async () => {
      const error = Object.assign(new Error("timeout"), {
        killed: true,
        code: null,
        stdout: "",
        stderr: "",
      })
      throw error
    })
    const result = await runPluginCommand("cli", "update", "x", { exec, timeoutMs: 50 })
    expect(result.ok).toBe(false)
    expect(result.timedOut).toBe(true)
    expect(exec.mock.calls[0]?.[2]).toMatchObject({ timeout: 50 })
  })

  it("returns ok on success", async () => {
    const exec = vi.fn<CommandExec>(async () => ({ stdout: "installed", stderr: "" }))
    const result = await runPluginCommand("cli", "remove", "x", { exec })
    expect(result).toEqual({ ok: true, exitCode: 0, stdout: "installed", stderr: "", timedOut: false })
  })
})
