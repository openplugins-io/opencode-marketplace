import type {
  ManifestIssue,
  MarketplaceManifest,
  ParseResult,
  PluginConfiguration,
  PluginConfigurationField,
  PluginEntry,
} from "./types"

export const MAX_PLUGINS = 500
export const NAME_RE = /^[a-z0-9][a-z0-9._-]*$/
const CAPABILITY_RE = /^[a-z][a-z0-9-]*$/
export const MAX_CONFIG_FIELDS = 20
export const CONFIG_FIELD_NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/
const CONFIG_KEYS = new Set(["fields"])
const CONFIG_FIELD_KEYS = new Set(["name", "label", "description", "type", "required"])

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || !/^https:\/\/[^\s]+$/.test(value)) return false
  try {
    return new URL(value).protocol === "https:"
  } catch {
    return false
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== ""
}

function parseConfiguration(
  raw: unknown,
  path: string,
): { configuration?: PluginConfiguration; warning?: ManifestIssue } {
  const fail = (at: string, message: string) => ({ warning: { path: at, message } })
  if (!isRecord(raw)) return fail(path, "configuration must be an object.")
  if (Object.keys(raw).some((key) => !CONFIG_KEYS.has(key))) {
    return fail(path, "configuration may only set fields.")
  }
  if (!Array.isArray(raw.fields)) return fail(`${path}.fields`, "fields must be an array.")
  if (raw.fields.length === 0 || raw.fields.length > MAX_CONFIG_FIELDS) {
    return fail(`${path}.fields`, `fields must contain 1-${MAX_CONFIG_FIELDS} entries.`)
  }
  const fields: PluginConfigurationField[] = []
  const seen = new Set<string>()
  for (let index = 0; index < raw.fields.length; index += 1) {
    const rawField = raw.fields[index]
    const fieldPath = `${path}.fields[${index}]`
    if (!isRecord(rawField)) return fail(fieldPath, "Configuration field must be an object.")
    const unknownKey = Object.keys(rawField).find((key) => !CONFIG_FIELD_KEYS.has(key))
    if (unknownKey !== undefined) {
      return fail(fieldPath, `Configuration field has an unknown property "${unknownKey}".`)
    }
    if (
      typeof rawField.name !== "string" ||
      rawField.name.length > 64 ||
      !CONFIG_FIELD_NAME_RE.test(rawField.name)
    ) {
      return fail(`${fieldPath}.name`, "Configuration field name is invalid.")
    }
    if (seen.has(rawField.name)) {
      return fail(`${fieldPath}.name`, `Duplicate configuration field name "${rawField.name}".`)
    }
    if (
      typeof rawField.label !== "string" ||
      rawField.label.trim() === "" ||
      rawField.label.length > 80
    ) {
      return fail(`${fieldPath}.label`, "Configuration field label is invalid.")
    }
    if (
      rawField.description !== undefined &&
      (typeof rawField.description !== "string" || rawField.description.length > 280)
    ) {
      return fail(`${fieldPath}.description`, "Configuration field description is invalid.")
    }
    if (rawField.type !== "secret" && rawField.type !== "text") {
      return fail(`${fieldPath}.type`, "Configuration field type must be secret or text.")
    }
    const type: PluginConfigurationField["type"] = rawField.type
    if (rawField.required !== undefined && typeof rawField.required !== "boolean") {
      return fail(`${fieldPath}.required`, "Configuration field required must be a boolean.")
    }
    seen.add(rawField.name)
    const field: PluginConfigurationField = {
      name: rawField.name,
      label: rawField.label,
      type,
      required: rawField.required === true,
      ...(rawField.description !== undefined ? { description: rawField.description } : {}),
    }
    fields.push(field)
  }
  return { configuration: { fields } }
}

function parsePluginEntry(raw: unknown, path: string): { entry?: PluginEntry; warning?: ManifestIssue } {
  const fail = (message: string) => ({ warning: { path, message } })
  if (!isRecord(raw)) return fail("Plugin entry must be an object.")
  if (typeof raw.name !== "string" || !NAME_RE.test(raw.name)) {
    return fail("Plugin name must match ^[a-z0-9][a-z0-9._-]*$.")
  }

  const hasSource = raw.source !== undefined
  const hasManual = raw.manualInstallUrl !== undefined
  if (hasSource === hasManual) {
    return fail("Plugin entry must set exactly one of source or manualInstallUrl.")
  }

  const entry: PluginEntry = { name: raw.name }

  if (hasSource) {
    if (!isNonEmptyString(raw.source)) return fail("Plugin source must be a non-empty string.")
    entry.source = raw.source
  } else {
    if (!isHttpsUrl(raw.manualInstallUrl)) return fail("manualInstallUrl must be an https:// URL.")
    entry.manualInstallUrl = raw.manualInstallUrl
  }

  if (raw.displayName !== undefined) {
    if (!isNonEmptyString(raw.displayName)) return fail("displayName must be a non-empty string.")
    entry.displayName = raw.displayName
  }
  if (raw.description !== undefined) {
    if (typeof raw.description !== "string") return fail("description must be a string.")
    entry.description = raw.description
  }
  for (const field of ["version", "author", "category"] as const) {
    if (raw[field] !== undefined) {
      if (typeof raw[field] !== "string") return fail(`${field} must be a string.`)
      entry[field] = raw[field] as string
    }
  }
  if (raw.tags !== undefined) {
    if (!Array.isArray(raw.tags) || !raw.tags.every((tag) => typeof tag === "string")) {
      return fail("tags must be an array of strings.")
    }
    entry.tags = raw.tags as string[]
  }
  if (raw.capabilities !== undefined) {
    if (
      !Array.isArray(raw.capabilities) ||
      !raw.capabilities.every(
        (capability) => typeof capability === "string" && CAPABILITY_RE.test(capability),
      ) ||
      new Set(raw.capabilities).size !== raw.capabilities.length
    ) {
      return fail("capabilities must be an array of unique capability ids.")
    }
    entry.capabilities = raw.capabilities as string[]
  }
  for (const field of ["homepage", "repository", "icon"] as const) {
    if (raw[field] !== undefined) {
      if (!isHttpsUrl(raw[field])) return fail(`${field} must be an https:// URL.`)
      entry[field] = raw[field] as string
    }
  }
  if (raw.screenshots !== undefined) {
    if (!Array.isArray(raw.screenshots) || !raw.screenshots.every(isHttpsUrl)) {
      return fail("screenshots must be an array of https:// URLs.")
    }
    entry.screenshots = raw.screenshots as string[]
  }
  if (raw.configuration !== undefined) {
    const parsed = parseConfiguration(raw.configuration, `${path}.configuration`)
    if (parsed.warning) return { warning: parsed.warning }
    if (parsed.configuration) entry.configuration = parsed.configuration
  }

  return { entry }
}

export function parseMarketplaceManifest(raw: unknown): ParseResult {
  const errors: ManifestIssue[] = []
  const warnings: ManifestIssue[] = []
  const empty = (): ParseResult => ({ manifest: null, errors, warnings })

  if (!isRecord(raw)) {
    errors.push({ path: "$", message: "Manifest must be a JSON object." })
    return empty()
  }

  if (raw.schemaVersion !== 1) errors.push({ path: "schemaVersion", message: "schemaVersion must be 1." })
  if (typeof raw.name !== "string" || !NAME_RE.test(raw.name)) {
    errors.push({ path: "name", message: "name must match ^[a-z0-9][a-z0-9._-]*$." })
  }
  if (raw.displayName !== undefined && !isNonEmptyString(raw.displayName)) {
    errors.push({ path: "displayName", message: "displayName must be a non-empty string." })
  }
  if (raw.description !== undefined && typeof raw.description !== "string") {
    errors.push({ path: "description", message: "description must be a string." })
  }
  if (!isRecord(raw.owner)) {
    errors.push({ path: "owner", message: "owner must be an object with a name." })
  } else {
    if (!isNonEmptyString(raw.owner.name)) {
      errors.push({ path: "owner.name", message: "owner.name must be a non-empty string." })
    }
    if (raw.owner.url !== undefined && !isHttpsUrl(raw.owner.url)) {
      errors.push({ path: "owner.url", message: "owner.url must be an https:// URL." })
    }
  }
  if (raw.homepage !== undefined && !isHttpsUrl(raw.homepage)) {
    errors.push({ path: "homepage", message: "homepage must be an https:// URL." })
  }
  if (!Array.isArray(raw.plugins)) {
    errors.push({ path: "plugins", message: "plugins must be an array." })
  } else if (raw.plugins.length > MAX_PLUGINS) {
    errors.push({ path: "plugins", message: `A manifest can list at most ${MAX_PLUGINS} plugins.` })
  }

  if (errors.length > 0) return empty()

  const plugins: PluginEntry[] = []
  const seen = new Set<string>()
  const rawPlugins = raw.plugins as unknown[]
  rawPlugins.forEach((rawEntry, index) => {
    const path = `plugins[${index}]`
    const parsed = parsePluginEntry(rawEntry, path)
    if (parsed.warning) {
      warnings.push(parsed.warning)
      return
    }
    if (!parsed.entry) return
    if (seen.has(parsed.entry.name)) {
      warnings.push({ path: `${path}.name`, message: `Duplicate plugin name "${parsed.entry.name}" skipped.` })
      return
    }
    seen.add(parsed.entry.name)
    plugins.push(parsed.entry)
  })

  const owner: { name: string; url?: string } = { name: (raw.owner as UnknownRecord).name as string }
  if (typeof (raw.owner as UnknownRecord).url === "string") {
    owner.url = (raw.owner as UnknownRecord).url as string
  }

  const manifest: MarketplaceManifest = {
    schemaVersion: 1,
    name: raw.name as string,
    owner,
    plugins,
  }
  if (typeof raw.displayName === "string") manifest.displayName = raw.displayName
  if (typeof raw.description === "string") manifest.description = raw.description
  if (typeof raw.homepage === "string") manifest.homepage = raw.homepage

  return { manifest, errors, warnings }
}
