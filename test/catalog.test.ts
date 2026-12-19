import { describe, expect, it } from "vitest"
import { buildCatalog } from "../src/catalog"
import type { MarketplaceManifest, MarketplaceSource } from "../src/types"

const sourceA: MarketplaceSource = {
  id: "github:org/market",
  input: "org/market",
  kind: "github",
  location: "org/market",
  addedAt: "2026-12-19T09:00:00.000Z",
}

const manifestA: MarketplaceManifest = {
  schemaVersion: 1,
  name: "acme",
  displayName: "Acme Plugins",
  description: "Plugins from Acme",
  owner: { name: "Acme", url: "https://github.com/org" },
  plugins: [
    {
      name: "zeta",
      displayName: "Beta Tool",
      description: "Second alphabetically",
      source: "github:org/zeta",
    },
    {
      name: "alpha",
      displayName: "Alpha Tool",
      source: "github:org/alpha",
      tags: ["search"],
    },
    {
      name: "manual",
      displayName: "Manual Install",
      manualInstallUrl: "https://github.com/org/manual#readme",
    },
  ],
}

describe("buildCatalog", () => {
  it("builds plugin views with canonical ids, marketplace, installed, and manual flags", () => {
    const catalog = buildCatalog(
      [sourceA],
      {
        [sourceA.id]: { manifest: manifestA, fetchedAt: "2026-12-19T10:00:00.000Z" },
      },
      {},
      ["github:org/alpha#main"],
    )
    expect(catalog.sources).toEqual([
      {
        id: "github:org/market",
        input: "org/market",
        kind: "github",
        displayName: "Acme Plugins",
        description: "Plugins from Acme",
        ownerName: "Acme",
        pluginCount: 3,
        fetchedAt: "2026-12-19T10:00:00.000Z",
      },
    ])
    expect(catalog.plugins.map((plugin) => plugin.id)).toEqual([
      "alpha@acme",
      "zeta@acme",
      "manual@acme",
    ])
    const alpha = catalog.plugins[0]
    expect(alpha).toMatchObject({
      id: "alpha@acme",
      installed: true,
      installedSpec: "github:org/alpha#main",
      manual: false,
      marketplace: { name: "acme", displayName: "Acme Plugins", sourceId: sourceA.id, input: "org/market" },
    })
    const manual = catalog.plugins[2]
    expect(manual).toMatchObject({ installed: false, manual: true })
  })

  it("includes sources with errors or no cache without crashing", () => {
    const broken: MarketplaceSource = {
      id: "local:/missing",
      input: "/missing",
      kind: "local",
      location: "/missing",
      addedAt: "2026-12-19T09:00:00.000Z",
    }
    const empty: MarketplaceSource = {
      id: "url:https://example.com/market.json",
      input: "https://example.com/market.json",
      kind: "url",
      location: "https://example.com/market.json",
      addedAt: "2026-12-19T09:00:00.000Z",
    }
    const catalog = buildCatalog(
      [broken, empty],
      { [empty.id]: undefined },
      { [broken.id]: "ENOENT" },
      [],
    )
    expect(catalog.plugins).toEqual([])
    expect(catalog.sources).toEqual([
      {
        id: broken.id,
        input: "/missing",
        kind: "local",
        displayName: "/missing",
        pluginCount: 0,
        error: "ENOENT",
      },
      {
        id: empty.id,
        input: empty.input,
        kind: "url",
        displayName: empty.input,
        pluginCount: 0,
      },
    ])
    expect(catalog.warnings).toEqual(["/missing: ENOENT"])
  })

  it("includes per-source manifest warnings in the catalog", () => {
    const catalog = buildCatalog(
      [sourceA],
      {
        [sourceA.id]: {
          manifest: manifestA,
          fetchedAt: "2026-12-19T10:00:00.000Z",
          warnings: ["plugins[2].name: Duplicate plugin name skipped."],
        },
      },
      {},
      [],
    )
    expect(catalog.warnings).toContain(
      "org/market: plugins[2].name: Duplicate plugin name skipped.",
    )
  })

  it("preserves configuration metadata in catalog plugin views", () => {
    const configuration = {
      fields: [{ name: "TOKEN", label: "Token", type: "secret" as const, required: true }],
    }
    const manifest: MarketplaceManifest = {
      ...manifestA,
      plugins: [
        {
          name: "configured",
          source: "github:org/configured",
          configuration,
        },
      ],
    }
    const catalog = buildCatalog(
      [sourceA],
      { [sourceA.id]: { manifest, fetchedAt: "2026-12-19T10:00:00.000Z" } },
      {},
      [],
    )
    expect(catalog.plugins[0]?.configuration).toEqual(configuration)
  })
})
