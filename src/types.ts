export type SourceKind = "github" | "url" | "local"

export interface NormalizedSource {
  id: string
  kind: SourceKind
  location: string
  input: string
}

export type ConfigurationFieldType = "secret" | "text"

export interface PluginConfigurationField {
  name: string
  label: string
  description?: string
  type: ConfigurationFieldType
  required: boolean
}

export interface PluginConfiguration {
  fields: PluginConfigurationField[]
}

export interface PluginEntry {
  name: string
  displayName?: string
  description?: string
  source?: string
  manualInstallUrl?: string
  version?: string
  author?: string
  category?: string
  tags?: string[]
  capabilities?: string[]
  configuration?: PluginConfiguration
  homepage?: string
  repository?: string
  icon?: string
  screenshots?: string[]
}

export interface MarketplaceManifest {
  schemaVersion: 1
  name: string
  displayName?: string
  description?: string
  owner: { name: string; url?: string }
  homepage?: string
  plugins: PluginEntry[]
}

export interface ManifestIssue {
  path: string
  message: string
}

export interface ParseResult {
  manifest: MarketplaceManifest | null
  errors: ManifestIssue[]
  warnings: ManifestIssue[]
}

export interface MarketplaceSource {
  id: string
  input: string
  kind: SourceKind
  location: string
  addedAt: string
}

export interface CachedManifestView {
  manifest: MarketplaceManifest
  fetchedAt: string
  warnings?: string[]
}

export interface CatalogSourceView {
  id: string
  input: string
  kind: SourceKind
  displayName: string
  description?: string
  ownerName?: string
  pluginCount: number
  fetchedAt?: string
  error?: string
}

export interface CatalogPluginView extends PluginEntry {
  id: string
  marketplace: {
    name: string
    displayName?: string
    sourceId: string
    input: string
  }
  installed: boolean
  installedSpec?: string
  manual: boolean
}

export interface CatalogView {
  plugins: CatalogPluginView[]
  sources: CatalogSourceView[]
  warnings: string[]
}
