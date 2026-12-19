"use strict"

function errorMessage(error) {
  if (error instanceof Error && error.message.trim() !== "") return error.message
  if (typeof error === "string" && error.trim() !== "") return error.trim()
  if (error && typeof error === "object") {
    if (typeof error.message === "string" && error.message.trim() !== "") return error.message.trim()
    if (typeof error.error === "string" && error.error.trim() !== "") return error.error.trim()
  }
  return "Something went wrong."
}

function pluginSubtitle(plugin) {
  if (!plugin || typeof plugin !== "object") return ""
  if (typeof plugin.displayName === "string" && plugin.displayName.trim() !== "") {
    return plugin.displayName.trim()
  }
  return typeof plugin.name === "string" ? plugin.name : ""
}

function filterPlugins(plugins, query, marketplaceName) {
  if (!Array.isArray(plugins)) return []
  const needle = typeof query === "string" ? query.trim().toLowerCase() : ""
  const market = typeof marketplaceName === "string" ? marketplaceName.trim() : ""
  return plugins.filter((plugin) => {
    if (!plugin || typeof plugin !== "object") return false
    const pluginMarket = plugin.marketplace && typeof plugin.marketplace === "object" ? plugin.marketplace : {}
    if (market && market !== "all" && pluginMarket.name !== market) return false
    if (!needle) return true
    const fields = [
      plugin.name,
      plugin.displayName,
      plugin.description,
      plugin.category,
      pluginMarket.name,
      pluginMarket.displayName,
      ...(Array.isArray(plugin.tags) ? plugin.tags : []),
    ]
    return fields.some((field) => typeof field === "string" && field.toLowerCase().includes(needle))
  })
}

function sourceStatus(source) {
  if (!source || typeof source !== "object") return "Needs refresh"
  if (typeof source.error === "string" && source.error.trim() !== "") return source.error
  if (typeof source.pluginCount === "number" && typeof source.fetchedAt === "string") {
    return `${source.pluginCount} plugin${source.pluginCount === 1 ? "" : "s"}`
  }
  return "Needs refresh"
}

const BASE_GIT_SPEC = /^(?:github:|git\+|git@|https?:\/\/|ssh:\/\/)/
const BASE_LOCAL_SPEC = /^(?:\/|~|\.|file:)/
const REFRESH_MAX_AGE_MS = 5 * 60 * 1000

function baseSpec(spec) {
  const trimmed = String(spec).trim()
  if (BASE_GIT_SPEC.test(trimmed)) {
    const hash = trimmed.indexOf("#")
    if (hash === -1) return trimmed
    const pathIndex = trimmed.indexOf("::path:", hash)
    const subpath = pathIndex === -1 ? "" : trimmed.slice(pathIndex)
    return trimmed.slice(0, hash) + subpath
  }
  if (BASE_LOCAL_SPEC.test(trimmed)) return trimmed
  if (trimmed.startsWith("@")) {
    const at = trimmed.indexOf("@", 1)
    return at === -1 ? trimmed : trimmed.slice(0, at)
  }
  const at = trimmed.indexOf("@")
  return at === -1 ? trimmed : trimmed.slice(0, at)
}

function needsRefresh(catalog, nowMs = Date.now(), maxAgeMs = REFRESH_MAX_AGE_MS) {
  if (!catalog || typeof catalog !== "object" || !Array.isArray(catalog.sources)) return true
  if (catalog.sources.length === 0) return false
  const now = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now()
  return catalog.sources.some((source) => {
    if (!source || typeof source !== "object" || typeof source.fetchedAt !== "string") return true
    const fetched = Date.parse(source.fetchedAt)
    if (!Number.isFinite(fetched)) return true
    return now - fetched >= maxAgeMs
  })
}

function matchingInstalledSpec(plugin, installedSpecs) {
  if (!plugin || typeof plugin !== "object") return undefined
  if (typeof plugin.installedSpec === "string" && plugin.installedSpec.trim() !== "") {
    return plugin.installedSpec.trim()
  }
  if (typeof plugin.source !== "string" || plugin.source.trim() === "") return undefined
  if (!Array.isArray(installedSpecs)) return undefined
  const target = baseSpec(plugin.source)
  return installedSpecs.find(
    (spec) => typeof spec === "string" && baseSpec(spec) === target,
  )
}

function safeHttpUrl(value) {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!/^https?:\/\//i.test(trimmed)) return null
  if (/[\u0000-\u0020\u007f]/.test(trimmed)) return null
  const rest = trimmed.replace(/^https?:\/\//i, "")
  const host = rest.split(/[/?#]/, 1)[0]
  if (!host) return null
  return trimmed
}

module.exports = {
  errorMessage,
  pluginSubtitle,
  filterPlugins,
  sourceStatus,
  safeHttpUrl,
  needsRefresh,
  matchingInstalledSpec,
}
