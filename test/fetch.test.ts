import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { fetchManifest, MAX_MANIFEST_BYTES, readFileLimited } from "../src/fetch"
import { parseSourceInput } from "../src/sources"

const manifest = {
  schemaVersion: 1,
  name: "openplugins",
  owner: { name: "openplugins-io" },
  plugins: [{ name: "opencode-autocompact", source: "github:openplugins-io/opencode-autocompact" }],
}

function deps(overrides: Partial<Parameters<typeof fetchManifest>[1]> = {}) {
  return {
    fetch: vi.fn<typeof fetch>(),
    readFile: vi.fn(async (_path: string, _maxBytes: number) => new TextEncoder().encode(JSON.stringify(manifest))),
    now: () => new Date("2026-12-19T10:00:00.000Z"),
    ...overrides,
  }
}

describe("fetchManifest", () => {
  it("reads and parses a local marketplace manifest", async () => {
    const source = parseSourceInput("~/market", "/Users/test")
    const d = deps()
    const result = await fetchManifest(source, d)
    expect(d.readFile).toHaveBeenCalledWith(
      "/Users/test/market/.opencode-marketplace/marketplace.json",
      MAX_MANIFEST_BYTES,
    )
    expect(result).toEqual({
      ok: true,
      value: {
        manifest,
        fetchedAt: "2026-12-19T10:00:00.000Z",
        warnings: [],
        resolvedFrom: "/Users/test/market/.opencode-marketplace/marketplace.json",
      },
    })
  })

  it("returns an error for a missing or invalid local manifest", async () => {
    const source = parseSourceInput("/abs/market", "/Users/test")
    const missing = await fetchManifest(source, deps({ readFile: async () => { throw new Error("ENOENT") } }))
    expect(missing.ok).toBe(false)
    const invalidJson = await fetchManifest(
      source,
      deps({ readFile: async () => new TextEncoder().encode("{not json") }),
    )
    expect(invalidJson.ok).toBe(false)
    const invalidSchema = await fetchManifest(
      source,
      deps({ readFile: async () => new TextEncoder().encode(JSON.stringify({ schemaVersion: 2 })) }),
    )
    expect(invalidSchema.ok).toBe(false)
  })

  it("rejects a manifest larger than 1 MiB", async () => {
    const source = parseSourceInput("/abs/market", "/Users/test")
    const bytes = new Uint8Array(MAX_MANIFEST_BYTES + 1)
    const result = await fetchManifest(source, deps({ readFile: async () => bytes }))
    expect(result.ok).toBe(false)
  })

  it("caps local manifest reads at the byte limit", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "openplugins-fetch-"))
    try {
      const small = path.join(dir, "small.json")
      await writeFile(small, "hello")
      expect(new TextDecoder().decode(await readFileLimited(small))).toBe("hello")
      const huge = path.join(dir, "huge.json")
      await writeFile(huge, new Uint8Array(MAX_MANIFEST_BYTES + 1))
      await expect(readFileLimited(huge)).rejects.toThrow(/larger than/i)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it("fetches a direct HTTPS URL", async () => {
    const source = parseSourceInput("https://example.com/plugins/marketplace.json", "/Users/test")
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(manifest), { status: 200 }))
    const result = await fetchManifest(source, deps({ fetch: fetchMock }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://example.com/plugins/marketplace.json")
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.resolvedFrom).toBe("https://example.com/plugins/marketplace.json")
  })

  it("returns an error for non-OK HTTP responses and oversized HTTP bodies", async () => {
    const source = parseSourceInput("https://example.com/plugins/marketplace.json", "/Users/test")
    const notFound = await fetchManifest(
      source,
      deps({ fetch: async () => new Response("nope", { status: 404 }) }),
    )
    expect(notFound.ok).toBe(false)
    const huge = await fetchManifest(
      source,
      deps({ fetch: async () => new Response("x".repeat(MAX_MANIFEST_BYTES + 1), { status: 200 }) }),
    )
    expect(huge.ok).toBe(false)
  })

  it("cancels an oversized streamed response before buffering the whole body", async () => {
    const source = parseSourceInput("https://example.com/plugins/marketplace.json", "/Users/test")
    const chunkSize = 64 * 1024
    const totalChunks = Math.ceil((MAX_MANIFEST_BYTES + 1) / chunkSize) + 16
    let pulls = 0
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulls >= totalChunks) {
          controller.close()
          return
        }
        pulls += 1
        controller.enqueue(new Uint8Array(chunkSize))
      },
      cancel() {
        cancelled = true
      },
    })
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(stream, { status: 200 }))
    const result = await fetchManifest(source, deps({ fetch: fetchMock }))
    expect(result.ok).toBe(false)
    expect(cancelled).toBe(true)
    expect(pulls).toBeLessThan(totalChunks)
  })

  it("does not fall back to an older branch when HEAD returns an invalid 200 manifest", async () => {
    const source = parseSourceInput("openplugins-io/marketplace", "/Users/test")
    const requested: string[] = []
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      requested.push(String(input))
      if (requested.length === 1) return new Response("{not json", { status: 200 })
      return new Response(JSON.stringify(manifest), { status: 200 })
    })
    const result = await fetchManifest(source, deps({ fetch: fetchMock }))
    expect(result.ok).toBe(false)
    expect(requested).toHaveLength(1)
    if (!result.ok) {
      expect(result.error).toContain("/HEAD/")
      expect(result.error).toMatch(/not valid JSON|invalid/i)
    }
  })

  it("times out a stalled request", async () => {
    const source = parseSourceInput("https://example.com/plugins/marketplace.json", "/Users/test")
    const stalled = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
      })) as typeof fetch
    const result = await fetchManifest(source, deps({ fetch: stalled, timeoutMs: 20 }))
    expect(result.ok).toBe(false)
  })

  it("tries GitHub HEAD, main, then master URLs until one succeeds", async () => {
    const source = parseSourceInput("openplugins-io/marketplace", "/Users/test")
    const requested: string[] = []
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      requested.push(String(input))
      if (requested.length < 3) return new Response("missing", { status: 404 })
      return new Response(JSON.stringify(manifest), { status: 200 })
    })
    const result = await fetchManifest(source, deps({ fetch: fetchMock }))
    expect(requested).toEqual([
      "https://raw.githubusercontent.com/openplugins-io/marketplace/HEAD/.opencode-marketplace/marketplace.json",
      "https://raw.githubusercontent.com/openplugins-io/marketplace/main/.opencode-marketplace/marketplace.json",
      "https://raw.githubusercontent.com/openplugins-io/marketplace/master/.opencode-marketplace/marketplace.json",
    ])
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.resolvedFrom).toBe(requested[2])
  })

  it("reports all tried URLs when GitHub fallbacks all fail", async () => {
    const source = parseSourceInput("openplugins-io/marketplace", "/Users/test")
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("missing", { status: 404 }))
    const result = await fetchManifest(source, deps({ fetch: fetchMock }))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain("HEAD")
      expect(result.error).toContain("main")
      expect(result.error).toContain("master")
    }
  })
})
