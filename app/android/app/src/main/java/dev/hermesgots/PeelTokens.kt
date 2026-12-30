package dev.hermesgots

import java.io.File

/**
 * Reads Peel Listen 1's `tokens.txt` — one `piece id` per line — and turns the transducer's token
 * ids into text the way the model card does: the pieces join into a sentence, `▁` is the space
 * between words, and the model's own marks are folded onto the word they belong to
 * (`he <cap> said <,>` is `He said,`). `<unk>` and a mark with nothing before it are dropped.
 *
 * No Android imports, so the JVM tests pin the marks without a phone.
 */
class PeelTokens private constructor(private val pieces: Array<String>) {

    /** How many ids this model answers, one per piece it was exported with. */
    val vocabSize: Int get() = pieces.size

    fun text(ids: List<Int>): String {
        val raw = StringBuilder()
        for (id in ids) {
            val piece = pieces.getOrNull(id) ?: continue
            raw.append(piece)
        }
        return tidy(raw.toString().replace('▁', ' '))
    }

    companion object {
        /** What the model's marks mean when they are not folded onto a word. */
        private val MARK = Regex("<[^<> ]+>")
        private val PUNCTUATION = mapOf("<.>" to '.', "<,>" to ',', "<?>" to '?')

        fun fromFile(file: File): PeelTokens = fromText(file.readText())

        fun fromText(text: String): PeelTokens {
            var size = 0
            val held = ArrayList<Pair<Int, String>>()
            for (line in text.lineSequence()) {
                if (line.isBlank()) continue
                val cut = line.lastIndexOf(' ')
                if (cut <= 0) continue
                val id = line.substring(cut + 1).trim().toIntOrNull() ?: continue
                held.add(id to line.substring(0, cut))
                if (id + 1 > size) size = id + 1
            }
            val pieces = Array(size) { "" }
            for ((id, piece) in held) if (id in pieces.indices) pieces[id] = piece
            return PeelTokens(pieces)
        }

        /**
         * The sentence a run of pieces reads as, its marks folded on: the first lowercase letter of
         * the word before `<cap>` is capitalised, `<upp>` uppercases that word whole, and a
         * full stop, comma or question mark is added to it.
         */
        fun tidy(raw: String): String {
            val words = MARK.replace(raw, " $0 ").split(' ', '\n', '\t', '\r')
            val out = ArrayList<String>()
            for (word in words) {
                if (word.isEmpty()) continue
                val punctuation = PUNCTUATION[word]
                when {
                    word == "<cap>" -> {
                        val last = out.lastOrNull() ?: continue
                        val at = last.indexOfFirst { it in 'a'..'z' }
                        out[out.size - 1] = if (at < 0) {
                            last
                        } else {
                            last.substring(0, at) + last[at].uppercase() + last.substring(at + 1)
                        }
                    }
                    word == "<upp>" -> {
                        val last = out.lastOrNull() ?: continue
                        out[out.size - 1] = last.uppercase()
                    }
                    word == "<unk>" -> continue
                    punctuation != null -> {
                        val last = out.lastOrNull() ?: continue
                        out[out.size - 1] = last + punctuation
                    }
                    else -> out.add(word)
                }
            }
            return out.joinToString(" ")
        }
    }
}
