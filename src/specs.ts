import type { PluginEntry } from "./types"

const GIT_SPEC = /^(?:github:|git\+|git@|https?:\/\/|ssh:\/\/)/
const LOCAL_SPEC = /^(?:\/|~|\.|file:)/

function stripGitRef(spec: string): string {
  const hash = spec.indexOf("#")
  if (hash === -1) return spec
  const pathIndex = spec.indexOf("::path:", hash)
  const subpath = pathIndex === -1 ? "" : spec.slice(pathIndex)
  return spec.slice(0, hash) + subpath
}

export function basePluginSpec(spec: string): string {
  const trimmed = spec.trim()
  if (GIT_SPEC.test(trimmed)) return stripGitRef(trimmed)
  if (LOCAL_SPEC.test(trimmed)) return trimmed
  if (trimmed.startsWith("@")) {
    const at = trimmed.indexOf("@", 1)
    return at === -1 ? trimmed : trimmed.slice(0, at)
  }
  const at = trimmed.indexOf("@")
  return at === -1 ? trimmed : trimmed.slice(0, at)
}

export function isInstalled(
  entry: PluginEntry,
  installedSpecs: readonly string[],
): { installed: boolean; installedSpec?: string } {
  if (!entry.source) return { installed: false }
  const target = basePluginSpec(entry.source)
  const found = installedSpecs.find((spec) => basePluginSpec(spec) === target)
  return found ? { installed: true, installedSpec: found } : { installed: false }
}
