import { describe, expect, it, vi } from "vitest"
import { CLI_CANDIDATE_ENV, type CommandResult, type ResolvedCli } from "../src/cli"
import { createMarketplaceService, DEFAULT_SOURCE, type MarketplaceServiceDeps, type StorageLike } from "../src/service"
import type { FetchResult } from "../src/fetch"
import type { MarketplaceManifest, MarketplaceSource, NormalizedSource, PluginEntry } from "../src/types"

function manifest(name = "openplugins", plugins?: PluginEntry[]): MarketplaceManifest {
  return {
    schemaVersion: 1,
    name,
    owner: { name: "openplugins-io" },
    plugins: plugins ?? [
      {
        name: "opencode-autocompact",
        displayName: "Autocompact",
        source: "github:openplugins-io/opencode-autocompact",
      },
      {
        name: "manual",
        displayName: "Manual",
        manualInstallUrl: "https://example.com/manual",
      },
    ],
  }
}

function fetched(value: MarketplaceManifest, fetchedAt = "2026-12-19T10:00:00.000Z"): FetchResult {
  return { ok: true, value: { manifest: value, fetchedAt, warnings: [], resolvedFrom: "test" } }
}

function okResult(overrides: Partial<CommandResult> = {}): CommandResult {
  return { ok: true, exitCode: 0, stdout: "done", stderr: "", timedOut: false, ...overrides }
}

function makeStorage() {
  const data = new Map<string, unknown>()
  const storage: StorageLike = {
    get: async (key) => data.get(key),
    set: async (key, value) => {
      data.set(key, value)
    },
    remove: async (key) => {
      data.delete(key)
    },
  }
  return { storage, data }
}

function setup(overrides: Partial<MarketplaceServiceDeps> = {}) {
  const { storage, data } = makeStorage()
  const fetchManifest = vi.fn(async (source: NormalizedSource): Promise<FetchResult> => {
    if (source.location === "openplugins-io/marketplace") return fetched(manifest())
    if (source.location === "org/other") {
      return fetched(
        manifest("other", [
          { name: "other-plugin", displayName: "Other Plugin", source: "github:org/other-plugin" },
        ]),
      )
    }
    if (source.location === "org/collide") return fetched(manifest("openplugins", []))
    if (source.location === "org/broken") return { ok: false, error: "network down" }
    return { ok: false, error: "unexpected source" }
  })
  const resolveCli = vi.fn(async (): Promise<ResolvedCli | null> => ({ path: "/cli/opencode", source: "desktop" }))
  const runCommand = vi.fn(async (): Promise<CommandResult> => okResult())
  const deps: MarketplaceServiceDeps = {
    storage,
    fetchManifest,
    resolveCli,
    runCommand,
    now: () => new Date("2026-12-19T10:00:00.000Z"),
    home: "/Users/test",
    ...overrides,
  }
  const service = createMarketplaceService(deps)
  return { service, storage, data, fetchManifest, resolveCli, runCommand }
}

describe("marketplace service", () => {
  it("seeds the default source once and does not re-seed after removal", async () => {
    const { service, storage, fetchManifest } = setup()
    const first = await service.list([])
    expect(fetchManifest).toHaveBeenCalledTimes(1)
    expect(fetchManifest.mock.calls[0]?.[0]).toMatchObject({
      id: `github:${DEFAULT_SOURCE}`,
      kind: "github",
      location: DEFAULT_SOURCE,
    })
    expect(first.plugins.map((plugin) => plugin.id)).toEqual([
      "opencode-autocompact@openplugins",
      "manual@openplugins",
    ])
    const sources = (await storage.get("sources")) as MarketplaceSource[]
    expect(sources).toHaveLength(1)
    expect(sources[0]?.addedAt).toBe("2026-12-19T10:00:00.000Z")

    await service.list([])
    expect(fetchManifest).toHaveBeenCalledTimes(1)

    await service.remove(sources[0]!.id, [])
    const afterRemove = await service.list([])
    expect(afterRemove.sources).toEqual([])
    expect(await storage.get("sources")).toEqual([])
    expect(fetchManifest).toHaveBeenCalledTimes(1)
  })

  it("still saves the seeded source with an error when fetching it fails", async () => {
    const { service, fetchManifest } = setup()
    fetchManifest.mockResolvedValueOnce({ ok: false, error: "offline" })
    const catalog = await service.list([])
    expect(catalog.sources).toEqual([
      {
        id: `github:${DEFAULT_SOURCE}`,
        input: DEFAULT_SOURCE,
        kind: "github",
        displayName: DEFAULT_SOURCE,
        pluginCount: 0,
        error: "offline",
      },
    ])
    expect(catalog.plugins).toEqual([])
  })

  it("surfaces manifest warnings from skipped entries in the catalog", async () => {
    const { service, fetchManifest } = setup()
    fetchManifest.mockResolvedValueOnce({
      ok: true,
      value: {
        manifest: manifest(),
        fetchedAt: "2026-12-19T10:00:00.000Z",
        warnings: [{ path: "plugins[1].name", message: "Duplicate plugin name skipped." }],
        resolvedFrom: "test",
      },
    })
    const catalog = await service.list([])
    expect(catalog.warnings).toContain(
      `${DEFAULT_SOURCE}: plugins[1].name: Duplicate plugin name skipped.`,
    )
  })

  it("rejects invalid, duplicate, failed, and name-colliding sources on add", async () => {
    const { service, storage, fetchManifest } = setup()
    await service.list([])

    await expect(service.add("not a source", [])).rejects.toThrow()
    await expect(service.add(DEFAULT_SOURCE, [])).rejects.toThrow(/already added/i)

    const before = fetchManifest.mock.calls.length
    await expect(service.add("org/broken", [])).rejects.toThrow(/network down/)
    expect(fetchManifest.mock.calls.length).toBe(before + 1)

    await expect(service.add("org/collide", [])).rejects.toThrow(/already used/)
    expect((await storage.get("sources")) as MarketplaceSource[]).toHaveLength(1)

    const catalog = await service.add("org/other", [])
    expect(catalog.sources).toHaveLength(2)
    expect(catalog.plugins.map((plugin) => plugin.id)).toEqual([
      "opencode-autocompact@openplugins",
      "manual@openplugins",
      "other-plugin@other",
    ])
    expect((await storage.get("sources")) as MarketplaceSource[]).toHaveLength(2)
  })

  it("keeps the previous cached manifest when refresh fails", async () => {
    const { service, fetchManifest } = setup()
    await service.list([])
    fetchManifest.mockResolvedValueOnce({ ok: false, error: "temporary outage" })
    const catalog = await service.refresh(DEFAULT_SOURCE_ID, [])
    expect(catalog.plugins.map((plugin) => plugin.name)).toContain("opencode-autocompact")
    expect(catalog.sources[0]?.error).toBe("temporary outage")
  })

  it("records a refresh name collision without replacing the source's cache", async () => {
    const { service, fetchManifest } = setup()
    await service.list([])
    await service.add("org/other", [])
    fetchManifest.mockResolvedValueOnce(fetched(manifest("openplugins", [])))
    const catalog = await service.refresh("github:org/other", [])
    const other = catalog.sources.find((source) => source.id === "github:org/other")
    expect(other?.error).toMatch(/already used/)
    expect(catalog.plugins.map((plugin) => plugin.id)).toContain("other-plugin@other")
  })

  it("removes sources and caches without calling the CLI", async () => {
    const { service, storage, runCommand } = setup()
    await service.list([])
    await service.add("org/other", [])
    expect(await storage.get("cache/github:org/other")).toBeTruthy()

    const catalog = await service.remove("github:org/other", [])
    expect(catalog.sources.map((source) => source.id)).toEqual([DEFAULT_SOURCE_ID])
    expect(await storage.get("cache/github:org/other")).toBeUndefined()
    expect(runCommand).not.toHaveBeenCalled()
  })

  it("installs a plugin using its manifest source", async () => {
    const { service, runCommand } = setup()
    await service.list([])
    const result = await service.install("openplugins", "opencode-autocompact")
    expect(result.ok).toBe(true)
    expect(runCommand).toHaveBeenCalledWith(
      "/cli/opencode",
      "add",
      "github:openplugins-io/opencode-autocompact",
    )
  })

  it("rejects unknown, manual, and missing-CLI installs without running commands", async () => {
    const { service, runCommand, resolveCli } = setup()
    await service.list([])

    await expect(service.install("nope", "opencode-autocompact")).rejects.toThrow(/not found/i)
    await expect(service.install("openplugins", "nope")).rejects.toThrow(/not found/i)
    await expect(service.install("openplugins", "manual")).rejects.toThrow(/manual/i)
    expect(runCommand).not.toHaveBeenCalled()

    resolveCli.mockResolvedValueOnce(null)
    await expect(service.install("openplugins", "opencode-autocompact")).rejects.toThrow(
      new RegExp(CLI_CANDIDATE_ENV),
    )
    expect(runCommand).not.toHaveBeenCalled()
  })

  it("names the tried CLI sources and command when no CLI is found", async () => {
    const { service, resolveCli, runCommand, fetchManifest } = setup()
    await service.list([])
    resolveCli.mockResolvedValue(null)
    const failures: string[] = []
    for (const operation of [
      () => service.install("openplugins", "opencode-autocompact"),
      () =>
        service.uninstall(
          "openplugins",
          "opencode-autocompact",
          "github:openplugins-io/opencode-autocompact#main",
        ),
      () =>
        service.update(
          "openplugins",
          "opencode-autocompact",
          "github:openplugins-io/opencode-autocompact#main",
        ),
    ]) {
      try {
        await operation()
        failures.push("")
      } catch (cause) {
        failures.push(cause instanceof Error ? cause.message : String(cause))
      }
    }
    expect(failures.every((message) => message !== "")).toBe(true)
    expect(failures[0]).toContain("opencode plugin add")
    expect(failures[1]).toContain("opencode plugin remove")
    expect(failures[2]).toContain("opencode plugin update")
    for (const message of failures) {
      expect(message).toContain(CLI_CANDIDATE_ENV)
      expect(message).toContain("PATH")
      expect(message).toMatch(/desktop/i)
    }
    expect(runCommand).not.toHaveBeenCalled()
    expect(fetchManifest).toHaveBeenCalledTimes(1)
  })

  it("returns failed CLI command results without throwing", async () => {
    const { service, runCommand } = setup()
    await service.list([])
    const failed = okResult({ ok: false, exitCode: 1, stderr: "boom", error: "exit 1" })
    runCommand.mockResolvedValueOnce(failed)
    expect(await service.install("openplugins", "opencode-autocompact")).toEqual(failed)
  })

  it("uninstalls and updates using the exact installed spec", async () => {
    const { service, runCommand } = setup()
    await service.list([])
    await service.uninstall(
      "openplugins",
      "opencode-autocompact",
      "github:openplugins-io/opencode-autocompact#main",
    )
    expect(runCommand).toHaveBeenLastCalledWith(
      "/cli/opencode",
      "remove",
      "github:openplugins-io/opencode-autocompact#main",
    )
    await service.update(
      "openplugins",
      "opencode-autocompact",
      "github:openplugins-io/opencode-autocompact#main",
    )
    expect(runCommand).toHaveBeenLastCalledWith(
      "/cli/opencode",
      "update",
      "github:openplugins-io/opencode-autocompact#main",
    )
    await expect(
      service.update("openplugins", "opencode-autocompact", ""),
    ).rejects.toThrow(/installed plugin spec/i)
    await expect(service.uninstall("openplugins", "manual", "whatever")).rejects.toThrow(/manual/i)
    await expect(service.update("openplugins", "manual", "whatever")).rejects.toThrow(/manual/i)
  })

  it("serializes concurrent CLI operations", async () => {
    const { service, runCommand } = setup()
    await service.list([])
    const resolvers: Array<(result: CommandResult) => void> = []
    runCommand.mockImplementation(
      () => new Promise<CommandResult>((resolve) => resolvers.push(resolve)),
    )
    const first = service.install("openplugins", "opencode-autocompact")
    const second = service.install("openplugins", "opencode-autocompact")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(runCommand).toHaveBeenCalledTimes(1)
    resolvers[0]?.(okResult())
    await first
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(runCommand).toHaveBeenCalledTimes(2)
    resolvers[1]?.(okResult())
    await second
  })
})

const DEFAULT_SOURCE_ID = `github:${DEFAULT_SOURCE}`
