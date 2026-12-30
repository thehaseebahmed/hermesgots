/**
 * The app's widget wire parser and check-report parser stay aligned with the host's bounds and
 * screenshot format so out-of-range wire values and widget shots never diverge between host and UI.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  WIDGET_CREATE_PROMPT,
  WIDGET_REFRESH_OPTIONS,
  clampWidgetRefresh,
  formatWidgetRefresh,
  formatWidgetSize,
  formatWidgetSizes,
  widgetMetaOf,
} from "../src/lib/canvas-widget.ts"
import { buildPinWidgetPayload, canPinCanvasWidget } from "../src/lib/canvas-widget-native.ts"
import {
  CHECK_CLOSING,
  CHECK_NO_TESTS,
  CHECK_OPENING,
  CHECK_SHOTS,
  checkReportOf,
} from "../src/lib/check-report.ts"

test("formatWidgetSize and formatWidgetSizes use multiplication signs", () => {
  assert.equal(formatWidgetSize("2x2"), "2×2")
  assert.equal(formatWidgetSize("4x2"), "4×2")
  assert.equal(formatWidgetSize("4x4"), "4×4")
  assert.equal(formatWidgetSizes(["2x2", "4x2", "4x4"]), "2×2, 4×2, 4×4")
})

test("formatWidgetRefresh labels standard, manual, and custom intervals", () => {
  assert.equal(formatWidgetRefresh(0), "Manual only")
  assert.equal(formatWidgetRefresh(15), "Every 15 minutes")
  assert.equal(formatWidgetRefresh(30), "Every 30 minutes")
  assert.equal(formatWidgetRefresh(60), "Every hour")
  assert.equal(formatWidgetRefresh(360), "Every 6 hours")
  assert.equal(formatWidgetRefresh(120), "Every 2 hours")
  assert.equal(formatWidgetRefresh(45), "Every 45 minutes")
  assert.equal(WIDGET_REFRESH_OPTIONS.length, 5)
})

test("clampWidgetRefresh enforces manual (0) and [15, 1440] bounds", () => {
  assert.equal(clampWidgetRefresh(0), 0)
  assert.equal(clampWidgetRefresh(-10), 0)
  assert.equal(clampWidgetRefresh(5), 15)
  assert.equal(clampWidgetRefresh(45), 45)
  assert.equal(clampWidgetRefresh(5000), 1440)
  assert.equal(clampWidgetRefresh(Number.NaN), 30)
})

test("widgetMetaOf parses host wire metadata matching host normalize_widget_meta defaults", () => {
  assert.equal(widgetMetaOf(null), undefined)
  assert.equal(widgetMetaOf("bad"), undefined)
  assert.deepEqual(
    widgetMetaOf({ sizes: ["2x2", "4x2", "2x2", "bogus"], default_size: "2x2", refresh_minutes: 60 }),
    { sizes: ["2x2", "4x2"], defaultSize: "2x2", refreshMinutes: 60 },
  )
  assert.deepEqual(widgetMetaOf({ sizes: ["4x4"], default_size: "2x2", refresh_minutes: 5 }), {
    sizes: ["4x4"],
    defaultSize: "4x4",
    refreshMinutes: 30,
  })
  assert.deepEqual(widgetMetaOf({}), {
    sizes: ["2x2", "4x2", "4x4"],
    defaultSize: "4x2",
    refreshMinutes: 30,
  })
  assert.ok(WIDGET_CREATE_PROMPT.length > 0)
})

test("checkReportOf parses widget screenshots beside page screenshots", () => {
  const reportText = [
    CHECK_OPENING,
    "",
    CHECK_NO_TESTS,
    "",
    CHECK_SHOTS,
    "- 390px, light: /tmp/390-light.png",
    "- 768px, dark: /tmp/768-dark.png",
    "- widget 4x2, light: /tmp/widget-4x2-light.png",
    "- widget 4x2, dark: /tmp/widget-4x2-dark.png",
    "",
    CHECK_CLOSING,
  ].join("\n")

  const parsed = checkReportOf(reportText)
  assert.ok(parsed)
  assert.deepEqual(parsed.shots, [
    { path: "/tmp/390-light.png", label: "390 · light" },
    { path: "/tmp/768-dark.png", label: "768 · dark" },
    { path: "/tmp/widget-4x2-light.png", label: "widget 4x2 · light" },
    { path: "/tmp/widget-4x2-dark.png", label: "widget 4x2 · dark" },
  ])
})

test("canPinCanvasWidget is false outside Android native and buildPinWidgetPayload resolves pluginRoot", () => {
  assert.equal(canPinCanvasWidget(), false)
  const payload = buildPinWidgetPayload(
    { id: "bot-work", baseUrl: "https://hermes.example/p/work/v1", apiKey: "tok-123" },
    {
      id: "cv-1",
      title: "  Daily Habits  ",
      widget: { sizes: ["2x2", "4x2"], defaultSize: "4x2", refreshMinutes: 5 },
    },
    { size: "2x2", previewPng: "data:image/png;base64,AAA", previewMode: "dark" },
  )
  assert.deepEqual(payload, {
    canvasId: "cv-1",
    botId: "bot-work",
    title: "Daily Habits",
    botRoot: "https://hermes.example/api/plugins/gots/p/work",
    apiKey: "tok-123",
    size: "2x2",
    sizes: ["2x2", "4x2"],
    refreshMinutes: 15,
    previewPng: "data:image/png;base64,AAA",
    previewMode: "dark",
  })
})

test("buildWidgetCatalogPayload mirrors only active widget-capable canvases", async () => {
  const { buildWidgetCatalogPayload } = await import("../src/lib/canvas-widget-native.ts")
  const catalog = buildWidgetCatalogPayload(
    { id: "bot-work", name: "  Work Bot ", baseUrl: "https://hermes.example/p/work/v1", apiKey: "tok" },
    [
      {
        id: "cv-active",
        title: "  Habits  ",
        archived: false,
        widget: { sizes: ["2x2", "4x2"], defaultSize: "4x2", refreshMinutes: 5 },
      },
      {
        id: "cv-archived",
        title: "Old",
        archived: true,
        widget: { sizes: ["2x2"], defaultSize: "2x2", refreshMinutes: 30 },
      },
      {
        id: "cv-plain",
        title: "No Widget",
        archived: false,
      },
    ],
  )
  assert.deepEqual(catalog, {
    botId: "bot-work",
    botName: "Work Bot",
    botRoot: "https://hermes.example/api/plugins/gots/p/work",
    apiKey: "tok",
    canvases: [
      {
        canvasId: "cv-active",
        title: "Habits",
        defaultSize: "4x2",
        sizes: ["2x2", "4x2"],
        refreshMinutes: 15,
      },
    ],
  })
})
