"use strict"

const ui = require("@opencode/ui")
const copy = require("./copy")

// Native-style pre-install confirmation for marketplace plugins.
function render(props, actions) {
  const data = props && props.data && typeof props.data === "object" ? props.data : {}
  const normalized = (value) => (typeof value === "string" ? value.trim() : "")
  const raw = (value) => (typeof value === "string" ? value : "")
  const title = normalized(data.title) || normalized(data.name) || "plugin"
  const version = normalized(data.version)
  const description = normalized(data.description) || copy.noDescription
  const source = raw(data.source)
  const marketplace = normalized(data.marketplace)
  const marketplaceInput = normalized(data.marketplaceInput)
  const marketplaceLine = [marketplace, marketplaceInput]
    .filter((part) => part !== "")
    .join(" · ")
  const seenCapabilities = new Set()
  const capabilities = Array.isArray(data.capabilities)
    ? data.capabilities
        .filter((capability) => typeof capability === "string" && capability.trim() !== "")
        .map((capability) => capability.trim())
        .filter((capability) => {
          if (seenCapabilities.has(capability)) return false
          seenCapabilities.add(capability)
          return true
        })
    : []
  const hasCapabilities = capabilities.length > 0

  const cancel = () => {
    if (actions && typeof actions.cancelInstall === "function") actions.cancelInstall()
  }
  const confirm = () => {
    if (actions && typeof actions.confirmInstall === "function") actions.confirmInstall()
  }

  const sourceChildren = [
    ui.row(
      {
        key: "install-dialog-source-row",
        w: "full",
        gap: 12,
        align: "start",
        wrap: true,
      },
      [
        ui.text(copy.installDialogSourceLabel, {
          key: "install-dialog-source-label",
          size: 13,
          weight: "semibold",
          lineHeight: 20,
          color: "text-strong",
        }),
        ui.text(`${copy.installDialogPackagePrefix}${source}`, {
          key: "install-dialog-source-value",
          size: 13,
          lineHeight: 20,
          color: "text-base",
          wrap: true,
          selectable: true,
          grow: 1,
          minW: 0,
        }),
      ],
    ),
  ]
  if (marketplaceLine !== "") {
    sourceChildren.push(
      ui.text(`${copy.installDialogMarketplaceLabel}${marketplaceLine}`, {
        key: "install-dialog-marketplace",
        size: 12,
        lineHeight: 18,
        color: "text-weak",
        wrap: true,
        selectable: true,
      }),
    )
  }

  const sourceCard = ui.col(
    {
      key: "install-dialog-source-card",
      w: "full",
      gap: 6,
      px: 14,
      py: 12,
      fill: "surface-1",
      border: "border-weak",
      borderWidth: 0.5,
      radius: 8,
    },
    sourceChildren,
  )

  const capabilityChildren = [
    ui.row(
      {
        key: "install-dialog-capabilities-header",
        w: "full",
        gap: 8,
        align: "center",
        wrap: true,
      },
      [
        ui.text(copy.installDialogCapabilitiesTitle, {
          key: "install-dialog-capabilities-title",
          size: 14,
          weight: "semibold",
          lineHeight: 20,
          color: "text-strong",
          grow: 1,
        }),
        ui.badge({
          key: "install-dialog-capabilities-badge",
          text: hasCapabilities
            ? String(capabilities.length)
            : copy.installDialogCapabilitiesBadge,
          variant: "neutral",
          ...(hasCapabilities ? { mono: true } : {}),
        }),
      ],
    ),
  ]
  if (hasCapabilities) {
    for (const capability of capabilities) {
      capabilityChildren.push(
        ui.row(
          {
            key: `install-dialog-capability:${capability}`,
            w: "full",
            gap: 8,
            align: "center",
            wrap: true,
          },
          [
            ui.text("•", {
              key: `install-dialog-capability-bullet:${capability}`,
              size: 14,
              lineHeight: 20,
              color: "accent",
            }),
            ui.text(copy.capabilityLabel(capability), {
              key: `install-dialog-capability-label:${capability}`,
              size: 13,
              lineHeight: 20,
              color: "text-base",
              grow: 1,
              minW: 0,
              wrap: true,
            }),
            ui.badge({
              key: `install-dialog-capability-badge:${capability}`,
              text: capability,
              variant: "neutral",
              mono: true,
            }),
          ],
        ),
      )
    }
    capabilityChildren.push(
      ui.text(copy.installDialogCapabilitiesFootnote, {
        key: "install-dialog-capabilities-footnote",
        size: 11,
        lineHeight: 16,
        color: "text-weak",
        wrap: true,
      }),
    )
  } else {
    capabilityChildren.push(
      ui.text(copy.installDialogCapabilitiesNote, {
        key: "install-dialog-capabilities-note",
        size: 12,
        lineHeight: 18,
        color: "text-base",
        wrap: true,
      }),
    )
  }

  const capabilitiesCard = ui.col(
    {
      key: "install-dialog-capabilities-card",
      w: "full",
      gap: 8,
      px: 14,
      py: 12,
      fill: "surface-1",
      border: "border-weak",
      borderWidth: 0.5,
      radius: 8,
    },
    capabilityChildren,
  )

  const footer = ui.row(
    { key: "install-dialog-actions", w: "full", justify: "end", gap: 8, pt: 4 },
    [
      ui.button({
        key: "install-dialog-cancel",
        text: copy.installDialogNotNow,
        variant: "neutral",
        onPress: cancel,
      }),
      ui.button({
        key: "install-dialog-confirm",
        text: copy.installConfirm,
        variant: "primary",
        onPress: confirm,
      }),
    ],
  )

  return ui.col(
    { key: "install-plugin-dialog", w: "full", gap: 0, fill: "bg-base" },
    [
      ui.dialogHeader({
        key: "install-dialog-header",
        title: copy.installDialogHeading(title),
        badge: copy.installDialogBadge,
        closeLabel: copy.installDialogClose,
      }),
      ui.col(
        {
          key: "install-dialog-body",
          w: "full",
          px: 20,
          pt: 4,
          pb: 20,
          gap: 12,
        },
        [
          ui.text(copy.installDialogIntro(title, version, hasCapabilities), {
            key: "install-dialog-intro",
            size: 14,
            lineHeight: 22,
            color: "text-strong",
            wrap: true,
          }),
          ui.text(description, {
            key: "install-dialog-description",
            size: 13,
            lineHeight: 20,
            color: "text-base",
            wrap: true,
          }),
          sourceCard,
          capabilitiesCard,
          ui.text(copy.installWarning, {
            key: "install-dialog-warning",
            size: 12,
            lineHeight: 18,
            color: "text-weak",
            wrap: true,
          }),
          footer,
        ],
      ),
    ],
  )
}

module.exports = { render }
