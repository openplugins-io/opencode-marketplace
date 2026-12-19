import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"

const require = createRequire(import.meta.url)
const copy = require("../gui/copy.js")

describe("gui copy helpers", () => {
  it("formats fetched timestamps deterministically in UTC", () => {
    expect(copy.formatFetchedAt("2026-12-19T10:05:00.000Z")).toBe("2026-12-19 10:05 UTC")
    expect(copy.formatFetchedAt("2026-12-19T10:05:00+02:00")).toBe("2026-12-19 08:05 UTC")
    expect(copy.formatFetchedAt("not a date")).toBe("Never")
    expect(copy.formatFetchedAt("")).toBe("Never")
    expect(copy.formatFetchedAt(undefined)).toBe("Never")
  })

  it("formats successful command output with stdout and stderr", () => {
    expect(
      copy.formatCommandOutput({
        ok: true,
        exitCode: 0,
        stdout: "installed\n",
        stderr: "",
        timedOut: false,
      }),
    ).toBe("installed")
    expect(
      copy.formatCommandOutput({
        ok: true,
        exitCode: 0,
        stdout: "a",
        stderr: "warning",
        timedOut: false,
      }),
    ).toBe("a\nwarning")
    expect(
      copy.formatCommandOutput({
        ok: true,
        exitCode: 0,
        stdout: "",
        stderr: "",
        timedOut: false,
      }),
    ).toBe("Command completed.")
  })

  it("formats failed and timed-out command output", () => {
    const failed = copy.formatCommandOutput({
      ok: false,
      exitCode: 1,
      stdout: "partial",
      stderr: "boom",
      timedOut: false,
      error: "exit 1",
    })
    expect(failed).toContain("partial")
    expect(failed).toContain("boom")
    expect(failed).toContain("exit 1")
    expect(
      copy.formatCommandOutput({
        ok: false,
        exitCode: 1,
        stdout: "",
        stderr: "",
        timedOut: false,
      }),
    ).toBe("Exited with code 1.")
    expect(
      copy.formatCommandOutput({
        ok: false,
        exitCode: null,
        stdout: "",
        stderr: "",
        timedOut: true,
      }),
    ).toBe("The command timed out.")
    expect(copy.formatCommandOutput(null)).toBe("No command output.")
  })

  it("labels known capabilities and falls back to the raw id", () => {
    expect(copy.capabilityLabel("server-rpc")).toBe("Call server plugin RPC methods")
    expect(copy.capabilityLabel("server-write")).toBe(
      "Send actions and mutations to OpenCode servers",
    )
    expect(copy.capabilityLabel("process")).toBe(
      "Run local programs and handle credential prompts",
    )
    expect(copy.capabilityLabel("custom-capability")).toBe("custom-capability")
    expect(copy.capabilityLabel("")).toBe("")
  })
})
