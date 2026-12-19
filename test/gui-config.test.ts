import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"

const require = createRequire(import.meta.url)
const config = require("../gui/config.js")

describe("extractInstalledSpecs", () => {
  it("extracts string and object-form plugin specs from document config entries", () => {
    const entries = [
      { type: "directory", path: "/x" },
      {
        type: "document",
        info: {
          plugins: [
            "github:openplugins-io/opencode-autocompact",
            { package: "opencode-go-usage", options: { x: 1 } },
            "github:openplugins-io/opencode-autocompact",
            null,
            42,
            { package: "" },
            { package: "  opencode-claude-memory  " },
          ],
        },
      },
    ]
    expect(config.extractInstalledSpecs(entries)).toEqual([
      "github:openplugins-io/opencode-autocompact",
      "opencode-go-usage",
      "opencode-claude-memory",
    ])
  })

  it("handles wrapped response payloads and data wrappers", () => {
    const entries = [{ type: "document", info: { plugins: ["pkg-a"] } }]
    expect(config.extractInstalledSpecs({ ok: true, json: { data: entries } })).toEqual(["pkg-a"])
    expect(config.extractInstalledSpecs({ data: entries })).toEqual(["pkg-a"])
    expect(config.extractInstalledSpecs(entries)).toEqual(["pkg-a"])
  })

  it("returns an empty array for null, junk, or unexpected shapes", () => {
    expect(config.extractInstalledSpecs(null)).toEqual([])
    expect(config.extractInstalledSpecs(undefined)).toEqual([])
    expect(config.extractInstalledSpecs({})).toEqual([])
    expect(config.extractInstalledSpecs("nope")).toEqual([])
    expect(config.extractInstalledSpecs({ data: "nope" })).toEqual([])
    expect(config.extractInstalledSpecs([{ type: "document" }, { type: "document", info: { plugins: "junk" } }])).toEqual([])
  })
})
