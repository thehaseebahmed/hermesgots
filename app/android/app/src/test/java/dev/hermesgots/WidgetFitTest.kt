package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetFitTest {
    @Test
    fun portraitIsMinWidthByMaxHeight() {
        val cell = WidgetFit.pick(minW = 340, minH = 180, maxW = 420, maxH = 240, portrait = true, density = 2.75f)!!
        assertEquals(340, cell.widthDp)
        assertEquals(240, cell.heightDp)
    }

    @Test
    fun landscapeIsMaxWidthByMinHeight() {
        val cell = WidgetFit.pick(minW = 340, minH = 180, maxW = 420, maxH = 240, portrait = false, density = 2f)!!
        assertEquals(420, cell.widthDp)
        assertEquals(180, cell.heightDp)
    }

    @Test
    fun aSizeClassStandsInForALauncherThatNamedNoCell() {
        val cell = WidgetFit.ofSizeClass("4x2", 3f)
        assertEquals(356, cell.widthDp)
        assertEquals(170, cell.heightDp)
        assertEquals(170, WidgetFit.ofSizeClass("2x2", 3f).widthDp)
    }

    @Test
    fun noCellWithoutALauncherSize() {
        assertNull(WidgetFit.pick(0, 0, 0, 0, portrait = true, density = 3f))
    }

    @Test
    fun scaleStepsInQuartersAndKeepsTheBitmapUnderTheEdge() {
        val phone = WidgetFit.pick(360, 360, 360, 360, portrait = true, density = 2.625f)!!
        assertEquals(2.5f, phone.density)
        val tablet = WidgetFit.pick(800, 800, 800, 800, portrait = true, density = 3f)!!
        assertTrue(maxOf(tablet.widthPx, tablet.heightPx) <= WidgetFit.MAX_EDGE_PX)
    }

    @Test
    fun nearlyEqualCellsShareOnePictureAndAtMostTwoAreKept() {
        val portrait = WidgetFit.Cell(340, 412, 2.75f)
        val same = WidgetFit.Cell(341, 411, 2.75f)
        val landscape = WidgetFit.Cell(620, 180, 2.25f)
        val other = WidgetFit.Cell(500, 300, 2.5f)
        assertEquals(listOf(portrait, landscape), WidgetFit.distinct(listOf(portrait, same, landscape, other)))
    }
}
