import { createRequire } from "node:module"
import { describe, expect, it, vi } from "vitest"

const require = createRequire(import.meta.url)
const rpc = require("../gui/rpc.js")

describe("gui RPC bridge", () => {
  it("unwraps output and nested data.output", () => {
    expect(rpc.unwrapRpcResponse({ ok: true, json: { output: { a: 1 } } })).toEqual({ a: 1 })
    expect(rpc.unwrapRpcResponse({ ok: true, json: { data: { output: { b: 2 } } } })).toEqual({ b: 2 })
  })

  it("throws Error with server message candidates", () => {
    expect(() =>
      rpc.unwrapRpcResponse({ ok: false, json: { message: "top message", error: { message: "nested" } } }),
    ).toThrow("top message")
    expect(() => rpc.unwrapRpcResponse({ ok: false, json: { error: { message: "nested message" } } })).toThrow(
      "nested message",
    )
    expect(() => rpc.unwrapRpcResponse({ ok: false, text: "raw text" })).toThrow("raw text")
    expect(() => rpc.unwrapRpcResponse({ ok: false, error: "offline" })).toThrow("offline")
    expect(() => rpc.unwrapRpcResponse({ ok: false, text: "" })).toThrow("RPC failed")
    expect(() => rpc.unwrapRpcResponse(null)).toThrow("RPC failed")
  })

  it("calls the marketplace RPC id and returns output", async () => {
    const Server = {
      RpcAsync: vi.fn(async () => ({ ok: true, json: { output: { plugins: [] } } })),
    }
    await expect(rpc.callRpc(Server, "list", { installed: [] })).resolves.toEqual({ plugins: [] })
    expect(Server.RpcAsync).toHaveBeenCalledWith("openplugins-marketplace", "list", { installed: [] })
  })

  it("propagates server errors", async () => {
    const Server = {
      RpcAsync: vi.fn(async () => ({ ok: false, json: { message: "boom" } })),
    }
    await expect(rpc.callRpc(Server, "add", { source: "x" })).rejects.toThrow("boom")
  })

  it("calls any server plugin RPC id and unwraps output", async () => {
    const Server = {
      RpcAsync: vi.fn(async () => ({ ok: true, json: { output: { configured: true } } })),
    }
    await expect(rpc.callServerRpc(Server, "htb-mcp", "status", {})).resolves.toEqual({
      configured: true,
    })
    expect(Server.RpcAsync).toHaveBeenCalledWith("htb-mcp", "status", {})
    await rpc.callServerRpc(Server, "htb-mcp", "clear", {}, { timeout: 2 })
    expect(Server.RpcAsync).toHaveBeenCalledWith("htb-mcp", "clear", {}, { timeout: 2 })
  })
})
