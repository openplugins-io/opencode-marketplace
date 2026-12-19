import { buildCatalog } from "./catalog"
import { CLI_CANDIDATE_ENV, type CommandResult, type PluginAction, type ResolvedCli } from "./cli"
import type { FetchResult } from "./fetch"
import { parseSourceInput } from "./sources"
import type {
  CachedManifestView,
  CatalogView,
  ManifestIssue,
  MarketplaceManifest,
  MarketplaceSource,
  NormalizedSource,
} from "./types"

export const DEFAULT_SOURCE = "openplugins-io/marketplace"

export interface StorageLike {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
  remove(key: string): Promise<void>
}

export interface MarketplaceServiceDeps {
  storage: StorageLike
  fetchManifest: (source: NormalizedSource) => Promise<FetchResult>
  resolveCli: () => Promise<ResolvedCli | null>
  runCommand: (cliPath: string, action: PluginAction, target: string) => Promise<CommandResult>
  now: () => Date
  home?: string
}

export interface MarketplaceService {
  list(installed: readonly string[]): Promise<CatalogView>
  add(input: string, installed: readonly string[]): Promise<CatalogView>
  remove(sourceId: string, installed: readonly string[]): Promise<CatalogView>
  refresh(sourceId: string | undefined, installed: readonly string[]): Promise<CatalogView>
  install(marketplaceName: string, pluginName: string): Promise<CommandResult>
  uninstall(marketplaceName: string, pluginName: string, installedSpec: string): Promise<CommandResult>
  update(marketplaceName: string, pluginName: string, installedSpec: string): Promise<CommandResult>
}

interface StoredCache {
  manifest?: MarketplaceManifest
  fetchedAt?: string
  warnings?: string[]
  error?: string
}

const SOURCES_KEY = "sources"
const SEEDED_KEY = "seeded"
const cacheKey = (sourceId: string) => `cache/${sourceId}`

function warningStrings(issues: ManifestIssue[] | undefined): string[] {
  if (!Array.isArray(issues)) return []
  return issues.map((issue) => `${issue.path}: ${issue.message}`)
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function createMarketplaceService(deps: MarketplaceServiceDeps): MarketplaceService {
  let queue: Promise<unknown> = Promise.resolve()
  const enqueue = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn)
    queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  const nowIso = () => deps.now().toISOString()

  async function loadSources(): Promise<MarketplaceSource[]> {
    const raw = await deps.storage.get(SOURCES_KEY)
    if (!Array.isArray(raw)) return []
    return raw.filter(
      (item): item is MarketplaceSource =>
        isRecord(item) &&
        typeof item.id === "string" &&
        typeof item.input === "string" &&
        typeof item.location === "string" &&
        (item.kind === "github" || item.kind === "url" || item.kind === "local") &&
        typeof item.addedAt === "string",
    )
  }

  async function saveSources(sources: MarketplaceSource[]): Promise<void> {
    await deps.storage.set(SOURCES_KEY, sources)
  }

  async function loadCache(sourceId: string): Promise<StoredCache | undefined> {
    const raw = await deps.storage.get(cacheKey(sourceId))
    return isRecord(raw) ? (raw as StoredCache) : undefined
  }

  async function saveCache(sourceId: string, value: StoredCache): Promise<void> {
    await deps.storage.set(cacheKey(sourceId), value)
  }

  async function build(installed: readonly string[]): Promise<CatalogView> {
    const sources = await loadSources()
    const caches: Record<string, CachedManifestView | undefined> = {}
    const errors: Record<string, string | undefined> = {}
    for (const source of sources) {
      const cached = await loadCache(source.id)
      if (cached?.manifest && cached.fetchedAt) {
        const view: CachedManifestView = {
          manifest: cached.manifest,
          fetchedAt: cached.fetchedAt,
        }
        if (Array.isArray(cached.warnings)) {
          const warnings = cached.warnings.filter((item): item is string => typeof item === "string")
          if (warnings.length > 0) view.warnings = warnings
        }
        caches[source.id] = view
      }
      if (cached?.error) errors[source.id] = cached.error
    }
    return buildCatalog(sources, caches, errors, installed)
  }

  async function seedIfNeeded(): Promise<void> {
    if ((await deps.storage.get(SEEDED_KEY)) === true) return
    const existing = await loadSources()
    const normalized = parseSourceInput(DEFAULT_SOURCE, deps.home)
    if (!existing.some((source) => source.id === normalized.id)) {
      const source: MarketplaceSource = { ...normalized, addedAt: nowIso() }
      let result: FetchResult
      try {
        result = await deps.fetchManifest(normalized)
      } catch (cause) {
        result = { ok: false, error: errorMessage(cause) }
      }
      if (result.ok) {
        await saveCache(source.id, {
          manifest: result.value.manifest,
          fetchedAt: result.value.fetchedAt,
          warnings: warningStrings(result.value.warnings),
        })
      } else {
        await saveCache(source.id, { error: result.error })
      }
      await saveSources([...existing, source])
    }
    await deps.storage.set(SEEDED_KEY, true)
  }

  async function resolveTarget(
    marketplaceName: string,
    pluginName: string,
  ): Promise<{ source: MarketplaceSource; plugin: NonNullable<MarketplaceManifest["plugins"][number]> }> {
    const sources = await loadSources()
    for (const source of sources) {
      const cached = await loadCache(source.id)
      if (cached?.manifest?.name !== marketplaceName) continue
      const plugin = cached.manifest.plugins.find((entry) => entry.name === pluginName)
      if (!plugin) {
        throw new Error(`Plugin "${pluginName}" not found in marketplace "${marketplaceName}".`)
      }
      return { source, plugin }
    }
    throw new Error(`Marketplace "${marketplaceName}" not found.`)
  }

  async function requireCli(action: PluginAction): Promise<ResolvedCli> {
    const cli = await deps.resolveCli()
    if (!cli) {
      throw new Error(
        `Cannot run "opencode plugin ${action}": OpenCode CLI not found. Tried ${CLI_CANDIDATE_ENV} (path override), "opencode" on PATH, and the CLI bundled with OpenCode Desktop. Set ${CLI_CANDIDATE_ENV} or install/repair OpenCode Desktop/CLI.`,
      )
    }
    return cli
  }

  async function nameCollision(
    sources: MarketplaceSource[],
    ownSourceId: string,
    name: string,
  ): Promise<string | undefined> {
    for (const other of sources) {
      if (other.id === ownSourceId) continue
      const cached = await loadCache(other.id)
      if (cached?.manifest?.name === name) {
        return `Marketplace name "${name}" is already used by another source.`
      }
    }
    return undefined
  }

  return {
    list(installed) {
      return enqueue(async () => {
        await seedIfNeeded()
        return build(installed)
      })
    },

    add(input, installed) {
      return enqueue(async () => {
        await seedIfNeeded()
        const normalized = parseSourceInput(input, deps.home)
        const sources = await loadSources()
        if (sources.some((source) => source.id === normalized.id)) {
          throw new Error("This marketplace is already added.")
        }
        const result = await deps.fetchManifest(normalized)
        if (!result.ok) throw new Error(result.error)
        const collision = await nameCollision(sources, normalized.id, result.value.manifest.name)
        if (collision) throw new Error(collision)
        const source: MarketplaceSource = { ...normalized, addedAt: nowIso() }
        await saveCache(source.id, {
          manifest: result.value.manifest,
          fetchedAt: result.value.fetchedAt,
          warnings: warningStrings(result.value.warnings),
        })
        await saveSources([...sources, source])
        return build(installed)
      })
    },

    remove(sourceId, installed) {
      return enqueue(async () => {
        await seedIfNeeded()
        const sources = await loadSources()
        await saveSources(sources.filter((source) => source.id !== sourceId))
        await deps.storage.remove(cacheKey(sourceId))
        return build(installed)
      })
    },

    refresh(sourceId, installed) {
      return enqueue(async () => {
        await seedIfNeeded()
        const sources = await loadSources()
        const targets =
          sourceId === undefined ? sources : sources.filter((source) => source.id === sourceId)
        if (sourceId !== undefined && targets.length === 0) {
          throw new Error(`Marketplace source "${sourceId}" not found.`)
        }
        for (const source of targets) {
          const previous = await loadCache(source.id)
          let result: FetchResult
          try {
            result = await deps.fetchManifest(source)
          } catch (cause) {
            result = { ok: false, error: errorMessage(cause) }
          }
          if (result.ok) {
            const collision = await nameCollision(sources, source.id, result.value.manifest.name)
            if (collision) {
              await saveCache(source.id, { ...(previous ?? {}), error: collision })
            } else {
              await saveCache(source.id, {
                manifest: result.value.manifest,
                fetchedAt: result.value.fetchedAt,
                warnings: warningStrings(result.value.warnings),
              })
            }
          } else {
            await saveCache(source.id, { ...(previous ?? {}), error: result.error })
          }
        }
        return build(installed)
      })
    },

    install(marketplaceName, pluginName) {
      return enqueue(async () => {
        const { plugin } = await resolveTarget(marketplaceName, pluginName)
        if (!plugin.source) throw new Error("This plugin requires manual installation.")
        const cli = await requireCli("add")
        return deps.runCommand(cli.path, "add", plugin.source)
      })
    },

    uninstall(marketplaceName, pluginName, installedSpec) {
      return enqueue(async () => {
        const { plugin } = await resolveTarget(marketplaceName, pluginName)
        if (!plugin.source) throw new Error("This plugin requires manual installation.")
        if (installedSpec.trim() === "") throw new Error("Installed plugin spec is required.")
        const cli = await requireCli("remove")
        return deps.runCommand(cli.path, "remove", installedSpec)
      })
    },

    update(marketplaceName, pluginName, installedSpec) {
      return enqueue(async () => {
        const { plugin } = await resolveTarget(marketplaceName, pluginName)
        if (!plugin.source) throw new Error("This plugin requires manual installation.")
        if (installedSpec.trim() === "") throw new Error("Installed plugin spec is required.")
        const cli = await requireCli("update")
        return deps.runCommand(cli.path, "update", installedSpec)
      })
    },
  }
}
