"use strict"

const RPC_ID = "openplugins-marketplace"

function rpcErrorMessage(response) {
  const json =
    response && typeof response.json === "object" && response.json !== null
      ? response.json
      : undefined
  const candidates = [
    json && typeof json.message === "string" ? json.message : undefined,
    json &&
    json.error &&
    typeof json.error === "object" &&
    typeof json.error.message === "string"
      ? json.error.message
      : undefined,
    response && typeof response.text === "string" ? response.text : undefined,
    response && typeof response.error === "string" ? response.error : undefined,
  ]
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim() !== "") return candidate
  }
  return "RPC failed"
}

function unwrapRpcResponse(response) {
  if (!response || response.ok !== true) {
    throw new Error(rpcErrorMessage(response))
  }
  const json = response.json
  if (json && typeof json === "object") {
    return json.output ?? (json.data && typeof json.data === "object" ? json.data.output : undefined)
  }
  return json
}

async function callServerRpc(Server, rpcId, method, input, options) {
  const response =
    options === undefined
      ? await Server.RpcAsync(rpcId, method, input)
      : await Server.RpcAsync(rpcId, method, input, options)
  return unwrapRpcResponse(response)
}

async function callRpc(Server, method, input) {
  return callServerRpc(Server, RPC_ID, method, input)
}

module.exports = {
  RPC_ID,
  rpcErrorMessage,
  unwrapRpcResponse,
  callRpc,
  callServerRpc,
}
