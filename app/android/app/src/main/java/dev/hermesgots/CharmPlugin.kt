package dev.hermesgots

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Logger
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.util.concurrent.Callable
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The page's side of the charm's alerts: the address the phone writes to, and the two moments it can
 * ask for.
 *
 * The page pairs and syncs, so it holds the charm's device id in its own store; a push with the app
 * closed can read none of that. It is mirrored to [CharmNotifier] here, and every frame — a real
 * moment or the settings row's test — is written by that one notifier, so two links never race for
 * the charm. Nothing here fails the page: a write the phone can't make (no charm, Bluetooth off, the
 * grant gone) is nothing happening, which is what the charm's silence already means.
 */
@CapacitorPlugin(name = "Charm")
class CharmPlugin : Plugin() {

    /**
     * The one thread a name is resolved on: resolution reaches the network, and a resolver nobody
     * answers must not hold the sync's `busy` for as long as it likes. Kept by the plugin rather than
     * made per ask, so a name asked twice is not two threads, and named as the bare thread was.
     */
    private val resolver: ExecutorService =
        Executors.newSingleThreadExecutor { work -> Thread(work, "gots-charm-resolve") }

    /** The budget one ask gets: past it the phone reports what it has, which is then nothing. */
    private val resolveSeconds = 2L

    /** The charm the reader paired, so a push can reach it with the page closed. */
    @PluginMethod
    fun save(call: PluginCall) {
        val deviceId = call.getString("deviceId").orEmpty().trim()
        if (deviceId.isEmpty()) {
            call.reject("A charm has an address.")
            return
        }
        CharmNotifier.save(context, deviceId)
        call.resolve()
    }

    /** The reader forgot the charm: the phone forgets where to write, and writes nowhere. */
    @PluginMethod
    fun forget(call: PluginCall) {
        CharmNotifier.forget(context)
        call.resolve()
    }

    /**
     * A bot needs the reader — a question or an approval — with the subject a clear names, the words
     * the tray shows, the buttons it draws, and the character whose art the card's face is drawn
     * from. The face is the notifier's to render, so the page and a push send the same frame.
     */
    @PluginMethod
    fun alert(call: PluginCall) {
        val botId = call.getString("botId").orEmpty().trim()
        if (botId.isEmpty()) {
            call.reject("An alert names the bot it is about.")
            return
        }
        val reason = call.getString("reason").orEmpty().trim()
        if (CharmNotifier.reasonOf(reason) == null) {
            call.reject("A charm alert is a question or an approval.")
            return
        }
        // The words and the buttons the page's own notice carries, so a test alert reads and answers
        // on the charm as a real one does: the title over the body, at the minute the frame is built.
        CharmNotifier.alert(
            context,
            botId,
            reason,
            call.getString("subject").orEmpty(),
            call.getString("title").orEmpty(),
            call.getString("body").orEmpty(),
            buttonsOf(call),
            // The bot's character, as a push carries it: `public/bots/<id>/curious.png` is its face.
            call.getString("character").orEmpty(),
        )
        call.resolve()
    }

    /**
     * The buttons the page sent, each an id and a label — the two fields a charm answers and draws
     * by. A row with either missing is dropped rather than written, since a button with no id
     * answers nothing and one with no label says nothing.
     */
    private fun buttonsOf(call: PluginCall): List<CharmWire.Action> {
        val rows = call.getArray("actions") ?: return emptyList()
        val buttons = ArrayList<CharmWire.Action>(rows.length())
        for (at in 0 until rows.length()) {
            val row = rows.optJSONObject(at) ?: continue
            val id = row.optString("id").trim()
            val label = row.optString("label").trim()
            if (id.isEmpty() || label.isEmpty()) continue
            buttons.add(CharmWire.Action(id, label))
        }
        return buttons
    }

    /** The bot is settled: the record the subject names goes, and nothing else on the charm moves. */
    @PluginMethod
    fun clear(call: PluginCall) {
        CharmNotifier.clear(context, call.getString("subject").orEmpty())
        call.resolve()
    }

    /**
     * What this phone's own resolver answers for a hostname: its IPv4 addresses, as the strings a
     * page can build an address from.
     *
     * Only the phone knows what the bot's name answers to while it is on the tailnet — a host that
     * cannot see the tailnet answers nothing, which is why this ask is here rather than in the host's
     * own `GET talk`. Resolution reaches the network, so it runs off the page's thread with a budget
     * of its own; a name that doesn't resolve, or one that never answers, is an empty answer rather
     * than a failed call, since the page has one sentence for the reader either way.
     */
    @PluginMethod
    fun resolve(call: PluginCall) {
        val host = call.getString("host").orEmpty().trim()
        if (host.isEmpty()) {
            call.reject("A hostname is what gets resolved.")
            return
        }
        val asked = resolver.submit(Callable {
            val addresses = JSArray()
            for (address in InetAddress.getAllByName(host)) {
                ipv4Of(address)?.let { addresses.put(it) }
            }
            addresses
        })
        try {
            call.resolve(JSObject().put("addresses", asked.get(resolveSeconds, TimeUnit.SECONDS)))
        } catch (error: Exception) {
            // Off the tailnet, a name nothing answers for, or a resolver that never gave up: the page
            // says so, and nothing here is a failure the reader can act on. The ask is resolved all
            // the same, so the row is never left waiting on an answer that will not come.
            asked.cancel(true)
            Logger.error("Charm", "The phone couldn't resolve $host", error)
            call.resolve(JSObject().put("addresses", JSArray()))
        }
    }

    /**
     * An answer as the four octets a charm dials, or null for one that isn't IPv4: an IPv4-mapped
     * answer (`::ffff:100.64.0.9`) is the v4 address wearing a v6 shape, so it counts, and every
     * other v6 answer is one the charm's tunnel has no route for.
     */
    private fun ipv4Of(address: InetAddress): String? {
        if (address is Inet4Address) return address.hostAddress
        if (address !is Inet6Address) return null
        val bytes = address.address
        val mapped = bytes.take(10).all { it == 0.toByte() } &&
            bytes[10] == 0xFF.toByte() && bytes[11] == 0xFF.toByte()
        if (!mapped) return null
        return bytes.drop(12).joinToString(".") { (it.toInt() and 0xFF).toString() }
    }

    /** The page's gone with its plugin: the resolving thread goes with it rather than outliving it. */
    override fun handleOnDestroy() {
        resolver.shutdownNow()
        super.handleOnDestroy()
    }
}
