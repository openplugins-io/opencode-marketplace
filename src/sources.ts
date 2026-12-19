import { homedir } from "node:os"
import path from "node:path"
import type { NormalizedSource } from "./types"

const GITHUB_SHORTHAND = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const GITHUB_BRANCHES = ["HEAD", "main", "master"] as const
const MANIFEST_PATH = [".opencode-marketplace", "marketplace.json"] as const

function githubUrl(repo: string, branch: string): string {
  return `https://raw.githubusercontent.com/${repo}/${branch}/${MANIFEST_PATH.join("/")}`
}

export function parseSourceInput(input: string, home = homedir()): NormalizedSource {
  const trimmed = input.trim()
  if (trimmed === "") throw new Error("Enter a marketplace source.")

  if (trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("/")) {
    const rest = trimmed === "~" ? "" : trimmed.startsWith("~/") ? trimmed.slice(2) : trimmed
    const location = trimmed.startsWith("/") ? path.resolve(trimmed) : path.resolve(home, rest)
    return { id: `local:${location}`, kind: "local", location, input: trimmed }
  }

  if (GITHUB_SHORTHAND.test(trimmed)) {
    return { id: `github:${trimmed}`, kind: "github", location: trimmed, input: trimmed }
  }

  if (trimmed.startsWith("https://")) {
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
