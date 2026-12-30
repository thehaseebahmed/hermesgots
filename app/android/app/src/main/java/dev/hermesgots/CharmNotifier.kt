package dev.hermesgots

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import java.io.ByteArrayOutputStream
import java.util.Calendar
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

/**
 * The charm's alert, written by the phone: the one place an alert frame goes over the air, whether
 * the page asked for it or a push did with the app closed.
 *
 * The page pairs and syncs, so it is the side that knows which charm is the reader's; a push with
 * the app closed runs in this process and can read no WebView storage at all. The address is
 * therefore mirrored here, the way `BubbleConfig` mirrors the Bubble's bot, and every write reads it
 * from here.
 *
 * Nothing in this file may throw into its caller: a moment for the charm is a bonus beside the
 * notice the tray already holds, so no charm saved, Bluetooth off, the connect grant gone or a bond
 * Android dropped all mean the same thing — nothing happens, and nothing is said.
 */
object CharmNotifier {
    private const val FILE = "gots-charm"
    private const val DEVICE = "deviceId"

    /** What a saved address may measure. An Android charm's id is a MAC; a longer one is not one. */
    private const val MAX_DEVICE_CHARS = 64

    /** The charm's service and its characteristics, as `src/lib/charm-protocol.ts` names them. */
    private val SERVICE = UUID.fromString("1fa26b10-0e3e-4c4c-b6ce-062415834e11")
    private val CONTROL = UUID.fromString("1fa26b11-0e3e-4c4c-b6ce-062415834e11")
    private val DATA = UUID.fromString("1fa26b12-0e3e-4c4c-b6ce-062415834e11")
    private val STATUS = UUID.fromString("1fa26b13-0e3e-4c4c-b6ce-062415834e11")

    /** The descriptor a characteristic's notifications are switched on through, as Bluetooth numbers it. */
    private val NOTIFY = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

    /** The MTU the charm asks for: an alert measures up to 440 bytes, more than a default link carries. */
    private const val MTU = 517

    /** What a link carries when the stack takes no MTU request: ATT's default, less its three header bytes. */
    private const val DEFAULT_MTU = 23

    /**
     * How long a link may go without moving: it starts at the connect and is refreshed by every write,
     * so a picture's thousands of bytes do not spend it while a charm that stopped answering does.
     */
    private const val BUDGET_MS = 10_000L

    /**
     * How long the link stays open after an alert is written, with the charm's answers subscribed to:
     * the reader may tap "Show on phone" on the charm while the phone is in a pocket, and that answer
     * arrives only on a link that is still there.
     */
    private const val HOLD_MS = 20_000L

    /**
     * How long a link that carried only a clear waits for the answer to its handoff ask: a tap that is
     * already waiting is answered the moment it is asked for, and nothing else is coming.
     */
    private const val ASK_MS = 3_000L

    /**
     * One link at a time. A moment that arrives while a link is held rides that link, which is what
     * keeps a clear from being lost during an alert's twenty seconds; a link still connecting takes no
     * more, and a third moment is dropped rather than queued, since the charm holds one alert and the
     * latest wins.
     */
    private val busy = AtomicBoolean(false)

    /** The link a moment is going over while it is open, so a second one can ride it. */
    @Volatile
    private var open: Link? = null

    private fun prefs(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    /** Keeps the charm the page paired, so a write can be made with the page gone. */
    fun save(context: Context, deviceId: String) {
        val clean = deviceId.trim().take(MAX_DEVICE_CHARS)
        if (clean.isEmpty()) return forget(context)
        prefs(context).edit().putString(DEVICE, clean).apply()
    }

    /** The charm is forgotten on the page: no address is left for a write to aim at. */
    fun forget(context: Context) {
        prefs(context).edit().remove(DEVICE).apply()
    }

    /** The paired charm's address, or null when the page has never paired one. */
    fun deviceId(context: Context): String? =
        prefs(context).getString(DEVICE, null)?.trim()?.takeIf { it.isNotEmpty() }

    /**
     * The reason byte a name stands for, or null for anything that is not one of the moments the
     * charm draws. One rule, asked by both the plugin and a push.
     */
    fun reasonOf(name: String?): Int? = when (name) {
        "question" -> CharmWire.REASON_QUESTION
        "approval" -> CharmWire.REASON_APPROVAL
        else -> null
    }

    /**
     * A bot needs the reader: which bot, why, the words the tray entry shows — the notice's own title
     * and body, so the charm reads like the notification rather than like a retelling of it — the
     * buttons that entry draws, so the reader can answer from the wrist, and whose face the card
     * wears. The subject is what a later clear names and what a tap on the charm answers with, so it
     * is the session the notice is about.
     *
     * The face is drawn before the frame is built, because the alert carries its length and crc: the
     * charm draws `/img/<crc>.jpg` only if it has that file, and the phone asks by naming it.
     */
    fun alert(
        context: Context,
        botId: String?,
        reason: String?,
        subject: String?,
        title: String?,
        body: String?,
        actions: List<CharmWire.Action>,
        character: String? = null,
    ) {
        val why = reasonOf(reason) ?: return
        val minute = minuteOfDay()
        val words = title.orEmpty()
        val said = body.orEmpty()
        val session = subject.orEmpty()
        val bot = botId.orEmpty()
        // A character the APK does not carry, or a drawing too big for any quality: the card keeps
        // its accent, which is the one case a card has a colour where it could have a face.
        val face = runCatching { faceOf(context, character) }.getOrNull()
        val faceCrc = face?.let { CharmWire.crc32(it) } ?: 0L
        val accent = CharmWire.ACCENT
        val size = face?.size?.toLong() ?: 0L
        val full = runCatching {
            CharmWire.alert(why, minute, words, said, actions, session, bot, accent, size, faceCrc)
        }.getOrNull() ?: return
        // The same alert without its body. A link that negotiated less than the whole frame needs still
        // carries what the bot is waiting for, whose face it is and where that face is — the title, the
        // buttons, the session, the bot and the card — where dropping the alert would carry nothing.
        val brief = runCatching {
            CharmWire.alert(why, minute, words, "", actions, session, bot, accent, size, faceCrc)
        }.getOrNull() ?: return
        send(context, full, brief, face, faceCrc, HOLD_MS)
    }

    /** The face last drawn, with the character it was drawn for: read once per character, per process. */
    private data class DrawnFace(val character: String, val bytes: ByteArray?)

    /**
     * The one face this process drew last. A reader's bot asks for the same card again and again, and
     * the APK's art cannot change between two of them, so the second alert of a day decodes and
     * compresses nothing. One entry is enough: the charm draws one bot's face, and a character with
     * no art is remembered too, so a card without a face is not re-read on every alert.
     */
    @Volatile
    private var drawnFace: DrawnFace? = null

    /**
     * The face an alert's card draws: the character's `curious` pose — "waiting on you" — out of the
     * web assets the APK ships (`public/bots/<id>/curious.png`, as `botImage` in the page names it),
     * drawn on black at the card's own 84 px with the margin `charmPicture` leaves, then stepped
     * down in quality until the JPEG fits the charm's 32 KB. Null is no art for that character, or a
     * drawing that would not fit at any quality: the card falls back to its accent.
     *
     * Read from the APK rather than the page or the network, because this runs with the app closed.
     */
    private fun faceOf(context: Context, character: String?): ByteArray? {
        val name = character?.trim().orEmpty()
        if (name.isEmpty()) return null
        drawnFace?.let { if (it.character == name) return it.bytes }
        val bytes = runCatching { drawFace(context, name) }.getOrNull()
        drawnFace = DrawnFace(name, bytes)
        return bytes
    }

    /** The drawing itself, decoded no larger than the card draws it, then compressed to fit. */
    private fun drawFace(context: Context, name: String): ByteArray? {
        val path = "public/bots/$name/curious.png"
        val side = CharmWire.FACE_PX
        // The art ships larger than the card: its size is read first, so the decode below samples it
        // down to about 84 px rather than unpacking every pixel of a picture drawn at 84.
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.assets.open(path).use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= side && bounds.outHeight / (sample * 2) >= side) {
            sample *= 2
        }
        val art = context.assets.open(path).use {
            BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
        } ?: return null
        val square = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
        try {
            // A margin so the round screen never clips the character, as `charmPicture` draws it.
            val inset = (side * 0.06f).roundToInt()
            val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
            Canvas(square).apply {
                drawColor(Color.BLACK)
                drawBitmap(art, null, Rect(inset, inset, side - inset, side - inset), paint)
            }
            for (quality in CharmWire.FACE_QUALITIES) {
                val out = ByteArrayOutputStream()
                square.compress(Bitmap.CompressFormat.JPEG, (quality * 100).roundToInt(), out)
                val bytes = out.toByteArray()
                if (bytes.size <= CharmWire.FACE_BYTES) return bytes
            }
            return null
        } finally {
            art.recycle()
            square.recycle()
        }
    }

    /** The bot is settled: the record the subject names goes, and the charm goes back to its carousel. */
    fun clear(context: Context, subject: String?) {
        val frame = runCatching { CharmWire.clear(subject.orEmpty()) }.getOrNull() ?: return
        // A clear carries no picture: the card it settles is the charm's to drop, not this one's.
        send(context, frame, frame, null, 0L, ASK_MS)
    }

    /**
     * Minutes since local midnight: an alert says when it was raised in the reader's own clock, so the
     * charm's minute agrees with the one on the phone.
     */
    private fun minuteOfDay(now: Long = System.currentTimeMillis()): Int {
        val at = Calendar.getInstance().apply { timeInMillis = now }
        return at.get(Calendar.HOUR_OF_DAY) * 60 + at.get(Calendar.MINUTE)
    }

    /**
     * One connection, with the grant and the bond it needs asked for before it. A moment that arrives
     * while a link is held is written on that link rather than opening a second one for the same charm.
     */
    @SuppressLint("MissingPermission")
    private fun send(
        context: Context,
        full: ByteArray,
        brief: ByteArray,
        face: ByteArray?,
        faceCrc: Long,
        holdMs: Long,
    ) {
        if (open?.again(full, brief, face, faceCrc) == true) return
        if (!busy.compareAndSet(false, true)) return
        try {
            val app = context.applicationContext
            val adapter =
                (app.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
            val device = adapter?.let { bonded(app, it) }
            if (device == null) {
                busy.set(false)
                return
            }
            val link = Link(app, device, full, brief, face, faceCrc, holdMs)
            open = link
            link.start()
        } catch (refused: Exception) {
            // A grant withdrawn between the check and the call, or a radio that refuses: nothing is
            // written, nothing is said, and the next moment may still get through.
            busy.set(false)
        }
    }

    /**
     * The bonded charm at the saved address. Null when the page saved none, when Bluetooth is off,
     * when Android 12's nearby-devices grant is gone, or when the bond is (a charm forgotten in the
     * phone's own Bluetooth settings is no charm this app can write to).
     */
    @SuppressLint("MissingPermission")
    private fun bonded(context: Context, adapter: BluetoothAdapter): BluetoothDevice? {
        val saved = deviceId(context) ?: return null
        if (!granted(context) || !adapter.isEnabled) return null
        return adapter.bondedDevices.orEmpty()
            .firstOrNull { it.address.equals(saved, ignoreCase = true) }
    }

    /** The connect grant, which Android 12 and later ask for; before that the bond was the whole grant. */
    private fun granted(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) ==
            PackageManager.PERMISSION_GRANTED

    /**
     * One connection and the writes it owes: connect, discover the service, ask for the MTU the charm
     * wants, subscribe to `status`, hand the charm the clock, write the moment — then, off the
     * moment's own answer, the card's face where the charm lacks it, and last the ask whether a tap
     * is waiting. The link stays open for a while after that, because the reader's tap on the charm
     * arrives only on a link still there.
     *
     * The writes are one at a time and in answer order, because the alert's answer is what says
     * whether the face is owed at all; a data write is answered by nothing and only waits for its
     * own callback. The ask goes over on every connection this phone makes, which is what picks up a
     * tap made while the phone was away: at the next contact, and not before it.
     */
    private class Link(
        private val app: Context,
        private val device: BluetoothDevice,
        private val full: ByteArray,
        private val brief: ByteArray,
        /** The card's face, as the alert in hand announced it; null where the phone has none. */
        picture: ByteArray?,
        /**
         * The crc the alert announced that picture by: the `Face` frame repeats it rather than
         * hashing the bytes again, since the alert's own field is what named the file.
         */
        pictureCrc: Long,
        private val holdMs: Long,
    ) : BluetoothGattCallback() {
        private val handler = Handler(Looper.getMainLooper())

        /** Announced by the alert in hand and sent on its ask; replaced when a new moment rides in. */
        @Volatile
        private var face: ByteArray? = picture

        /** The crc the alert in hand announced its face by, sent with the `Face` frame. */
        @Volatile
        private var faceCrc: Long = pictureCrc
        private val closeTask = Runnable { close() }
        private var gatt: BluetoothGatt? = null

        /**
         * One write still owed: a control frame, answered on the status characteristic, or a chunk of
         * a picture on `data`, which is written without a response and answered by nothing at all.
         */
        private sealed class Write {
            abstract val bytes: ByteArray

            class Control(override val bytes: ByteArray) : Write()
            class Data(override val bytes: ByteArray) : Write()
        }

        /** The writes still owed, in order: the clock, the moment, then whatever its answer asked. */
        private val owed = ArrayDeque<Write>()

        /** The control frame just written, whose answer the next notification is. */
        private var out: ByteArray? = null

        /**
         * True while a control write is out and its answer has not arrived: the writes are one at a
         * time, because the answer to the alert is what says whether the face is owed at all.
         */
        private var waiting = false

        /** Whether this link can hear the charm: without the subscription there are no answers to wait on. */
        private var subscribed = false

        /** Whether the handoff ask has gone: it is the last thing written, and it is asked once. */
        private var handoffSent = false

        /** The negotiated ATT MTU, or 0 until the stack says which frame fits. */
        private var mtu = 0

        /** True while a write with a response is out, so the next one waits for its own callback. */
        private var writing = false

        /** The moment and the ask are both written: the link is only waiting for an answer now. */
        @Volatile
        private var held = false

        /** Callbacks arrive on binder threads and the budget on the main one, so this is shared. */
        @Volatile
        private var over = false

        @SuppressLint("MissingPermission")
        fun start() {
            handler.postDelayed(closeTask, BUDGET_MS)
            gatt = runCatching { device.connectGatt(app, false, this, BluetoothDevice.TRANSPORT_LE) }
                .getOrNull()
            if (gatt == null) close()
        }

        /**
         * A moment that arrived while this link was held: it is written on the connection that is
         * already there, with its own face and its own ask. False once the link is past writing, so
         * the caller opens another one.
         */
        fun again(full: ByteArray, brief: ByteArray, picture: ByteArray?, pictureCrc: Long): Boolean {
            if (over || !held) return false
            handler.post {
                if (over || !held) return@post
                // This link's one alert is the latest, as the charm's own book is: its face replaces
                // the last one's, and the flow that sends a picture and then asks runs again.
                held = false
                face = picture
                faceCrc = pictureCrc
                handoffSent = false
                owed.addLast(Write.Control(if (fits(full)) full else brief))
                if (!writing) writeNext()
            }
            return true
        }

        @SuppressLint("MissingPermission")
        override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, state: Int) {
            // The callback's own handle, so a link is never closed through a field not set yet.
            // Every call here rides a connection the link above opened only after `granted()` said
            // the nearby-devices permission was held; one taken away mid-flight throws, and the
            // write's own runCatching drops it like every other refusal.
            this.gatt = gatt
            if (state == BluetoothProfile.STATE_CONNECTED) gatt.discoverServices() else close()
        }

        @SuppressLint("MissingPermission")
        override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
            // A stack that takes no MTU request writes on the default link: the frame is chosen for 23,
            // and a write it refuses closes the link below.
            if (status != BluetoothGatt.GATT_SUCCESS || !gatt.requestMtu(MTU)) ready(gatt, DEFAULT_MTU)
        }

        /** Whatever the phone answered about the MTU is what the frame is measured against. */
        @SuppressLint("MissingPermission")
        override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) = ready(gatt, mtu)

        @SuppressLint("MissingPermission")
        private fun ready(gatt: BluetoothGatt, negotiated: Int) {
            mtu = negotiated
            // The clock first: an alert is the one contact this phone makes with the app closed, and a
            // charm that lost its RTC's backup refuses an https turn with "No clock" until a link
            // hands it the time. A time it cannot believe is answered `BadMessage`, and this link
            // reads no answer, so a wrong phone clock costs nothing here.
            owed.addLast(Write.Control(CharmWire.time(System.currentTimeMillis() / 1000)))
            owed.addLast(Write.Control(if (fits(full)) full else brief))
            // Subscribed before anything is written, so neither answer can be missed: the alert's
            // says whether the card's face is owed, and the ask's carries the reader's tap.
            val status = gatt.getService(SERVICE)?.getCharacteristic(STATUS)
            val notify = status?.getDescriptor(NOTIFY)
            if (status == null || notify == null || !gatt.setCharacteristicNotification(status, true)) {
                // A charm that cannot be heard still takes the moment, and the ask goes with it.
                askHandoff()
                writeNext()
                return
            }
            // `value` rather than API 33's `writeDescriptor(descriptor, value)`, as `writeNext` keeps
            // the deprecated setter: one path from minSdk 24 to the target.
            notify.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            if (!gatt.writeDescriptor(notify)) {
                askHandoff()
                writeNext()
            }
        }

        /** The descriptor's one write: the moment follows it, so no answer arrives before it is asked. */
        override fun onDescriptorWrite(
            gatt: BluetoothGatt,
            descriptor: BluetoothGattDescriptor,
            status: Int,
        ) {
            subscribed = true
            writeNext()
        }

        /** The next write owed, one at a time: a control frame waits for its answer before the next. */
        @SuppressLint("MissingPermission")
        private fun writeNext() {
            if (over || waiting || writing) return
            val frame = owed.removeFirstOrNull() ?: return settled()
            val link = gatt ?: return close()
            val characteristic = when (frame) {
                is Write.Control -> link.getService(SERVICE)?.getCharacteristic(CONTROL)
                is Write.Data -> link.getService(SERVICE)?.getCharacteristic(DATA)
            } ?: return close()
            writing = true
            if (frame is Write.Control) {
                // The charm answers a control write on `status`; a data write is answered by nothing.
                out = frame.bytes
                waiting = subscribed
                characteristic.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
            } else {
                characteristic.writeType = BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
            }
            characteristic.value = frame.bytes
            if (!link.writeCharacteristic(characteristic)) close()
        }

        override fun onCharacteristicWrite(
            gatt: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            status: Int,
        ) {
            writing = false
            // A write that moved the picture on is the charm's sign of progress, so the budget counts
            // silence rather than the face's bytes: a link still writing is not a link gone.
            if (!over && owed.isNotEmpty()) {
                handler.removeCallbacks(closeTask)
                handler.postDelayed(closeTask, BUDGET_MS)
            }
            // A control write is waited on for its answer; a chunk of a picture only for the next.
            if (!waiting) writeNext()
        }

        /** Nothing is left to write but the ask: it goes once, and then the link waits on the reader. */
        private fun settled() {
            if (!handoffSent) {
                askHandoff()
                return writeNext()
            }
            // The ask is answered. Whatever is still to come is the reader's tap, and it comes while
            // this link is open or not at all.
            held = true
            handler.removeCallbacks(closeTask)
            handler.postDelayed(closeTask, holdMs)
        }

        /** The ask for a tap this phone missed: the last frame of every link, and the whole of it. */
        private fun askHandoff() {
            handoffSent = true
            owed.addLast(Write.Control(CharmWire.handoff()))
        }

        override fun onCharacteristicChanged(
            gatt: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
        ) = heard(characteristic.value)

        override fun onCharacteristicChanged(
            gatt: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray,
        ) = heard(value)

        /**
         * A notification on `status`: the answer to the control frame just written, or — once every
         * write is done — the tap the reader made on the charm. `handoffAnswer` reads a status as no
         * answer at all, so the two can never be taken for each other.
         */
        private fun heard(value: ByteArray?) {
            if (over) return
            val answer = value ?: return
            if (waiting) return answered(answer)
            tap(answer)
        }

        /**
         * The charm's answer to the frame in `out`, which decides what is owed next: a face it lacks
         * is announced, that face's bytes follow its own ask, and the ask for the reader's tap comes
         * last either way.
         */
        private fun answered(answer: ByteArray) {
            val asked = out ?: return
            val op = asked[1].toInt() and 0xff
            // A Busy notice for a refused write carries op 0 and is no frame's answer: this frame's
            // is still to come, and the budget ends the wait if it never does.
            if (answer.size < 4 || (answer[2].toInt() and 0xff) != op) return
            waiting = false
            when (op) {
                CharmWire.OP_ALERT -> {
                    // The card's face, where the answer says the charm lacks that crc. Its own answer
                    // asks for the bytes, so nothing rides the alert's frame but the two fields — and
                    // the crc is the one the alert already announced, not a second hash of the bytes.
                    val picture = face
                    if (picture != null && CharmWire.needImage(answer))
                        owed.addFirst(Write.Control(CharmWire.face(picture.size.toLong(), faceCrc)))
                }
                CharmWire.OP_FACE -> {
                    val picture = face
                    if (picture != null && CharmWire.needImage(answer)) {
                        // `[offset u32][bytes]`, in order from the first, as every picture goes over.
                        val size = CharmWire.chunkSize(maxOf(mtu, DEFAULT_MTU))
                        var at = 0
                        while (at < picture.size) {
                            val chunk = CharmWire.chunkAt(picture, at, size)
                            owed.addLast(Write.Data(chunk))
                            at += chunk.size - 4
                        }
                    }
                }
                CharmWire.OP_HANDOFF -> {
                    // The ask is answered: either the reader pressed something or nothing waits.
                    if (!tap(answer)) settled()
                    return
                }
            }
            writeNext()
        }

        /** The button the ask was answered with, applied where the reader is sent; false for none. */
        private fun tap(answer: ByteArray?): Boolean {
            val tap = CharmWire.handoffAnswer(answer) ?: return false
            applyCharmAction(tap.action, tap.subject)
            close()
            return true
        }

        /**
         * The one place a button pressed on the charm is applied. For now every button opens the phone
         * at the approval or the chat the press named, by the same link a tap on the tray entry opens
         * (`NoticeOpen.link`), so a press on the wrist lands where a press on the notice would. Android
         * 10 and later refuse an activity start from the background unless the app holds an overlay
         * grant, which is the one the Bubble asks for; a phone without it refuses the start, and the
         * notice's own tap still opens the same chat.
         *
         * The alternative is what the charm's buttons are for — answering the approval from the wrist,
         * with the phone still in a pocket — and it would post the button's own one-shot link straight
         * back to the plugin: the signed link `answers.mint` in `plugin/answers.py` mints for an
         * approval's tray buttons (`{base}/answers/{token}`, one choice, one press), which is the same
         * press the tray's own button already makes. Flipping it is this function alone, and it needs
         * two things no part of this alert has yet: the alert's links kept somewhere a later
         * connection can find them (a token outlives the notice that carried it), and the owner's
         * decision that a tap on a wrist may spend an approval. Until then `action` is carried only so
         * a press can say which button it was.
         */
        private fun applyCharmAction(action: String, subject: String) {
            runCatching { app.startActivity(NoticeOpen.link(null, subject)) }
        }

        /** Whether one write carries the frame: the ATT MTU less the header every write wears. */
        private fun fits(frame: ByteArray) = frame.size <= maxOf(mtu, DEFAULT_MTU) - 3

        @SuppressLint("MissingPermission")
        fun close() {
            if (over) return
            over = true
            handler.removeCallbacksAndMessages(null)
            if (open === this) open = null
            gatt?.let { link ->
                runCatching { link.disconnect() }
                runCatching { link.close() }
            }
            gatt = null
            busy.set(false)
        }
    }
}
