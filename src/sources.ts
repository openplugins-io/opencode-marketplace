import { homedir } from "node:os"
import path from "node:path"
import type { NormalizedSource } from "./types"

const GITHUB_SEGMENT = /^(?:[A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9])$/
const GITHUB_BRANCHES = ["HEAD", "main", "master"] as const
const MANIFEST_PATH = [".opencode-marketplace", "marketplace.json"] as const
const URL_SCHEME = /^https?:\/\//i
const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/

function githubUrl(repo: string, branch: string): string {
  return `https://raw.githubusercontent.com/${repo}/${branch}/${MANIFEST_PATH.join("/")}`
}

function isGithubShorthand(value: string): boolean {
  const parts = value.split("/")
  return parts.length === 2 && parts.every((part) => GITHUB_SEGMENT.test(part))
}

function isWindowsAbsolute(value: string): boolean {
  return WINDOWS_DRIVE_PATH.test(value) || value.startsWith("\\\\")
}

function isLocalSource(value: string): boolean {
  return (
    value === "~" ||
    /^~[\\/]/.test(value) ||
    value.startsWith("/") ||
    isWindowsAbsolute(value)
  )
}

export function parseSourceInput(input: string, home = homedir()): NormalizedSource {
  const trimmed = input.trim()
  if (trimmed === "") throw new Error("Enter a marketplace source.")

  if (isLocalSource(trimmed)) {
    let location: string
    if (trimmed === "~") location = path.resolve(home)
    else if (/^~[\\/]/.test(trimmed)) location = path.resolve(home, trimmed.slice(2))
    else if (isWindowsAbsolute(trimmed)) location = path.win32.resolve(trimmed)
    else location = path.resolve(trimmed)
    return { id: `local:${location}`, kind: "local", location, input: trimmed }
  }

  if (isGithubShorthand(trimmed)) {
    return { id: `github:${trimmed}`, kind: "github", location: trimmed, input: trimmed }
  }

  if (URL_SCHEME.test(trimmed)) {
    let url: URL
    try {
      url = new URL(trimmed)
    } catch {
      throw new Error("Enter a valid https:// URL for the marketplace manifest.")
    }
    if (url.protocol !== "https:" || url.hostname === "") {
      throw new Error("Marketplace URLs must use https://.")
    }
    return { id: `url:${url.href}`, kind: "url", location: url.href, input: trimmed }
  }

  throw new Error("Use owner/repo, an https:// URL, or a local directory path.")
}

export function manifestLocation(
  source: NormalizedSource,
): { kind: "local"; path: string } | { kind: "http"; urls: string[] } {
  if (source.kind === "local") {
    return { kind: "local", path: path.join(source.location, ...MANIFEST_PATH) }
  }
  if (source.kind === "url") {
    return { kind: "http", urls: [source.location] }
  }
  return {
    kind: "http",
    urls: GITHUB_BRANCHES.map((branch) => githubUrl(source.location, branch)),
  }
}
