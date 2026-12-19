import { Rpc } from "@opencode/plugin/rpc"

const stringArray = { type: "array", items: { type: "string" } } as const

const catalogPluginSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    displayName: { type: "string" },
    description: { type: "string" },
    source: { type: "string" },
    manualInstallUrl: { type: "string" },
    version: { type: "string" },
    author: { type: "string" },
    category: { type: "string" },
    tags: stringArray,
    capabilities: stringArray,
    configuration: {
      type: "object",
      properties: {
        fields: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              label: { type: "string" },
              description: { type: "string" },
              type: { type: "string", enum: ["secret", "text"] },
              required: { type: "boolean" },
            },
            required: ["name", "label", "type", "required"],
            additionalProperties: false,
          },
        },
      },
      required: ["fields"],
      additionalProperties: false,
    },
    homepage: { type: "string" },
    repository: { type: "string" },
    icon: { type: "string" },
    screenshots: stringArray,
    id: { type: "string" },
    marketplace: {
      type: "object",
      properties: {
        name: { type: "string" },
        displayName: { type: "string" },
        sourceId: { type: "string" },
        input: { type: "string" },
      },
      required: ["name", "sourceId", "input"],
      additionalProperties: false,
    },
    installed: { type: "boolean" },
    installedSpec: { type: "string" },
    manual: { type: "boolean" },
  },
  required: ["name", "id", "marketplace", "installed", "manual"],
  additionalProperties: false,
} as const

const catalogSourceSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    input: { type: "string" },
    kind: { type: "string", enum: ["github", "url", "local"] },
    displayName: { type: "string" },
    description: { type: "string" },
    ownerName: { type: "string" },
    pluginCount: { type: "number" },
    fetchedAt: { type: "string" },
    error: { type: "string" },
  },
  required: ["id", "input", "kind", "displayName", "pluginCount"],
  additionalProperties: false,
} as const

export const catalogSchema = {
  type: "object",
  properties: {
    plugins: { type: "array", items: catalogPluginSchema },
    sources: { type: "array", items: catalogSourceSchema },
    warnings: stringArray,
  },
  required: ["plugins", "sources", "warnings"],
  additionalProperties: false,
} as const

export const commandResultSchema = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    exitCode: { anyOf: [{ type: "number" }, { type: "null" }] },
    stdout: { type: "string" },
    stderr: { type: "string" },
    timedOut: { type: "boolean" },
    error: { type: "string" },
  },
  required: ["ok", "exitCode", "stdout", "stderr", "timedOut"],
  additionalProperties: false,
} as const

const installed = {
  type: "array",
  items: { type: "string" },
} as const

const errors = {
  failed: {
    type: "object",
    properties: { message: { type: "string" } },
    required: ["message"],
    additionalProperties: false,
  },
} as const

export const MarketplaceRpc = Rpc.define({
  id: "openplugins-marketplace",
  methods: {
    list: {
      input: {
        type: "object",
        properties: { installed },
        required: ["installed"],
        additionalProperties: false,
      },
      output: catalogSchema,
      errors,
    },
    add: {
      input: {
        type: "object",
        properties: { source: { type: "string" }, installed },
        required: ["source", "installed"],
        additionalProperties: false,
      },
      output: catalogSchema,
      errors,
    },
    remove: {
      input: {
        type: "object",
        properties: { sourceId: { type: "string" }, installed },
        required: ["sourceId", "installed"],
        additionalProperties: false,
      },
      output: catalogSchema,
      errors,
    },
    refresh: {
      input: {
        type: "object",
        properties: {
          sourceId: { anyOf: [{ type: "string" }, { type: "null" }] },
          installed,
        },
        required: ["installed"],
        additionalProperties: false,
      },
      output: catalogSchema,
      errors,
    },
    install: {
      input: {
        type: "object",
        properties: { marketplace: { type: "string" }, name: { type: "string" } },
        required: ["marketplace", "name"],
        additionalProperties: false,
      },
      output: commandResultSchema,
      errors,
    },
    uninstall: {
      input: {
        type: "object",
        properties: {
          marketplace: { type: "string" },
          name: { type: "string" },
          installedSpec: { type: "string" },
        },
        required: ["marketplace", "name", "installedSpec"],
        additionalProperties: false,
      },
      output: commandResultSchema,
      errors,
    },
    update: {
      input: {
        type: "object",
        properties: {
          marketplace: { type: "string" },
          name: { type: "string" },
          installedSpec: { type: "string" },
        },
        required: ["marketplace", "name", "installedSpec"],
        additionalProperties: false,
      },
      output: commandResultSchema,
      errors,
    },
  },
  events: {},
})
