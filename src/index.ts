import { constants as fsConstants } from "node:fs"
import { access, readFile as readFileRaw, readdir } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { Plugin } from "@opencode/plugin"
import {
  resolveOpenCodeCli,
  runPluginCommand,
  type PluginAction,
} from "./cli"
import { fetchManifest } from "./fetch"
import { MarketplaceRpc } from "./rpc"
import { createMarketplaceService, type StorageLike } from "./service"

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(file, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

async function findOnPath(name: string): Promise<string | null> {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)
  const extensions =
    process.platform === "win32"
      ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
      : [""]
  for (const dir of dirs) {
    for (const ext of extensions) {
      const candidate = path.join(dir, ext ? `${name}${ext.toLowerCase()}` : name)
      if (await isExecutable(candidate)) return candidate
    }
  }
  return null
}

function storageAdapter(storage: unknown): StorageLike {
  const raw = storage as {
    get: (key: string) => Promise<unknown>
    set: (key: string, value: never) => Promise<void>
    remove: (key: string) => Promise<void>
  }
  return {
    get: (key) => raw.get(key),
    set: (key, value) => raw.set(key, value as never),
    remove: (key) => raw.remove(key),
  }
}

export default Plugin.define({
  id: "openplugins-marketplace",
  async setup(ctx) {
    const home = homedir()
    const service = createMarketplaceService({
      storage: storageAdapter(ctx.storage),
      fetchManifest: (source) =>
        fetchManifest(source, {
          fetch: globalThis.fetch,
          readFile: (file) => readFileRaw(file),
          now: () => new Date(),
          timeoutMs: 10_000,
        }),
      resolveCli: () =>
        resolveOpenCodeCli({
          env: process.env,
          platform: process.platform,
          home,
          isExecutable,
          findOnPath,
          listDir: (dir) => readdir(dir),
        }),
      runCommand: (cliPath, action: PluginAction, target: string) =>
        runPluginCommand(cliPath, action, target),
      now: () => new Date(),
      home,
    })

    await ctx.rpc.register(MarketplaceRpc, {
      list: async (input, context) => {
        try {
          return await service.list((input as { installed: string[] }).installed)
        } catch (cause) {
          const message = errorMessage(cause)
          return context.error("failed", message, { message })
        }
      },
      add: async (input, context) => {
        try {
          const value = input as { source: string; installed: string[] }
          return await service.add(value.source, value.installed)
        } catch (cause) {
          const message = errorMessage(cause)
          return context.error("failed", message, { message })
        }
      },
      remove: async (input, context) => {
        try {
          const value = input as { sourceId: string; installed: string[] }
          return await service.remove(value.sourceId, value.installed)
        } catch (cause) {
          const message = errorMessage(cause)
          return context.error("failed", message, { message })
        }
      },
      refresh: async (input, context) => {
        try {
          const value = input as { sourceId?: string | null; installed: string[] }
          return await service.refresh(value.sourceId ?? undefined, value.installed)
        } catch (cause) {
          const message = errorMessage(cause)
          return context.error("failed", message, { message })
        }
      },
      install: async (input, context) => {
        try {
          const value = input as { marketplace: string; name: string }
          return await service.install(value.marketplace, value.name)
        } catch (cause) {
          const message = errorMessage(cause)
          return context.error("failed", message, { message })
        }
      },
      uninstall: async (input, context) => {
        try {
          const value = input as { marketplace: string; name: string; installedSpec: string }
          return await service.uninstall(value.marketplace, value.name, value.installedSpec)
        } catch (cause) {
          const message = errorMessage(cause)
          return context.error("failed", message, { message })
        }
      },
      update: async (input, context) => {
        try {
          const value = input as { marketplace: string; name: string; installedSpec: string }
          return await service.update(value.marketplace, value.name, value.installedSpec)
        } catch (cause) {
          const message = errorMessage(cause)
          return context.error("failed", message, { message })
        }
      },
    })
  },
})
