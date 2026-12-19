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

  it("parses plugin configuration fields and fills the required default", () => {
    const result = parseMarketplaceManifest(
      validManifest({
        plugins: [
          {
            name: "configured",
            source: "github:org/configured",
            configuration: {
              fields: [
                {
                  name: "HTB_TOKEN",
                  label: "HTB App Token",
                  description: "Create an App Token.",
                  type: "secret",
                  required: true,
                },
                { name: "HTB_DOWNLOAD_DIR", label: "Download folder", type: "text" },
              ],
            },
          },
        ],
      }),
    )
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.manifest?.plugins).toEqual([
      {
        name: "configured",
        source: "github:org/configured",
        configuration: {
          fields: [
            {
              name: "HTB_TOKEN",
              label: "HTB App Token",
              description: "Create an App Token.",
              type: "secret",
              required: true,
            },
            { name: "HTB_DOWNLOAD_DIR", label: "Download folder", type: "text", required: false },
          ],
        },
      },
    ])
  })

  it.each([
    ["non-object configuration", "bad"],
    [
      "unknown configuration key",
      {
        rpc: "other",
        fields: [{ name: "TOKEN", label: "Token", type: "secret" }],
      },
    ],
    ["empty fields", { fields: [] }],
    ["non-array fields", { fields: "nope" }],
    [
      "too many fields",
      {
        fields: Array.from({ length: 21 }, (_, index) => ({
          name: `FIELD_${index}`,
          label: `Field ${index}`,
          type: "secret",
        })),
      },
    ],
    [
      "duplicate field names",
      {
        fields: [
          { name: "TOKEN", label: "Token", type: "secret" },
          { name: "TOKEN", label: "Token again", type: "secret" },
        ],
      },
    ],
    ["invalid field name", { fields: [{ name: "bad-name", label: "Bad", type: "secret" }] }],
    ["empty label", { fields: [{ name: "TOKEN", label: "   ", type: "secret" }] }],
    [
      "too long label",
      { fields: [{ name: "TOKEN", label: "x".repeat(81), type: "secret" }] },
    ],
    [
      "too long description",
      {
        fields: [
          { name: "TOKEN", label: "Token", description: "x".repeat(281), type: "secret" },
        ],
      },
    ],
    ["invalid field type", { fields: [{ name: "TOKEN", label: "Token", type: "password" }] }],
    [
      "non-boolean required",
      { fields: [{ name: "TOKEN", label: "Token", type: "secret", required: "yes" }] },
    ],
    [
      "unknown field property",
      { fields: [{ name: "TOKEN", label: "Token", type: "secret", rpc: "other" }] },
    ],
  ])("skips a plugin with invalid configuration: %s", (_label, configuration) => {
    const result = parseMarketplaceManifest(
      validManifest({
        plugins: [
          { name: "valid-plugin", source: "github:org/valid" },
          { name: "bad-plugin", source: "github:org/bad", configuration },
        ],
      }),
    )
    expect(result.errors).toEqual([])
    expect(result.manifest?.plugins.map((plugin) => plugin.name)).toEqual(["valid-plugin"])
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]?.path).toContain("plugins[1].configuration")
  })
})
