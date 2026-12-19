import { describe, expect, it } from "vitest"
import { manifestLocation, parseSourceInput } from "../src/sources"

describe("parseSourceInput", () => {
  it("normalizes a GitHub owner/repo shorthand", () => {
    expect(parseSourceInput("  openplugins-io/marketplace  ", "/Users/test")).toEqual({
      id: "github:openplugins-io/marketplace",
      kind: "github",
      location: "openplugins-io/marketplace",
      input: "openplugins-io/marketplace",
    })
  })

  it("normalizes an HTTPS manifest URL", () => {
    expect(parseSourceInput("https://example.com/plugins/marketplace.json", "/Users/test")).toEqual({
      id: "url:https://example.com/plugins/marketplace.json",
      kind: "url",
      location: "https://example.com/plugins/marketplace.json",
      input: "https://example.com/plugins/marketplace.json",
    })
  })

  it("expands a home-relative local directory", () => {
    expect(parseSourceInput("~/my-market", "/Users/test")).toEqual({
      id: "local:/Users/test/my-market",
      kind: "local",
      location: "/Users/test/my-market",
      input: "~/my-market",
    })
  })

  it("keeps an absolute local directory path", () => {
    expect(parseSourceInput("/abs/market", "/Users/test")).toEqual({
      id: "local:/abs/market",
      kind: "local",
      location: "/abs/market",
      input: "/abs/market",
    })
  })

  it("accepts Windows absolute and home-relative local directory paths", () => {
    expect(parseSourceInput("C:\\plugins\\market", "/Users/test")).toEqual({
      id: "local:C:\\plugins\\market",
      kind: "local",
      location: "C:\\plugins\\market",
      input: "C:\\plugins\\market",
    })
    expect(parseSourceInput("C:/plugins/market", "/Users/test")).toEqual({
      id: "local:C:\\plugins\\market",
      kind: "local",
      location: "C:\\plugins\\market",
      input: "C:/plugins/market",
    })
    expect(parseSourceInput("\\\\server\\share\\market", "/Users/test")).toMatchObject({
      kind: "local",
      location: "\\\\server\\share\\market",
    })
    expect(parseSourceInput("~\\my-market", "/Users/test")).toEqual({
      id: "local:/Users/test/my-market",
      kind: "local",
      location: "/Users/test/my-market",
      input: "~\\my-market",
    })
  })

  it("accepts HTTPS URL scheme casing while keeping https-only validation", () => {
    expect(
      parseSourceInput("HTTPS://example.com/plugins/marketplace.json", "/Users/test"),
    ).toEqual({
      id: "url:https://example.com/plugins/marketplace.json",
      kind: "url",
      location: "https://example.com/plugins/marketplace.json",
      input: "HTTPS://example.com/plugins/marketplace.json",
    })
    expect(() => parseSourceInput("HTTP://example.com/x.json", "/Users/test")).toThrow(
      /https:\/\//,
    )
  })

  it.each([
    "",
    "   ",
    "http://example.com/x.json",
    "git@github.com:org/repo.git",
    "file:///tmp/market",
    "owner",
    "owner/repo/extra",
    "./my-market",
    "../my-market",
    "owner/.",
    "owner/..",
    "owner/repo.",
    "owner/repo-",
    ".owner/repo",
    "-owner/repo",
  ])("rejects unsupported source input %j", (input) => {
    expect(() => parseSourceInput(input, "/Users/test")).toThrow()
  })
})

describe("manifestLocation", () => {
  it("returns GitHub raw candidates in HEAD, main, master order", () => {
    const source = parseSourceInput("openplugins-io/marketplace", "/Users/test")
    expect(manifestLocation(source)).toEqual({
      kind: "http",
      urls: [
        "https://raw.githubusercontent.com/openplugins-io/marketplace/HEAD/.opencode-marketplace/marketplace.json",
        "https://raw.githubusercontent.com/openplugins-io/marketplace/main/.opencode-marketplace/marketplace.json",
        "https://raw.githubusercontent.com/openplugins-io/marketplace/master/.opencode-marketplace/marketplace.json",
      ],
    })
  })

  it("returns a single URL for a direct URL source", () => {
    const source = parseSourceInput("https://example.com/plugins/marketplace.json", "/Users/test")
    expect(manifestLocation(source)).toEqual({
      kind: "http",
      urls: ["https://example.com/plugins/marketplace.json"],
    })
  })

  it("returns the manifest file inside a local directory", () => {
    const source = parseSourceInput("~/my-market", "/Users/test")
    expect(manifestLocation(source)).toEqual({
      kind: "local",
      path: "/Users/test/my-market/.opencode-marketplace/marketplace.json",
    })
  })
})
