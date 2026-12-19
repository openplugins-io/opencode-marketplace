"use strict"

function entriesFromPayload(payload) {
  let root = payload
  if (
    root &&
    typeof root === "object" &&
    !Array.isArray(root) &&
    typeof root.ok === "boolean" &&
    "json" in root
  ) {
    if (root.ok !== true) return []
    root = root.json
  }
  if (Array.isArray(root)) return root
  if (root && typeof root === "object" && Array.isArray(root.data)) return root.data
  return []
}

function extractInstalledSpecs(payload) {
  const entries = entriesFromPayload(payload)
  const specs = []
  const seen = new Set()
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || entry.type !== "document") continue
    const info = entry.info
    if (!info || typeof info !== "object" || !Array.isArray(info.plugins)) continue
    for (const item of info.plugins) {
      let spec
      if (typeof item === "string") spec = item.trim()
      else if (item && typeof item === "object" && typeof item.package === "string") {
        spec = item.package.trim()
      }
      if (!spec || seen.has(spec)) continue
      seen.add(spec)
      specs.push(spec)
    }
  }
  return specs
}

module.exports = {
  extractInstalledSpecs,
}
