import { open } from "node:fs/promises"
import { manifestLocation } from "./sources"
import { parseMarketplaceManifest } from "./manifest"
import type {
  ManifestIssue,
  MarketplaceManifest,
  NormalizedSource,
} from "./types"

export const MAX_MANIFEST_BYTES = 1024 * 1024
const DEFAULT_TIMEOUT_MS = 10_000
const READ_CHUNK_BYTES = 64 * 1024

export interface FetchDeps {
  fetch: typeof fetch
  readFile: (path: string, maxBytes: number) => Promise<Uint8Array>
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

function tooLargeMessage(maxBytes: number): string {
  return `Manifest is larger than ${maxBytes} bytes.`
}

export async function readFileLimited(
  filePath: string,
  maxBytes = MAX_MANIFEST_BYTES,
): Promise<Uint8Array> {
  const handle = await open(filePath, "r")
  try {
    const chunks: Uint8Array[] = []
    let total = 0
    while (total <= maxBytes) {
      const remaining = maxBytes + 1 - total
      const buffer = new Uint8Array(Math.min(READ_CHUNK_BYTES, remaining))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
      if (bytesRead === 0) break
      total += bytesRead
      if (total > maxBytes) throw new Error(tooLargeMessage(maxBytes))
      chunks.push(buffer.subarray(0, bytesRead))
    }
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    return bytes
  } finally {
    await handle.close()
  }
}

function parseBytes(bytes: Uint8Array): { manifest?: MarketplaceManifest; warnings: ManifestIssue[]; error?: string } {
  if (bytes.byteLength > MAX_MANIFEST_BYTES) {
    return { warnings: [], error: tooLargeMessage(MAX_MANIFEST_BYTES) }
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

class HttpStatusError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}

async function readResponseBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new Error(tooLargeMessage(maxBytes))
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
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
    if (!response.ok) throw new HttpStatusError(response.status)
    const length = Number(response.headers.get("content-length"))
    if (Number.isFinite(length) && length > MAX_MANIFEST_BYTES) {
      throw new Error(tooLargeMessage(MAX_MANIFEST_BYTES))
    }
    return await readResponseBytes(response, MAX_MANIFEST_BYTES)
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
      bytes = await deps.readFile(location.path, MAX_MANIFEST_BYTES)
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
    let bytes: Uint8Array
    try {
      bytes = await fetchBytes(url, deps)
    } catch (error) {
      failures.push(`${url}: ${error instanceof Error ? error.message : String(error)}`)
      if (error instanceof HttpStatusError && error.status === 404) continue
      break
    }
    const parsed = parseBytes(bytes)
    if (!parsed.manifest || parsed.error) {
      failures.push(`${url}: ${parsed.error ?? "Invalid marketplace manifest."}`)
      break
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
  }
  return {
    ok: false,
    error: `Could not fetch marketplace manifest. Tried: ${failures.join(" | ")}`,
  }
}
