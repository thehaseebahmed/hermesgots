package dev.hermesgots

import org.json.JSONObject
import java.io.File

/**
 * Reads the model's `tokenizer.json` and turns the transducer's token ids into text: special tokens
 * are skipped, repeated ids are kept, and SentencePiece's `▁` marks a space.
 */
class LocalSttTokenizer private constructor(
    private val tokens: Array<String>,
    private val special: Set<Int>,
) {
    fun decode(ids: List<Int>): String {
        val out = StringBuilder()
        for (id in ids) {
            if (id in special) continue
            val token = tokens.getOrNull(id) ?: continue
            out.append(token)
        }
        return out.toString().replace('▁', ' ').trim()
    }

    companion object {
        fun fromFile(file: File): LocalSttTokenizer = fromJson(file.readText())

        fun fromJson(json: String): LocalSttTokenizer {
            val root = JSONObject(json)
            val vocab = root.getJSONObject("model").getJSONObject("vocab")
            var size = 0
            val ids = HashMap<String, Int>()
            val keys = vocab.keys()
            while (keys.hasNext()) {
                val token = keys.next()
                val id = vocab.getInt(token)
                ids[token] = id
                if (id + 1 > size) size = id + 1
            }
            val tokens = Array(size) { "" }
            for ((token, id) in ids) if (id in tokens.indices) tokens[id] = token
            val special = HashSet<Int>()
            val added = root.optJSONArray("added_tokens")
            if (added != null) {
                for (index in 0 until added.length()) {
                    val one = added.optJSONObject(index) ?: continue
                    if (one.optBoolean("special", false)) special.add(one.optInt("id"))
                }
            }
            return LocalSttTokenizer(tokens, special)
        }
    }
}
