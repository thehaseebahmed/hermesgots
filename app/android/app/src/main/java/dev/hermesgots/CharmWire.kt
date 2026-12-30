package dev.hermesgots

/**
 * The charm's alert, as bytes: the control writes the phone makes so a bot can tap the reader on the
 * shoulder, pick up a tap the phone could not answer at the time, hand the card its face and tell
 * the charm what the time is — and nothing else.
 *
 * The wire is `docs/PROTOCOL.md` in the `hermesgots-charm` repo, protocol version 2: every control
 * write is `[version u8 = 2][op][payload]`, `Alert` (`0x20`) carries
 * `[reason u8][minute u16 LE][titleLen u8][title][bodyLen u8][body][actionCount u8][per action:
 * idLen u8, id, labelLen u8, label][subjectLen u8][subject][idLen u8][botId][accent u16 LE]
 * [faceLen u32 LE][faceCrc u32 LE]`, `Clear` (`0x21`) carries `[subjectLen u8][subject]`, `Handoff`
 * (`0x22`) is the op alone, `Face` (`0x23`) carries `[len u32 LE][crc u32 LE]` with the picture's
 * bytes to follow on `data`, and `Time` (`0x0B`) carries `[epoch u32 LE]`. The app's own copy of
 * this protocol is `src/lib/charm-protocol.ts`; this object is the copy that runs with the app
 * closed, and `app/scripts/test-charm-alert.mjs` compares these constants and this field order to
 * the document's literals, so a drift here fails a test rather than reaching the charm as silence.
 */
object CharmWire {
    /** The version byte every control write leads with — the handoff's ask, a one-byte write, is alone. */
    const val VERSION = 2

    /** `Alert`: this bot needs the reader, and what the notification said. */
    const val OP_ALERT = 0x20

    /** `Clear`: this bot is settled, so the record keyed by the subject goes. */
    const val OP_CLEAR = 0x21

    /**
     * `Handoff`: is a tap waiting that this phone could not answer? One byte, with no version in
     * front of it — the charm reads a one-byte control write as this ask alone, and answers in its
     * status characteristic. One ask consumes the answer, so the phone asks on every connection it
     * makes, which is why a tap made while the phone was away is picked up at the next contact and
     * never before it.
     */
    const val OP_HANDOFF = 0x22

    /**
     * `Face`: the picture an alert's card draws, `[len u32 LE][crc u32 LE]`, answered with whether
     * the charm lacks that crc. Its bytes then go on `data` as a picture's do, and the charm writes
     * `/img/<crc>.jpg` when the last one is in — the file the card decodes.
     */
    const val OP_FACE = 0x23

    /**
     * `Time`: the phone's clock, in UTC seconds, which the charm keeps in its RTC. The link an alert
     * opens is the one contact with the app closed that can give a charm back a clock it lost with a
     * flat battery.
     */
    const val OP_TIME = 0x0B

    // The moments a charm draws: a question, and an approval a plan waiting is. Nothing else is
    // forwarded to it — a finished run, a failure, a room or a routine's news is not a bot's face
    // waiting on you.
    const val REASON_QUESTION = 1
    const val REASON_APPROVAL = 2

    /** What an alert's title, and its body, may measure on the wire. */
    const val TITLE_BYTES = 64
    const val BODY_BYTES = 128

    /**
     * What an alert's buttons may measure: an approval's two at most, an id a press answers by, and
     * the words the charm draws on it.
     */
    const val ACTION_LIMIT = 2
    const val ACTION_ID_BYTES = 16
    const val ACTION_LABEL_BYTES = 32

    /** What a subject or a bot id may measure, as the charm's `kMaxSubjectLen` does. */
    const val FIELD_BYTES = 64

    /** What a card's face may measure, as `kMaxFaceBytes` does: a thumbnail, not a bot's picture. */
    const val FACE_BYTES = 32_768

    /** The size a card draws its face at, as `src/lib/charm-alert.ts` and the glass have it. */
    const val FACE_PX = 84

    /**
     * The JPEG qualities a face is drawn at, highest first, until it fits [FACE_BYTES]: the art is a
     * flat drawing on black, so a step down costs a shade rather than the character. This phone
     * draws every face a charm shows, so this is the one table of them.
     */
    val FACE_QUALITIES = floatArrayOf(0.85f, 0.75f, 0.65f, 0.55f, 0.45f)

    /** The grey a card falls back to when it has no face: RGB565 of the app's `#7b7d7b`. */
    const val ACCENT = 0x7bef

    /** Minutes in a day: an alert's minute counts from local midnight. */
    private const val MINUTES_A_DAY = 24 * 60

    private val REASONS = setOf(REASON_QUESTION, REASON_APPROVAL)

    /**
     * A button an alert carries: the id the charm answers with when it is pressed, and the words it
     * draws on it. The id is the button's place in the notice's own list, which is the id the tray's
     * press carries too — so the charm's buttons are the notification's, not a copy with a second
     * naming of its own.
     */
    data class Action(val id: String, val label: String)

    /** What the charm answers a handoff ask with: the button pressed, and the session it was on. */
    data class Tap(val action: String, val subject: String)

    /**
     * An alert: which bot, which of the two moments it is, the minute of the day the frame was built,
     * the words the tray entry shows, and the buttons it draws — the same title, body and two buttons
     * the reader reads on the phone, so the charm reads like the notification rather than like a
     * retelling of it.
     *
     * The subject is what a later clear names and what a handoff answer carries, so it is the one
     * field a record, its clear and its tap cannot spell differently.
     *
     * A reason outside the two is refused here rather than written, since the charm would answer
     * `BadMessage` and the reader would never learn a bot had asked anything.
     */
    fun alert(
        reason: Int,
        minute: Int,
        title: String,
        body: String,
        actions: List<Action>,
        subject: String,
        botId: String,
        accent: Int,
        faceLen: Long,
        faceCrc: Long,
    ): ByteArray {
        require(reason in REASONS) { "A charm alert is a question or an approval" }
        require(minute in 0 until MINUTES_A_DAY) { "A charm alert is raised at a minute of the day" }
        require(faceLen in 0..FACE_BYTES.toLong()) { "A card's face is 32 KB at most" }
        return frame(OP_ALERT)
            .u8(reason)
            .u16(minute)
            .words(title, TITLE_BYTES)
            .words(body, BODY_BYTES)
            .actions(actions)
            .field(subject)
            .field(botId)
            .u16(accent)
            .u32(faceLen)
            .u32(faceCrc)
            .done()
    }

    /**
     * `Face`: the picture an alert's card draws, announced by its length and the crc its file is
     * named by. The answer's `needImage` says whether the charm lacks it — the same word a `Bot`
     * announcement gives — and the bytes follow on `data`. A length of 0 is a phone with no face for
     * this card, and the accent the alert carried is all the card has.
     */
    fun face(length: Long, crc: Long): ByteArray {
        return frame(OP_FACE).u32(length).u32(crc).done()
    }

    /**
     * Whether a control answer's `needImage` is set: byte 3 of `[version][code][op][needImage]`. The
     * one bit an alert and a face share, so the phone asks "do you have this picture?" of both.
     */
    fun needImage(bytes: ByteArray?): Boolean =
        bytes != null && bytes.size > 3 && (bytes[3].toInt() and 1) == 1

    /** The IEEE CRC-32 the charm names a face by, as `crc32` in `src/lib/charm-protocol.ts` computes it. */
    fun crc32(bytes: ByteArray): Long = java.util.zip.CRC32().apply { update(bytes) }.value

    /**
     * The largest `data` write a link carries: the ATT MTU less its three header bytes, capped at
     * 512, and never under 20 — the smallest payload an ATT link carries, which leaves the four-byte
     * offset a byte of picture to point at.
     */
    fun chunkSize(mtu: Int): Int = maxOf(20, minOf(512, mtu - 3))

    /**
     * One `data` write of a picture: the offset it starts at, then its bytes. The shape every
     * picture on this wire arrives in, so a bot, a pose and a card's face are all read by one rule.
     */
    fun chunkAt(image: ByteArray, at: Int, size: Int): ByteArray {
        val room = size - 4
        require(room >= 1) { "Chunks too small" }
        val end = minOf(image.size, at + room)
        val chunk = ByteArray(4 + (end - at))
        chunk[0] = (at and 0xff).toByte()
        chunk[1] = ((at ushr 8) and 0xff).toByte()
        chunk[2] = ((at ushr 16) and 0xff).toByte()
        chunk[3] = ((at ushr 24) and 0xff).toByte()
        image.copyInto(chunk, 4, at, end)
        return chunk
    }

    /** A clear: the subject whose record goes. It carries no reason, and names no bot. */
    fun clear(subject: String): ByteArray {
        return frame(OP_CLEAR)
            .field(subject)
            .done()
    }

    /** The ask for a tap this phone missed, and the whole of it. */
    fun handoff(): ByteArray {
        return byteArrayOf(OP_HANDOFF.toByte())
    }

    /**
     * The phone's clock, in UTC seconds. A time the charm cannot believe — anything before 2020 — is
     * answered `BadMessage` and changes nothing, and this link reads no answer, so a wrong phone
     * clock costs the reader only the clock it had.
     */
    fun time(epochSeconds: Long): ByteArray {
        require(epochSeconds in 0..0xffff_ffffL) { "A clock is one unsigned 32-bit second" }
        return frame(OP_TIME).u32(epochSeconds).done()
    }

    /**
     * The button a handoff ask was answered with, or null for an answer with nothing pending and for
     * anything that is not this answer at all. A status is exactly four bytes and this answer is seven
     * or more, so the two are never read for each other: a status whose third byte happened to be
     * `0x22` is still a status, and this answers null for it.
     *
     * The answer is `[version][code][0x22][actionLen][action][subjectLen][subject]`, so the button's
     * length is the byte after the op and the session's follows the button itself.
     */
    fun handoffAnswer(bytes: ByteArray?): Tap? {
        if (bytes == null || bytes.size < 7) return null
        if ((bytes[2].toInt() and 0xff) != OP_HANDOFF) return null
        // Nothing was pending, or a button longer than an id this phone draws: either way, none.
        val actionBytes = bytes[3].toInt() and 0xff
        if (actionBytes == 0 || actionBytes > ACTION_ID_BYTES) return null
        if (bytes.size < 5 + actionBytes) return null
        // The session the button was pressed on never arrived: no answer, not half of one.
        val subjectBytes = bytes[4 + actionBytes].toInt() and 0xff
        if (subjectBytes == 0 || subjectBytes > FIELD_BYTES) return null
        if (bytes.size < 5 + actionBytes + subjectBytes) return null
        return Tap(
            action = String(bytes, 4, actionBytes, Charsets.UTF_8),
            subject = String(bytes, 5 + actionBytes, subjectBytes, Charsets.UTF_8),
        )
    }

    /** `[version u8][op]`, the head every control write but the ask wears. */
    private fun frame(op: Int): Writer {
        return Writer().u8(VERSION).u8(op)
    }

    /**
     * `text` as UTF-8 bytes cut to `max` without splitting a character, nor a word — the rule
     * `clampText` keeps in `src/lib/charm-protocol.ts`: a cut landing inside a character steps back to
     * that character's first byte, then back to the space that ended the last whole word, so the charm
     * is handed neither a broken tail nor half a word.
     */
    internal fun clip(text: String, max: Int = FIELD_BYTES): ByteArray {
        val bytes = text.toByteArray(Charsets.UTF_8)
        if (bytes.size <= max) return bytes
        var end = max
        // Continuation bytes are 10xxxxxx: step back to the start of the character they continue.
        while (end > 0 && (bytes[end].toInt() and 0xc0) == 0x80) end--
        // A space is one byte and never inside a character, so this is a second search on the same cut.
        var space = end
        while (space > 0 && (bytes[space - 1].toInt() and 0xff) != 0x20) space--
        if (space > 1) end = space - 1
        return bytes.copyOf(end)
    }

    /** The frame under construction: bytes appended in the order the document names them. */
    private class Writer {
        private val bytes = java.io.ByteArrayOutputStream()

        fun u8(value: Int): Writer {
            bytes.write(value and 0xff)
            return this
        }

        /** A 16-bit field, little endian, as the charm reads its own. */
        fun u16(value: Int): Writer {
            return u8(value).u8(value ushr 8)
        }

        /** A 32-bit field, little endian: the clock is the one thing on this wire that wide. */
        fun u32(value: Long): Writer {
            return u16((value and 0xffff).toInt()).u16(((value ushr 16) and 0xffff).toInt())
        }

        /** A string as `[length u8][bytes]`. An empty one is a frame the charm answers `BadMessage`. */
        fun field(text: String, max: Int = FIELD_BYTES): Writer {
            val clipped = clip(text, max)
            require(clipped.isNotEmpty()) { "A charm field carries 1 to 64 bytes" }
            u8(clipped.size)
            bytes.write(clipped, 0, clipped.size)
            return this
        }

        /**
         * The buttons an alert carries: their count, then each one's id and label, in that order.
         * Two at most, since a charm draws an approval's two and a third would be a press with no
         * button — the notice's own list is cut here rather than written for the charm to refuse.
         */
        fun actions(list: List<CharmWire.Action>): Writer {
            val kept = list.take(ACTION_LIMIT)
            u8(kept.size)
            for (one in kept) {
                field(one.id, ACTION_ID_BYTES)
                field(one.label, ACTION_LABEL_BYTES)
            }
            return this
        }

        /**
         * A string as `[length u8][bytes]` where none at all is allowed: a notice that says nothing but
         * its title, or one whose body was dropped to fit the link, still draws its title.
         */
        fun words(text: String, max: Int): Writer {
            val clipped = clip(text, max)
            u8(clipped.size)
            bytes.write(clipped, 0, clipped.size)
            return this
        }

        fun done(): ByteArray = bytes.toByteArray()
    }
}
