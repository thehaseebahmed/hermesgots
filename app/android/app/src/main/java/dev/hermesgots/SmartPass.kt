package dev.hermesgots

/**
 * The deterministic half of Smart cleanup, mirrored in Python (`bench/smart_cleanup/pipeline.py`).
 *
 * Directives and guards the local 0.8B model cannot do reliably are handled here: spoken punctuation,
 * new lines, bullet points, numbered lists, self-corrections, counted numbers, request prefixes and
 * loose model replies. The model still cleans ordinary dictation; this layer keeps the fixed shapes
 * fixed.
 *
 * A list becomes lines only when the speaker names one: "Grocery list", "make a list" or "bullet
 * point". A bare comma list in ordinary speech stays a sentence, because bulleting every one of them
 * turned prose into a list.
 *
 * `prepare` runs before the Smart model and `settle` after it. Coot keeps a list it is given and never
 * makes one from prose, and it writes a counted run back to words, so the shape goes in first and the
 * digits come out last.
 */
object SmartPass {

    /** The words a cleanup is about to send: a line break in them is a shape the pass wrote. */
    data class Prepared(val text: String)

    private val PUNCT: Map<String, String> =
        linkedMapOf(
            "question mark" to "?",
            "exclamation mark" to "!",
            "comma" to ",",
            "period" to ".",
            "colon" to ":",
            "semicolon" to ";",
        )

    private val ONES: Map<String, Int> =
        (
            "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen " +
                "fifteen sixteen seventeen eighteen nineteen"
            )
            .split(" ")
            .withIndex()
            .associate { (index, word) -> word to index }

    private val TENS: Map<String, Int> =
        "twenty thirty forty fifty sixty seventy eighty ninety"
            .split(" ")
            .withIndex()
            .associate { (index, word) -> word to (index + 2) * 10 }

    private val UNITS =
        setOf(
            "dollars", "dollar", "minutes", "minute", "hours", "hour", "days", "day", "weeks",
            "week", "months", "month", "years", "year", "items", "item", "people", "person",
        )

    private val FILLERS = setOf("um", "uh", "er", "erm", "ah")

    private val REQUEST_VERB =
        Regex(
            "^\\s*please\\s+(tell|remind|ask|email|message|text|call|send|book|buy|order)\\s+",
            RegexOption.IGNORE_CASE,
        )
    private val REQUEST_COMMAND =
        Regex(
            "^\\s*(summarize|translate|rewrite|explain|proofread|fix)\\s+this\\s*:?\\s*",
            RegexOption.IGNORE_CASE,
        )
    private val BULLET_DIRECTIVE = Regex("\\bbullet points?\\b", RegexOption.IGNORE_CASE)
    private val LIST_CUE = Regex("\\b(list|lists)\\b", RegexOption.IGNORE_CASE)
    private val NO_WAIT = Regex("\\bno[\\s,.;:!?\\-\u2013\u2014]*wait\\b", RegexOption.IGNORE_CASE)
    private val NEW_LINE = Regex("\\s*\\bnew line\\b[.,]?\\s*", RegexOption.IGNORE_CASE)

    /**
     * The word before or after a mark's name that makes it the thing talked about rather than a
     * command: "the notice period", "a trailing comma", "a new line of business".
     */
    private val NAMED_BEFORE =
        (
            "a an the this that these those each every another one no any some same new first last " +
                "second trailing leading extra double single oxford serial missing stray word notice " +
                "trial grace time long short whole exam rest colon"
            )
            .split(" ")
            .toSet()
    private val NAMED_AFTER =
        (
            "is was are were has had in of for with or and separated use mark marks screening " +
                "cancer colon"
            )
            .split(" ")
            .toSet()
    private val SPOKEN_WORD = Regex("[a-z0-9']+", RegexOption.IGNORE_CASE)

    /** A number said in more words than the pass can read is left to the model whole. */
    private val LONG_NUMBER =
        Regex("\\b(?:hundred|thousand|million|oh|point)\\b", RegexOption.IGNORE_CASE)

    /** "Use bullet points in the outline" asks about them; "bullet point milk" is one. */
    private val ABOUT_BULLETS =
        Regex(
            "\\b(?:a|the|use|with|in|into|as|for|of|no|about|two|three|four|five)\\s*$",
            RegexOption.IGNORE_CASE,
        )
    private val SENTENCE_END = Regex("[.!?]\\s+")

    /** "um" and its kin, with the comma that set them off; "uh-huh" is a word of its own. */
    private val HESITATION =
        Regex(
            "(^|[\\s,.!?;:])(?:(?:u+m+|u+h+m*|e+r+m+|hm+)(?:\\s*[,.;:]+\\s*|\\s+|(?=[!?])|$))+",
            RegexOption.IGNORE_CASE,
        )

    /**
     * A small word said twice in a row is a stumble, and so is a start said over: "I was, I was".
     * "really really" and "had had" are not on the list.
     */
    private val STUTTER =
        Regex(
            "(^|[^\\w'\u2019-])(?:" +
                "((?:i|we|you|he|she|they)(?:'[a-z]+|\\s+[a-z']+))(?:(?:\\s*,)?\\s+\\2)+|" +
                "(i|we|you|he|she|they|the|an|a)(?:(?:\\s*,)?\\s+\\3)+|" +
                "(of|and|my|your|our|if|but|by|to)(?:\\s+\\4)+)(?![\\w'\u2019-])",
            RegexOption.IGNORE_CASE,
        )
    private const val HEADING_WORDS = 5
    private const val ITEM_WORDS = 7

    /** A spoken correction between two items of a named list: the item after it replaces the one before. */
    private val CORRECTION =
        Regex("^(?:oh no|no wait|scratch that|i mean|actually|sorry)[.!,]?$", RegexOption.IGNORE_CASE)
    private val ORDINAL_WORD = "(?:" + (ONES.keys + TENS.keys).joinToString("|") + ")"
    private val ORDINAL = Regex("\\bnumber\\s+($ORDINAL_WORD)\\b", RegexOption.IGNORE_CASE)
    private val COUNTED = Regex(
        "\\b$ORDINAL_WORD\\b(?:\\s*(?:,|and)\\s*\\b$ORDINAL_WORD\\b)+",
        RegexOption.IGNORE_CASE,
    )
    private val NUMBERED_LINE = Regex("^\\d+[.)]\\s+")
    private val SENTENCE = Regex("[^.!?]+[.!?]*")
    private val FILENAME = Regex("^[\\w./-]*[./][\\w./-]*$")

    private fun sentences(text: String): List<String> =
        SENTENCE.findAll(text).map { it.value }.filter { it.isNotBlank() }.toList()

    private fun spoken(sentence: String): String = sentence.trim().trim(',', '.', ';', ':')

    /**
     * Three or more counted numbers read as digits: "one, two, three" reads "1, 2, 3". Two are a
     * pair, not a count: "pages one and three" keeps its words.
     */
    private fun countedRun(text: String): String =
        COUNTED.replace(text) { match ->
            val found = match.value.split(Regex(",|\\band\\b")).map { it.trim() }
            val numbers = found.map { ONES[it.lowercase()] }
            if (numbers.size < 3 || numbers.any { it == null }) {
                match.value
            } else {
                numbers.joinToString(", ") { it.toString() }
            }
        }

    private fun numberWords(text: String): String {
        val words = text.split(" ").filter { it.isNotEmpty() }
        val out = mutableListOf<String>()
        var index = 0
        while (index < words.size) {
            val raw = words[index]
            val word = raw.lowercase().replace(Regex("[^a-z]"), "")
            val next = words.getOrNull(index + 1)?.lowercase()?.replace(Regex("[^a-z]"), "") ?: ""
            val ones = ONES[word]
            val tens = TENS[word]
            if (tens != null && ONES[next] != null && ONES[next]!! < 10) {
                out.add((tens + ONES[next]!!).toString())
                index += 2
                continue
            }
            if (ones != null && ones in 1..12 && TENS[next] != null) {
                out.add("$ones:${TENS[next]}")
                index += 2
                continue
            }
            if (tens != null) {
                out.add(tens.toString())
                index += 1
                continue
            }
            if (ones != null && ones in 1..19 && UNITS.contains(next)) {
                out.add(ones.toString())
                index += 1
                continue
            }
            out.add(raw)
            index += 1
        }
        return out.joinToString(" ")
    }

    /** The items a named list says, with a correction dropping the item it replaces. */
    private fun items(text: String): List<String> {
        val said = mutableListOf<String>()
        for (sentence in sentences(text)) {
            val line = spoken(sentence)
            if (line.isBlank()) continue
            if (CORRECTION.matches(line)) {
                said.add(REPLACED)
                continue
            }
            for (part in line.split(Regex(",|\\band\\b"))) {
                var item = part.trim().trim(',', '.', ';', ':')
                while (item.isNotEmpty() && FILLERS.contains(item.split(" ").first().lowercase())) {
                    item = item.split(" ", limit = 2).getOrElse(1) { "" }.trim()
                }
                if (item.isNotEmpty()) said.add(item)
            }
        }
        val listed = mutableListOf<String>()
        var replaced = false
        for (item in said) {
            if (item == REPLACED) {
                replaced = true
                continue
            }
            if (replaced && listed.isNotEmpty()) listed[listed.size - 1] = item else listed.add(item)
            replaced = false
        }
        return listed
    }

    private const val REPLACED = "\u0000"

    /** A list the speaker numbers: "Number one. Do this. Number two. Do that." reads "1. …". */
    private fun numberedList(text: String): String? {
        val lines = mutableListOf<String>()
        var current: String? = null
        for (sentence in sentences(text)) {
            val line = sentence.trim()
            if (line.isBlank()) continue
            val found = ORDINAL.find(line)
            if (found != null) {
                current?.let { lines.add(it.trim(',', '.', ';', ':')) }
                val word = found.groupValues[1].lowercase()
                val number = ONES[word] ?: TENS[word]
                val rest = line.substring(found.range.last + 1).trim(',', '.', ';', ':')
                current = if (rest.isNotEmpty()) "$number. $rest" else "$number."
                continue
            }
            if (current == null) return null
            current = "$current $line".trim()
        }
        current?.let { lines.add(it.trim(',', '.', ';', ':')) }
        if (lines.size < 2) return null
        return lines.joinToString("\n")
    }

    /** A list the speaker names: "Grocery list. Apples, mangoes." reads a heading and one item a line. */
    private fun namedList(text: String): String? {
        val said = sentences(text).map { it.trim() }.filter { it.isNotEmpty() }
        if (said.size < 2) return null
        val heading = spoken(said[0])
        // A sentence that happens to hold "list" is not a heading, nor is a sentence after it an item.
        if (wordsIn(heading) > HEADING_WORDS) return null
        if (!LIST_CUE.containsMatchIn(heading)) return null
        if (heading.lowercase().startsWith("make") ||
            heading.lowercase().startsWith("create") ||
            heading.lowercase().startsWith("write")
        ) {
            return null
        }
        val listed = items(said.drop(1).joinToString(" "))
        if (listed.size < 2 || listed.any { wordsIn(it) > ITEM_WORDS }) return null
        return heading + ":\n" + listed.joinToString("\n") { "- $it" }
    }

    private fun wordsIn(text: String): Int = text.split(" ").count { it.isNotEmpty() }

    /** Whether a mark's name is spoken to be typed, not talked about: "a comma" is talked about. */
    private fun isCommand(text: String, match: MatchResult): Boolean {
        val before = SPOKEN_WORD.findAll(text.substring(0, match.range.first)).lastOrNull()
        if (before != null && NAMED_BEFORE.contains(before.value.lowercase())) return false
        val rest = text.substring(match.range.last + 1)
        val after = SPOKEN_WORD.find(rest)?.takeIf { it.range.first == 0 }
        return after == null || !NAMED_AFTER.contains(after.value.lowercase())
    }

    private fun punctuate(words: String): String {
        var text = words
        for ((name, symbol) in PUNCT.entries.sortedByDescending { it.key.length }) {
            val pattern =
                Regex("\\s*\\b" + name.replace(" ", "\\s+") + "\\b[.,]?\\s*", RegexOption.IGNORE_CASE)
            val said = text
            text = pattern.replace(said) { match ->
                // "Period" is nearly always the noun, so it is a mark only where it ends the take.
                val ends = match.range.last == said.length - 1
                if (!isCommand(said, match) || (name == "period" && !ends)) match.value else "$symbol "
            }
        }
        text = text.replace(Regex("[ ]+"), " ").trim()
        return text.replace(Regex("\\s+([,.;:!?])"), "$1").trim()
    }

    /** "new line" said as a command; at the head of a take there is no line for it to break. */
    private fun breakLines(text: String): String =
        NEW_LINE.replace(text) { match ->
            if (match.range.first > 0 && isCommand(text, match)) "\n" else match.value
        }.trim()

    /**
     * "send it to Maya no wait send it to Tom" reads "send it to Tom".
     *
     * Only a correction that starts its sentence over is certain enough for a rule, and it replaces
     * that one sentence. Any other is the model's to read, with everything said before it still there.
     */
    private fun restate(words: String): String {
        var text = words
        var at = 0
        while (true) {
            val found = NO_WAIT.find(text, at) ?: return text
            val before = text.substring(0, found.range.first).trimEnd(*AROUND)
            val after = text.substring(found.range.last + 1).trimStart(*AROUND)
            val cut = SENTENCE_END.findAll(before).lastOrNull()?.let { it.range.last + 1 } ?: 0
            val old = SPOKEN_WORD.find(before.substring(cut))?.value
            val new = SPOKEN_WORD.find(after)?.value
            if (old != null && new != null && old.equals(new, ignoreCase = true)) {
                // The sentence keeps the capital it opened with.
                text = before.substring(0, cut) + if (old[0].isUpperCase()) capitalize(after) else after
                at = cut
            } else {
                at = found.range.last + 1
            }
        }
    }

    /** The words without "um", "uh" and a small word stumbled over: certain enough for a rule. */
    private fun smooth(words: String): String {
        val text =
            HESITATION.replace(words) { it.groupValues[1] + " " }
                .split(Regex("\\s+")).filter { it.isNotEmpty() }.joinToString(" ")
                .replace(Regex("[\\s,]+([.!?;:])"), "$1")
                .replace(Regex("\\s+,"), ",")
        return STUTTER.replace(text) { match ->
            val word = match.groupValues.drop(2).first { it.isNotEmpty() }
            // "A A" is spelled out, not stumbled over.
            if (word == "A") match.value else match.groupValues[1] + word
        }
    }

    private val AROUND = charArrayOf(' ', ',', '.', ';', ':', '-')

    private fun bulleted(text: String): String? {
        val marks = BULLET_DIRECTIVE.findAll(text).toList()
        if (marks.isEmpty()) return null
        if (marks.any { ABOUT_BULLETS.containsMatchIn(text.substring(0, it.range.first)) }) return null
        val parts = BULLET_DIRECTIVE.split(text)
        var prefix = parts.first().trim(' ', ':', ',', '.')
        if (Regex("(?i)(make|create|give me|write)\\s+a\\s+list").matches(prefix)) prefix = ""
        val listed = parts.drop(1).map { it.trim(' ', ',', '.') }.filter { it.isNotEmpty() }
        if (listed.isEmpty()) return null
        val body = listed.joinToString("\n") { "- $it" }
        return if (prefix.isNotEmpty()) "$prefix\n$body" else body
    }

    fun prepare(said: String): Prepared {
        val original = said.split(Regex("\\s+")).filter { it.isNotEmpty() }.joinToString(" ")
        (numberedList(original) ?: bulleted(original) ?: namedList(original))?.let { return Prepared(it) }
        var text = breakLines(punctuate(restate(smooth(original).ifEmpty { original })))
        if (!LONG_NUMBER.containsMatchIn(text)) {
            text = text.split("\n").joinToString("\n") { numberWords(it) }
        }
        return Prepared(text)
    }

    /** The model's reply as the pass accepts it, or null when it is not this take's own words. */
    private fun sane(prepared: String, reply: String): String? {
        val expected =
            prepared.split("\n").map { it.trim().replace(Regex("\\s+"), " ") }.filter { it.isNotEmpty() }
        val got =
            reply.trim().replace("\r\n", "\n").split("\n")
                .map { it.trim().replace(Regex("\\s+"), " ") }
                .filter { it.isNotEmpty() }
                .filter { it.replace(Regex("[-*\u2022\\s]"), "").isNotEmpty() }
        if (got.size != expected.size) return null
        if (got.size != got.toSet().size) return null
        for ((want, have) in expected.zip(got)) {
            if (want.startsWith("- ") && !have.startsWith("- ")) return null
            if (!want.startsWith("- ") && have.startsWith("- ")) return null
            if (NUMBERED_LINE.containsMatchIn(want) && !NUMBERED_LINE.containsMatchIn(have)) return null
            val wantWords = Regex("[a-z0-9]+").findAll(want.lowercase()).map { it.value }.toSet()
            val haveWords = Regex("[a-z0-9]+").findAll(have.lowercase()).map { it.value }.toSet()
            if (wantWords.isNotEmpty() && haveWords.isNotEmpty() && wantWords.intersect(haveWords).isEmpty()) {
                return null
            }
        }
        return got.joinToString("\n")
    }

    private fun capitalize(line: String): String {
        val at = line.indexOfFirst { it.isLetter() }
        if (at < 0) return line
        return line.substring(0, at) + line[at].uppercaseChar() + line.substring(at + 1)
    }

    /** A line's first letter in capitals, and a list item's too: "mangoes" reads "Mangoes". */
    private fun head(line: String): String {
        if (!line.startsWith("- ")) return capitalize(line)
        val item = line.substring(2)
        val first = item.split(" ").firstOrNull().orEmpty()
        if (FILENAME.matches(first) || (first.isNotEmpty() && first == first.uppercase())) return line
        return "- " + capitalize(item)
    }

    fun settle(said: String, prepared: Prepared, reply: String): String {
        // Only lines the pass wrote are held to their shape: a model may break prose into lines itself.
        val chosen =
            if (prepared.text.contains("\n")) sane(prepared.text, reply) ?: prepared.text else reply
        val lines =
            chosen.trim().replace("\r\n", "\n").split("\n")
                .map { it.trim().replace(Regex("\\s+"), " ") }
                .filter { it.isNotEmpty() }
                .map { head(it) }
        val fixed = mutableListOf<String>()
        for ((index, line) in lines.withIndex()) {
            val last = index == lines.size - 1
            if (line.startsWith("- ") || Regex("[.!?:;]$").containsMatchIn(line)) {
                fixed.add(line)
                continue
            }
            // A numbered item keeps its own punctuation until the list ends, where the sentence does.
            if (NUMBERED_LINE.containsMatchIn(line) && !last) {
                fixed.add(line)
                continue
            }
            fixed.add("$line.")
        }
        var text = fixed.joinToString("\n") { countedRun(it) }
        REQUEST_COMMAND.find(said)?.let { command ->
            val verb = command.groupValues[1].lowercase()
            if (!text.lowercase().contains(verb)) {
                var prefix = command.value.trim()
                if (!prefix.endsWith(":")) prefix += ":"
                val body = if (text.isNotEmpty()) text[0].lowercaseChar() + text.substring(1) else text
                text = (capitalize(prefix) + " " + body).trim()
            }
        }
        REQUEST_VERB.find(said)?.let { request ->
            val verb = request.groupValues[1].lowercase()
            if (!text.lowercase().contains(verb)) text = "Please $verb $text".trim()
        }
        return text
    }
}
