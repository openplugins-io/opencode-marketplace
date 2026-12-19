import { isInstalled } from "./specs"
import type {
  CachedManifestView,
  CatalogPluginView,
  CatalogSourceView,
  CatalogView,
  MarketplaceSource,
} from "./types"

function labelOf(value: { displayName?: string; name: string }): string {
  return (value.displayName ?? value.name).toLowerCase()
}

export function buildCatalog(
  sources: readonly MarketplaceSource[],
  cache: Record<string, CachedManifestView | undefined>,
  errors: Record<string, string | undefined>,
  installedSpecs: readonly string[],
): CatalogView {
  const plugins: CatalogPluginView[] = []
  const sourceViews: CatalogSourceView[] = []
  const warnings: string[] = []

  for (const source of sources) {
    const cached = cache[source.id]
    const manifest = cached?.manifest
    const error = errors[source.id]
    if (error) warnings.push(`${source.input}: ${error}`)
    const view: CatalogSourceView = {
      id: source.id,
      input: source.input,
      kind: source.kind,
      displayName: manifest?.displayName ?? manifest?.name ?? source.input,
      pluginCount: manifest?.plugins.length ?? 0,
    }
    if (manifest?.description !== undefined) view.description = manifest.description
    if (manifest?.owner.name !== undefined) view.ownerName = manifest.owner.name
    if (cached) view.fetchedAt = cached.fetchedAt
    if (error) view.error = error
    sourceViews.push(view)

    if (cached?.warnings) {
      for (const warning of cached.warnings) {
        warnings.push(`${source.input}: ${warning}`)
      }
    }

    if (!manifest) continue
    for (const entry of manifest.plugins) {
      const installed = isInstalled(entry, installedSpecs)
      const plugin: CatalogPluginView = {
        ...entry,
        id: `${entry.name}@${manifest.name}`,
        marketplace: {
          name: manifest.name,
          ...(manifest.displayName !== undefined ? { displayName: manifest.displayName } : {}),
          sourceId: source.id,
          input: source.input,
        },
        installed: installed.installed,
        ...(installed.installedSpec !== undefined ? { installedSpec: installed.installedSpec } : {}),
        manual: entry.manualInstallUrl !== undefined,
      }
      plugins.push(plugin)
    }
  }

  plugins.sort((left, right) => {
    const label = labelOf(left).localeCompare(labelOf(right))
    if (label !== 0) return label
    const name = left.name.localeCompare(right.name)
    return name !== 0 ? name : left.id.localeCompare(right.id)
  })

  return { plugins, sources: sourceViews, warnings }
}
