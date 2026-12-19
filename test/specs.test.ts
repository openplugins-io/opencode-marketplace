import { describe, expect, it } from "vitest"
import { basePluginSpec, isInstalled } from "../src/specs"

describe("basePluginSpec", () => {
  it("strips Git refs from GitHub and git specs", () => {
    expect(basePluginSpec("github:openplugins-io/opencode-autocompact#main")).toBe(
      "github:openplugins-io/opencode-autocompact",
    )
    expect(basePluginSpec("git+https://github.com/org/plugin.git#v1")).toBe(
      "git+https://github.com/org/plugin.git",
    )
  })

  it("preserves monorepo subpaths when stripping Git refs", () => {
    expect(basePluginSpec("github:org/monorepo#main::path:packages/a")).toBe(
      "github:org/monorepo::path:packages/a",
    )
    expect(basePluginSpec("github:org/monorepo#v1::path:packages/b")).toBe(
      "github:org/monorepo::path:packages/b",
    )
    expect(basePluginSpec("github:org/monorepo::path:packages/a")).toBe(
      "github:org/monorepo::path:packages/a",
    )
  })

  it("strips npm version suffixes", () => {
    expect(basePluginSpec("opencode-autocompact@0.2.0")).toBe("opencode-autocompact")
    expect(basePluginSpec("@scope/pkg@1.2.3")).toBe("@scope/pkg")
    expect(basePluginSpec("@scope/pkg")).toBe("@scope/pkg")
  })

  it("leaves local paths and URLs without refs unchanged", () => {
    expect(basePluginSpec("/abs/plugin")).toBe("/abs/plugin")
    expect(basePluginSpec("~/plugin")).toBe("~/plugin")
    expect(basePluginSpec("file:///tmp/plugin")).toBe("file:///tmp/plugin")
  })
})

describe("isInstalled", () => {
  it("matches a configured Git ref to a manifest source", () => {
    expect(
      isInstalled(
        { name: "x", source: "github:org/repo" },
        ["other", "github:org/repo#main"],
      ),
    ).toEqual({ installed: true, installedSpec: "github:org/repo#main" })
  })

  it("matches npm versions to a manifest source", () => {
    expect(isInstalled({ name: "x", source: "@scope/pkg" }, ["@scope/pkg@1.2.3"])).toEqual({
      installed: true,
      installedSpec: "@scope/pkg@1.2.3",
    })
  })

  it("distinguishes different monorepo subpaths", () => {
    expect(
      isInstalled(
        { name: "a", source: "github:org/monorepo::path:packages/a" },
        ["github:org/monorepo#main::path:packages/b"],
      ),
    ).toEqual({ installed: false })
    expect(
      isInstalled(
        { name: "a", source: "github:org/monorepo::path:packages/a" },
        [
          "github:org/monorepo#main::path:packages/b",
          "github:org/monorepo#main::path:packages/a",
        ],
      ),
    ).toEqual({
      installed: true,
      installedSpec: "github:org/monorepo#main::path:packages/a",
    })
  })

  it("reports not installed for unrelated specs or manual entries", () => {
    expect(isInstalled({ name: "x", source: "github:org/repo" }, ["github:other/repo"])).toEqual({
      installed: false,
    })
    expect(isInstalled({ name: "manual", manualInstallUrl: "https://example.com" }, [])).toEqual({
      installed: false,
    })
  })
})
