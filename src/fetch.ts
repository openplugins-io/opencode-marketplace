import { manifestLocation } from "./sources"
import { parseMarketplaceManifest } from "./manifest"
import type {
  ManifestIssue,
  MarketplaceManifest,
  NormalizedSource,
} from "./types"

export const MAX_MANIFEST_BYTES = 1024 * 1024
const DEFAULT_TIMEOUT_MS = 10_000

export interface FetchDeps {
  fetch: typeof fetch
  readFile: (path: string) => Promise<Uint8Array>
  now: () => Date
  timeoutMs?: number
}

export interface FetchedManifest {
  manifest: MarketplaceManifest
  fetchedAt: string
  warnings: ManifestIssue[]
  resolvedFrom: string
}

export type FetchResult =
  | { ok: true; value: FetchedManifest }
  | { ok: false; error: string }

function issueText(issues: ManifestIssue[]): string {
  return issues.map((issue) => `${issue.path}: ${issue.message}`).join("; ")
}

function parseBytes(bytes: Uint8Array): { manifest?: MarketplaceManifest; warnings: ManifestIssue[]; error?: string } {
  if (bytes.byteLength > MAX_MANIFEST_BYTES) {
    return { warnings: [], error: `Manifest is larger than ${MAX_MANIFEST_BYTES} bytes.` }
  }
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    return { warnings: [], error: `Manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}` }
  }
  const parsed = parseMarketplaceManifest(raw)
  if (!parsed.manifest || parsed.errors.length > 0) {
    return { warnings: parsed.warnings, error: issueText(parsed.errors) || "Invalid marketplace manifest." }
  }
  return { manifest: parsed.manifest, warnings: parsed.warnings }
}

async function fetchBytes(
  url: string,
  deps: Pick<FetchDeps, "fetch"> & { timeoutMs?: number },
): Promise<Uint8Array> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  try {
    const response = await Promise.race([
      deps.fetch(url, { signal: controller.signal, headers: { accept: "application/json" } }),
      new Promise<never>((_resolve, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => reject(new Error("Request timed out.")),
          { once: true },
        )
      }),
    ])
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const length = Number(response.headers.get("content-length"))
    if (Number.isFinite(length) && length > MAX_MANIFEST_BYTES) {
      throw new Error(`Manifest is larger than ${MAX_MANIFEST_BYTES} bytes.`)
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > MAX_MANIFEST_BYTES) {
      throw new Error(`Manifest is larger than ${MAX_MANIFEST_BYTES} bytes.`)
    }
    return bytes
  } catch (error) {
    if (timedOut || controller.signal.aborted) throw new Error("Request timed out.")
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchManifest(source: NormalizedSource, deps: FetchDeps): Promise<FetchResult> {
  const location = manifestLocation(source)
  if (location.kind === "local") {
    let bytes: Uint8Array
    try {
      bytes = await deps.readFile(location.path)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    const parsed = parseBytes(bytes)
    if (!parsed.manifest || parsed.error) return { ok: false, error: parsed.error ?? "Invalid marketplace manifest." }
    return {
      ok: true,
      value: {
        manifest: parsed.manifest,
        fetchedAt: deps.now().toISOString(),
        warnings: parsed.warnings,
        resolvedFrom: location.path,
      },
    }
  }

  const failures: string[] = []
  for (const url of location.urls) {
    try {
      const bytes = await fetchBytes(url, deps)
      const parsed = parseBytes(bytes)
      if (!parsed.manifest || parsed.error) {
        failures.push(`${url}: ${parsed.error ?? "Invalid marketplace manifest."}`)
        continue
      }
      return {
        ok: true,
        value: {
          manifest: parsed.manifest,
          fetchedAt: deps.now().toISOString(),
          warnings: parsed.warnings,
          resolvedFrom: url,
        },
      }
    } catch (error) {
      failures.push(`${url}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return {
    ok: false,
    error: `Could not fetch marketplace manifest. Tried: ${failures.join(" | ")}`,
  }
}
