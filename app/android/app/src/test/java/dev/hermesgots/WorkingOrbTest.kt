package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.sqrt

class WorkingOrbTest {

    @Test
    fun theOrbLaysItsDotsOnAFibonacciSphere() {
        val points = WorkingOrb.points(40)
        assertEquals(40, points.size)
        for (point in points) {
            val length = sqrt(point[0] * point[0] + point[1] * point[1] + point[2] * point[2])
            assertEquals(1f, length, 0.0001f)
        }
        assertTrue("the spiral runs north to south", points.first()[1] > points.last()[1])
        assertTrue("the spiral is built once and reused", points === WorkingOrb.points(40))
        assertEquals(152, WorkingOrb.dotCount(38f))
        assertEquals(8, WorkingOrb.dotCount(1f))
    }

    @Test
    fun everyDotStaysInItsBoxWithAReadingRadiusAndOpacity() {
        val dots = WorkingOrb.dots(38f, 400L)
        assertEquals(152, dots.size)
        for (dot in dots) {
            assertTrue(dot.x in 0f..38f)
            assertTrue(dot.y in 0f..38f)
            assertTrue("dot radius ${dot.r}", dot.r > 0f)
            assertTrue("dot opacity ${dot.a}", dot.a in 0f..1f)
        }
        assertTrue(WorkingOrb.dots(0f, 0L).isEmpty())
    }

    @Test
    fun theSphereTurnsAndTheSweepLightsTheDotsItPasses() {
        val start = WorkingOrb.dots(38f, 0L)
        val later = WorkingOrb.dots(38f, 500L)
        assertTrue(
            "the sphere turns",
            start.indices.any { abs(start[it].x - later[it].x) > 0.01f || abs(start[it].y - later[it].y) > 0.01f },
        )
        fun glow(elapsed: Long) = WorkingOrb.dots(38f, elapsed).maxOf { it.r * it.a }
        // During the 1.2 s sweep the lit ring swells and brightens dots; after it, over the 0.5 s
        // tail, the ring is gone and only the sphere's own front dots stand.
        assertNotEquals(glow(300L), glow(1500L))
        assertTrue("the sweep lights the ring it passes", glow(300L) > glow(1500L))
    }
}
