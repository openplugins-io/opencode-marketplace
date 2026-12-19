"use strict"

const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]*$/

function normalizeFields(configuration) {
  if (
    !configuration ||
    typeof configuration !== "object" ||
    !Array.isArray(configuration.fields)
  ) {
    return []
  }
  const seen = new Set()
  const fields = []
  for (const raw of configuration.fields) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue
    const { name, label, description, type, required } = raw
    if (
      typeof name !== "string" ||
      name.length > 64 ||
      !FIELD_NAME.test(name) ||
      seen.has(name)
    ) {
      continue
    }
    if (typeof label !== "string" || label.trim() === "" || label.length > 80) continue
    if (
      description !== undefined &&
      (typeof description !== "string" || description.length > 280)
    ) {
      continue
    }
    if (type !== "secret" && type !== "text") continue
    if (required !== undefined && typeof required !== "boolean") continue
    seen.add(name)
    const field = { name, label, type, required: required === true }
    if (description !== undefined) field.description = description
    fields.push(field)
  }
  return fields
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

function parseStatus(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const { configured, editable, saved, values, missing, note } = value
  if (typeof configured !== "boolean" || typeof editable !== "boolean") return null
  if (!isStringArray(saved) || !isStringArray(missing) || typeof note !== "string") {
    return null
  }
  if (!values || typeof values !== "object" || Array.isArray(values)) return null
  const cleanValues = {}
  for (const key of Object.keys(values)) {
    if (typeof values[key] !== "string") return null
    cleanValues[key] = values[key]
  }
  return {
    configured,
    editable,
    saved: [...saved],
    values: cleanValues,
    missing: [...missing],
    note,
  }
}

function missingRequired(fields, status, draftValues) {
  const draft = draftValues && typeof draftValues === "object" ? draftValues : {}
  for (const field of fields) {
    if (!field.required) continue
    if (status.saved.includes(field.name)) continue
    if (!status.missing.includes(field.name)) continue
    const value = draft[field.name]
    if (typeof value !== "string" || value.trim() === "") {
      return `Enter ${field.label}.`
    }
  }
  return null
}

function buildValues(fields, status, draftValues) {
  const draft = draftValues && typeof draftValues === "object" ? draftValues : {}
  const values = {}
  for (const field of fields) {
    const raw = draft[field.name]
    const text = typeof raw === "string" ? raw.trim() : ""
    if (field.type === "secret") {
      if (text !== "") values[field.name] = text
      continue
    }
    if (text !== "") values[field.name] = text
    else if (status.saved.includes(field.name)) values[field.name] = ""
  }
  return values
}

module.exports = {
  normalizeFields,
  parseStatus,
  missingRequired,
  buildValues,
}
