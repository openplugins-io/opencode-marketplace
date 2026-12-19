import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"

const require = createRequire(import.meta.url)
const configuration = require("../gui/configuration.js")

describe("gui configuration helpers", () => {
  it("normalizes valid fields defensively and defaults required to false", () => {
    expect(configuration.normalizeFields(undefined)).toEqual([])
    expect(configuration.normalizeFields({ fields: "nope" })).toEqual([])
    expect(
      configuration.normalizeFields({
        fields: [
          {
            name: "HTB_TOKEN",
            label: "HTB App Token",
            description: "Create an App Token.",
            type: "secret",
            required: true,
          },
          { name: "HTB_SESSION_COOKIE", label: "Session cookie", type: "secret" },
          { name: "HTB_TOKEN", label: "Duplicate", type: "text" },
          { name: "bad-name", label: "Bad name", type: "text" },
          { name: "BAD_TYPE", label: "Bad type", type: "password" },
          { name: "LONG_LABEL", label: "x".repeat(81), type: "text" },
          { name: "LONG_DESC", label: "Desc", description: "x".repeat(281), type: "text" },
          { name: "BAD_REQ", label: "Required", type: "text", required: "yes" },
          null,
        ],
      }),
    ).toEqual([
      {
        name: "HTB_TOKEN",
        label: "HTB App Token",
        description: "Create an App Token.",
        type: "secret",
        required: true,
      },
      { name: "HTB_SESSION_COOKIE", label: "Session cookie", type: "secret", required: false },
    ])
  })

  it("parses a complete status object and rejects malformed shapes", () => {
    const valid = {
      configured: true,
      editable: false,
      saved: ["HTB_TOKEN"],
      values: { HTB_DOWNLOAD_DIR: "/tmp/htb" },
      missing: [],
      note: "Managed in opencode.json",
    }
    expect(configuration.parseStatus(valid)).toEqual(valid)

    const invalid = [
      null,
      "status",
      { ...valid, configured: "yes" },
      { ...valid, editable: undefined },
      { ...valid, saved: "HTB_TOKEN" },
      { ...valid, saved: [1] },
      { ...valid, values: [] },
      { ...valid, values: { HTB_DOWNLOAD_DIR: 3 } },
      { ...valid, missing: [null] },
      { ...valid, note: undefined },
      { ...valid, note: 3 },
    ]
    for (const value of invalid) expect(configuration.parseStatus(value)).toBeNull()
  })

  it("validates required fields using effective missing/saved state and draft values", () => {
    const fields = configuration.normalizeFields({
      fields: [
        { name: "HTB_TOKEN", label: "HTB App Token", type: "secret", required: true },
        { name: "HTB_SESSION_COOKIE", label: "Session cookie", type: "secret" },
      ],
    })
    const status = configuration.parseStatus({
      configured: false,
      editable: true,
      saved: [],
      values: {},
      missing: ["HTB_TOKEN"],
      note: "",
    })

    expect(configuration.missingRequired(fields, status, {})).toBe("Enter HTB App Token.")
    expect(configuration.missingRequired(fields, status, { HTB_TOKEN: "   " })).toBe(
      "Enter HTB App Token.",
    )
    expect(configuration.missingRequired(fields, status, { HTB_TOKEN: "abc" })).toBeNull()
    expect(
      configuration.missingRequired(
        fields,
        { ...status, saved: ["HTB_TOKEN"], missing: [] },
        {},
      ),
    ).toBeNull()
    expect(configuration.missingRequired(fields, { ...status, missing: [] }, {})).toBeNull()
  })

  it("builds configure payloads with secret/saved/text semantics", () => {
    const fields = configuration.normalizeFields({
      fields: [
        { name: "HTB_TOKEN", label: "Token", type: "secret", required: true },
        { name: "HTB_SESSION_COOKIE", label: "Cookie", type: "secret" },
        { name: "HTB_DOWNLOAD_DIR", label: "Dir", type: "text" },
        { name: "HTB_LABS_URL", label: "URL", type: "text" },
      ],
    })
    const status = configuration.parseStatus({
      configured: true,
      editable: true,
      saved: ["HTB_TOKEN", "HTB_LABS_URL"],
      values: { HTB_LABS_URL: "https://labs.example" },
      missing: [],
      note: "",
    })

    expect(
      configuration.buildValues(fields, status, {
        HTB_TOKEN: "",
        HTB_SESSION_COOKIE: " cookie ",
        HTB_DOWNLOAD_DIR: " /downloads ",
        HTB_LABS_URL: "",
      }),
    ).toEqual({
      HTB_SESSION_COOKIE: "cookie",
      HTB_DOWNLOAD_DIR: "/downloads",
      HTB_LABS_URL: "",
    })
    expect(configuration.buildValues(fields, status, {})).toEqual({ HTB_LABS_URL: "" })
  })
})
