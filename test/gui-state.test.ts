import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"

const require = createRequire(import.meta.url)
const state = require("../gui/state.js")

const plugins = [
  {
    name: "opencode-autocompact",
    displayName: "Autocompact",
    description: "Automatic compaction at a threshold",
    tags: ["context", "compaction"],
    marketplace: { name: "openplugins", displayName: "OpenPlugins" },
  },
  {
    name: "zeta",
    displayName: "Beta Tool",
    description: "Search helper",
    tags: ["Search"],
    marketplace: { name: "acme", displayName: "Acme Plugins" },
  },
]

describe("gui state helpers", () => {
  it("filters plugins by query across fields and marketplace", () => {
    expect(state.filterPlugins(plugins, "", "").map((p: any) => p.name)).toEqual([
      "opencode-autocompact",
      "zeta",
    ])
    expect(state.filterPlugins(plugins, "COMPACTION", "").map((p: any) => p.name)).toEqual([
      "opencode-autocompact",
    ])
    expect(state.filterPlugins(plugins, "search", "").map((p: any) => p.name)).toEqual(["zeta"])
    expect(state.filterPlugins(plugins, "acme", "").map((p: any) => p.name)).toEqual(["zeta"])
    expect(state.filterPlugins(plugins, "", "openplugins").map((p: any) => p.name)).toEqual([
      "opencode-autocompact",
    ])
    expect(state.filterPlugins(plugins, "autocompact", "acme")).toEqual([])
    expect(state.filterPlugins(null, "x", "")).toEqual([])
  })

  it("prefers displayName then name for subtitles", () => {
    expect(state.pluginSubtitle({ name: "x", displayName: "Nice Name" })).toBe("Nice Name")
    expect(state.pluginSubtitle({ name: "x" })).toBe("x")
    expect(state.pluginSubtitle(null)).toBe("")
  })

  it("describes source status without treating errors as markup", () => {
    expect(state.sourceStatus({ pluginCount: 2, fetchedAt: "2026-12-19T10:00:00.000Z" })).toBe("2 plugins")
    expect(state.sourceStatus({ pluginCount: 1, fetchedAt: "2026-12-19T10:00:00.000Z" })).toBe("1 plugin")
    expect(state.sourceStatus({ pluginCount: 0 })).toBe("Needs refresh")
    expect(state.sourceStatus({ pluginCount: 0, error: "<script>alert(1)</script>" })).toBe(
      "<script>alert(1)</script>",
    )
  })

  it("normalizes errors from Error, string, object, and null values", () => {
    expect(state.errorMessage(new Error("boom"))).toBe("boom")
    expect(state.errorMessage("  plain  ")).toBe("plain")
    expect(state.errorMessage({ message: "nested" })).toBe("nested")
    expect(state.errorMessage({ error: "wrapped" })).toBe("wrapped")
    expect(state.errorMessage(null)).toBe("Something went wrong.")
  })

  it("only accepts http(s) URLs for external links", () => {
    expect(state.safeHttpUrl("https://example.com/a")).toBe("https://example.com/a")
    expect(state.safeHttpUrl("http://example.com/a")).toBe("http://example.com/a")
    expect(state.safeHttpUrl("javascript:alert(1)")).toBeNull()
    expect(state.safeHttpUrl("data:text/html,hi")).toBeNull()
    expect(state.safeHttpUrl("")).toBeNull()
    expect(state.safeHttpUrl(null)).toBeNull()
  })
})
