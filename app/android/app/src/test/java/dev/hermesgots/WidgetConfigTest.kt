package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WidgetConfigTest {

    @Test
    fun sizeClassForDpMapsSmallWideAndLargeDimensions() {
        assertEquals(WidgetRules.SIZE_2X2, WidgetRules.sizeClassForDp(110, 110))
        assertEquals(WidgetRules.SIZE_2X2, WidgetRules.sizeClassForDp(180, 170))
        assertEquals(WidgetRules.SIZE_4X2, WidgetRules.sizeClassForDp(250, 110))
        assertEquals(WidgetRules.SIZE_4X2, WidgetRules.sizeClassForDp(320, 180))
        assertEquals(WidgetRules.SIZE_4X4, WidgetRules.sizeClassForDp(250, 240))
        assertEquals(WidgetRules.SIZE_4X4, WidgetRules.sizeClassForDp(360, 360))
        assertEquals(WidgetRules.DEFAULT_SIZE, WidgetRules.sizeClassForDp(0, 0))
    }

    @Test
    fun clampSizeClassRestrictsResizesToDeclaredWidgetSizes() {
        assertEquals("4x2", WidgetRules.clampSizeClass("4x4", listOf("2x2", "4x2")))
        assertEquals("2x2", WidgetRules.clampSizeClass("2x2", listOf("2x2", "4x2")))
        assertEquals("4x4", WidgetRules.clampSizeClass("2x2", listOf("4x4")))
    }

    @Test
    fun clampRefreshMinutesAllowsManualZeroAndClampsPositiveRange() {
        assertEquals(0, WidgetRules.clampRefreshMinutes(0))
        assertEquals(0, WidgetRules.clampRefreshMinutes(-10))
        assertEquals(15, WidgetRules.clampRefreshMinutes(5))
        assertEquals(15, WidgetRules.clampRefreshMinutes(15))
        assertEquals(60, WidgetRules.clampRefreshMinutes(60))
        assertEquals(1440, WidgetRules.clampRefreshMinutes(1440))
        assertEquals(1440, WidgetRules.clampRefreshMinutes(9999))
    }

    @Test
    fun normalizeSizeClassFallsBackToDefault() {
        assertEquals("2x2", WidgetRules.normalizeSizeClass("2x2"))
        assertEquals("4x2", WidgetRules.normalizeSizeClass(" 4X2 "))
        assertEquals("4x4", WidgetRules.normalizeSizeClass("4x4"))
        assertEquals("4x2", WidgetRules.normalizeSizeClass("3x3"))
        assertEquals("4x2", WidgetRules.normalizeSizeClass(null))
    }

    @Test
    fun bindingSerializationRoundTripsAllFields() {
        val original = WidgetConfig.Binding(
            appWidgetId = 42,
            canvasId = "cv-habits",
            botId = "bot-1",
            title = "Daily Habits",
            botRoot = "https://hermes.example/api/plugins/gots",
            apiKey = "secret-token",
            sizeClass = "4x2",
            supportedSizes = listOf("2x2", "4x2"),
            refreshMinutes = 30,
            lastEtag = "\"abc123\"",
            lastMode = "dark",
            removed = false,
        )
        val encoded = WidgetConfig.serializeBinding(original)
        val decoded = WidgetConfig.parseBinding(encoded)
        assertEquals(original, decoded)
    }

    @Test
    fun parseBindingRejectsMalformedOrIncompleteJson() {
        assertNull(WidgetConfig.parseBinding(null))
        assertNull(WidgetConfig.parseBinding(""))
        assertNull(WidgetConfig.parseBinding("{not json"))
        assertNull(WidgetConfig.parseBinding("""{"appWidgetId": 1, "canvasId": ""}"""))
        assertNull(WidgetConfig.parseBinding("""{"appWidgetId": -1, "canvasId": "c1", "botRoot": "https://x"}"""))
    }

    @Test
    fun catalogSerializationRoundTripsEntries() {
        val entries = listOf(
            WidgetConfig.CatalogEntry(
                spec = WidgetConfig.Spec(
                    canvasId = "cv-habits",
                    botId = "bot-1",
                    title = "Daily Habits",
                    botRoot = "https://hermes.example/api/plugins/gots",
                    apiKey = "tok",
                    sizeClass = "4x2",
                    supportedSizes = listOf("2x2", "4x2"),
                    refreshMinutes = 30,
                ),
                botName = "Nova",
            ),
        )
        val encoded = WidgetConfig.serializeCatalog(entries)
        assertEquals(entries, WidgetConfig.parseCatalog(encoded))
    }

    @Test
    fun widgetRefreshCanvasIdParsesOnlyWidgetRefreshKind() {
        assertEquals(
            "cv-habits",
            Notice.widgetRefreshCanvasId(mapOf("kind" to "widget_refresh", "canvas_id" to "cv-habits")),
        )
        assertNull(Notice.widgetRefreshCanvasId(mapOf("kind" to "clear", "canvas_id" to "cv-habits")))
        assertNull(Notice.widgetRefreshCanvasId(mapOf("kind" to "widget_refresh", "canvas_id" to "")))
        assertNull(Notice.widgetRefreshCanvasId(mapOf("kind" to "widget_refresh", "canvas_id" to "bad id!")))
    }

    @Test
    fun parseSpecAppliesBotDefaultsWhenOmittedFromRow() {
        val row = org.json.JSONObject(
            """{"canvasId":"cv-1","title":"Habits","defaultSize":"2x2","sizes":["2x2","4x2"],"refreshMinutes":60}""",
        )
        val spec = WidgetConfig.parseSpec(
            row,
            defaultBotId = "bot-1",
            defaultBotRoot = "https://hermes.example/api/plugins/gots/",
            defaultApiKey = "secret",
        )
        assertEquals(
            WidgetConfig.Spec(
                canvasId = "cv-1",
                botId = "bot-1",
                title = "Habits",
                botRoot = "https://hermes.example/api/plugins/gots",
                apiKey = "secret",
                sizeClass = "2x2",
                supportedSizes = listOf("2x2", "4x2"),
                refreshMinutes = 60,
            ),
            spec,
        )
    }
}
