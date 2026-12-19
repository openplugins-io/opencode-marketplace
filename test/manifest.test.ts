import { describe, expect, it } from "vitest"
import { MAX_PLUGINS, parseMarketplaceManifest } from "../src/manifest"

function validManifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    name: "openplugins",
    displayName: "OpenPlugins",
    description: "OpenCode plugins",
    owner: { name: "openplugins-io", url: "https://github.com/openplugins-io" },
    homepage: "https://github.com/openplugins-io",
    plugins: [
      {
        name: "opencode-autocompact",
        displayName: "Autocompact",
        description: "Automatic compaction",
        source: "github:openplugins-io/opencode-autocompact",
        version: "0.2.0",
        author: "Danish Hakim",
        category: "context",
        tags: ["context", "compaction"],
        capabilities: ["server-write"],
        homepage: "https://github.com/openplugins-io/opencode-autocompact",
        repository: "https://github.com/openplugins-io/opencode-autocompact",
        icon: "https://example.com/icon.png",
        screenshots: ["https://example.com/shot.png"],
      },
    ],
    ...overrides,
  }
}

describe("parseMarketplaceManifest", () => {
  it("parses a valid manifest with all fields", () => {
    const result = parseMarketplaceManifest(validManifest())
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.manifest).toMatchObject({
      schemaVersion: 1,
      name: "openplugins",
      plugins: [{ name: "opencode-autocompact", tags: ["context", "compaction"] }],
    })
  })

  it("ignores unknown keys and preserves descriptions as plain strings", () => {
    const manifest = validManifest({
      extra: true,
      plugins: [
        {
          name: "opencode-autocompact",
          description: "<script>alert(1)</script>",
          source: "github:openplugins-io/opencode-autocompact",
          futureField: { anything: true },
        },
      ],
    })
    const result = parseMarketplaceManifest(manifest)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.manifest?.plugins[0]?.description).toBe("<script>alert(1)</script>")
  })

  it("preserves plugin source strings verbatim while rejecting whitespace-only sources", () => {
    const result = parseMarketplaceManifest(
      validManifest({
        plugins: [
          { name: "verbatim", source: "  github:org/repo  " },
          { name: "blank", source: "   " },
        ],
      }),
    )
    expect(result.manifest?.plugins).toEqual([
      { name: "verbatim", source: "  github:org/repo  " },
    ])
    expect(result.warnings).toHaveLength(1)
  })

  it("parses plugin capabilities and skips invalid capability lists", () => {
    const result = parseMarketplaceManifest(
      validManifest({
        plugins: [
          {
            name: "with-caps",
            source: "github:org/a",
            capabilities: ["server-rpc", "network"],
          },
          { name: "bad-caps-type", source: "github:org/b", capabilities: "network" },
          { name: "bad-cap", source: "github:org/c", capabilities: ["Bad Cap"] },
          { name: "dup-caps", source: "github:org/d", capabilities: ["network", "network"] },
        ],
      }),
    )
    expect(result.manifest?.plugins).toEqual([
      {
        name: "with-caps",
        source: "github:org/a",
        capabilities: ["server-rpc", "network"],
      },
    ])
    expect(result.warnings).toHaveLength(3)
  })

  it.each([
    ["schemaVersion", validManifest({ schemaVersion: 2 })],
    ["name", validManifest({ name: "Bad Name" })],
    ["owner", validManifest({ owner: undefined })],
    ["plugins", validManifest({ plugins: "nope" })],
  ])("rejects an invalid top-level %s", (_label, manifest) => {
    const result = parseMarketplaceManifest(manifest)
    expect(result.manifest).toBeNull()
    expect(result.errors.length).toBeGreaterThan(0)
  })

  it("rejects non-object input", () => {
    for (const value of [null, [], "x", 4]) {
      const result = parseMarketplaceManifest(value)
      expect(result.manifest).toBeNull()
      expect(result.errors.length).toBeGreaterThan(0)
    }
  })

  it("rejects more than MAX_PLUGINS entries", () => {
    const plugins = Array.from({ length: MAX_PLUGINS + 1 }, (_, index) => ({
      name: `plugin-${index}`,
      source: "github:org/repo",
    }))
    const result = parseMarketplaceManifest(validManifest({ plugins }))
    expect(result.manifest).toBeNull()
    expect(result.errors.some((issue) => issue.message.includes(String(MAX_PLUGINS)))).toBe(true)
  })

  it("skips invalid plugin entries with warnings while keeping valid siblings", () => {
    const result = parseMarketplaceManifest(
      validManifest({
        plugins: [
          { name: "valid-plugin", source: "github:org/valid" },
          { name: "Bad Name", source: "github:org/bad" },
          { name: "missing-target" },
          { name: "both-targets", source: "github:org/x", manualInstallUrl: "https://example.com" },
          { name: "bad-manual", manualInstallUrl: "javascript:alert(1)" },
          { name: "http-manual", manualInstallUrl: "http://example.com/readme" },
          { name: "bad-tags", source: "github:org/tags", tags: "not-an-array" },
          { name: "valid-manual", manualInstallUrl: "https://example.com/readme" },
        ],
      }),
    )
    expect(result.errors).toEqual([])
    expect(result.manifest?.plugins.map((plugin) => plugin.name)).toEqual([
      "valid-plugin",
      "valid-manual",
    ])
    expect(result.warnings.length).toBe(6)
  })

  it("keeps the first valid duplicate plugin name and warns for later duplicates", () => {
    const result = parseMarketplaceManifest(
      validManifest({
        plugins: [
          { name: "dup", displayName: "First", source: "github:org/first" },
          { name: "dup", displayName: "Second", source: "github:org/second" },
        ],
      }),
    )
    expect(result.manifest?.plugins).toHaveLength(1)
    expect(result.manifest?.plugins[0]?.displayName).toBe("First")
    expect(result.warnings).toHaveLength(1)
  })
})
