package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/**
 * The shapes the pass writes, read from `bench/smart_cleanup/pass_cases.txt`, which is the same file
 * `python3 -m bench.smart_cleanup --self-check` reads. One list of cases, checked on the phone's tier
 * and in the bench, so the Kotlin pass and its Python mirror cannot drift from each other unseen.
 *
 * Each case is settled with the prepared words as its reply, which is a model that changed nothing,
 * so every assertion is the pass's own rule and no model's choice.
 */
class SmartPassTest {

    private fun tidied(said: String): String {
        val prepared = SmartPass.prepare(said)
        return SmartPass.settle(said, prepared, prepared.text)
    }

    /** Every case above the working directory, so the module and the repository root both find it. */
    private fun cases(): List<Pair<String, String>> {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            val file = File(dir, "bench/smart_cleanup/pass_cases.txt")
            if (file.isFile) {
                val cases =
                    file.readLines()
                        .filter { it.isNotBlank() && !it.trimStart().startsWith("#") }
                        .map { line ->
                            val fields = line.split("\t")
                            assertEquals(
                                "a case is a said and a tidied field: $line",
                                2,
                                fields.size,
                            )
                            fields[0].replace("\\n", "\n") to fields[1].replace("\\n", "\n")
                        }
                if (cases.isEmpty()) throw AssertionError("$file holds no cases")
                return cases
            }
            dir = dir.parentFile
        }
        throw AssertionError(
            "no bench/smart_cleanup/pass_cases.txt above ${System.getProperty("user.dir")}",
        )
    }

    @Test
    fun writesTheShapesTheBenchStates() {
        for ((said, wanted) in cases()) {
            assertEquals(said, wanted, tidied(said))
        }
    }

    @Test
    fun aListWithoutTwoItemsStaysProse() {
        assertEquals("Grocery list. Milk.", SmartPass.prepare("Grocery list. Milk.").text)
    }
}
