package uk.co.appsforus.yourfeed.wear

import android.net.Uri
import com.google.android.gms.wearable.ChannelClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONArray
import org.json.JSONObject

/**
 * Receives episodes from the phone app (app/native/WatchLink.java). An episode arrives as a "/yf/meta" message
 * with its details and a "/yf/episode/<key>" channel carrying the file, in either order; once both are in, it joins
 * the list and the phone is told "/yf/saved" so its button reads ON WATCH.
 */
class LinkService : WearableListenerService() {

    private fun reply(node: String, path: String, body: String) {
        Wearable.getMessageClient(this).sendMessage(node, path, body.toByteArray(Charsets.UTF_8))
    }

    override fun onMessageReceived(e: MessageEvent) {
        val body = String(e.data, Charsets.UTF_8)
        when (e.path) {
            "/yf/meta" -> {
                val meta = JSONObject(body)
                Store.putMeta(this, meta)
                if (meta.has("url")) {
                    // The watch fetches it from the podcast itself (FetchWorker), over Wi-Fi when it can
                    Store.setProgress(this, meta.getString("id"), 0)
                    FetchWorker.start(this, meta.getString("key"))
                } else {
                    Store.finish(this, meta.getString("key"))?.let { reply(e.sourceNodeId, "/yf/saved", it) }
                }
            }
            "/yf/cancel" -> {
                // The phone's ✕: stop downloading this episode and throw away what's arrived
                val o = JSONObject(body)
                val key = o.getString("key"); val id = o.getString("id")
                androidx.work.WorkManager.getInstance(this).cancelUniqueWork("fetch-$key")
                Store.cancel(this, key, id)
            }
            "/yf/remove" -> {
                Store.remove(this, body)
                reply(e.sourceNodeId, "/yf/removed", body)
            }
            "/yf/sync" -> {
                runCatching { Places.repairStartPoints(this) }
                // The phone's places for episodes on the watch ({places, autoRemove}; older phones sent just the list):
                // the most recent change wins. Then the watch's own go back.
                val obj = runCatching { JSONObject(body) }.getOrNull()
                val a = obj?.optJSONArray("places") ?: runCatching { JSONArray(body) }.getOrDefault(JSONArray())
                if (obj != null && obj.has("autoRemove")) Settings.setAutoRemove(this, obj.optBoolean("autoRemove", true))
                val playing = PlaybackService.playingId()
                for (i in 0 until a.length()) {
                    val o = a.optJSONObject(i) ?: continue
                    val id = o.optString("id")
                    if (id == playing) continue
                    if (Places.merge(this, o)) PlaybackService.moveTo(id, Places.position(this, id))
                }
                // Played (here or on the phone) and the phone says to tidy up: remove it from the watch
                if (Settings.autoRemove(this)) {
                    Store.list(this).filter { Places.played(this, it.id) && it.id != playing }.forEach { ep ->
                        if (PlaybackService.unload(ep.id)) { Store.remove(this, ep.id); reply(e.sourceNodeId, "/yf/removed", ep.id) }
                    }
                }
                reply(e.sourceNodeId, "/yf/places", Places.export(this, (Store.list(this).map { it.id } + Places.recentIds(this)).distinct()).toString())
            }
            "/yf/list" -> {
                CrashLog.install(this)
                reply(e.sourceNodeId, "/yf/episodes", JSONArray(Store.list(this).map { it.id }).toString())
                // A crash since the phone last asked: pass it on for Source health
                CrashLog.take(this)?.let { reply(e.sourceNodeId, "/yf/crash", it) }
            }
        }
    }

    override fun onChannelOpened(channel: ChannelClient.Channel) {
        if (!channel.path.startsWith("/yf/episode/")) return
        val key = channel.path.removePrefix("/yf/episode/")
        val f = Store.fileFor(this, key)
        f.parentFile?.mkdirs()
        // Leave at least 50 MB free on the watch
        val need = Store.metaBytes(this, key)
        if (need > 0 && filesDir.usableSpace < need + 50L * 1024 * 1024) {
            Wearable.getChannelClient(this).close(channel)
            reply(channel.nodeId, "/yf/failed", JSONObject().put("id", Store.metaId(this, key) ?: "").put("why", "the watch is full").toString())
            return
        }
        Wearable.getChannelClient(this).receiveFile(channel, Uri.fromFile(f), false)
    }

    override fun onInputClosed(channel: ChannelClient.Channel, closeReason: Int, appSpecificErrorCode: Int) {
        if (!channel.path.startsWith("/yf/episode/")) return
        val key = channel.path.removePrefix("/yf/episode/")
        val f = Store.fileFor(this, key)
        // Whole files only: a send stopped part-way (the phone's ✕, or a dropped connection) can also close "normally"
        val want = Store.metaBytes(this, key)
        if (closeReason == ChannelClient.ChannelCallback.CLOSE_REASON_NORMAL && f.length() > 0 && (want <= 0 || f.length() >= want)) {
            Store.fileDone(this, key)
            Store.finish(this, key)?.let { reply(channel.nodeId, "/yf/saved", it) }
        } else {
            f.delete()
            val id = Store.metaId(this, key) ?: ""
            reply(channel.nodeId, "/yf/failed", JSONObject().put("id", id).put("why", "the transfer was interrupted").toString())
        }
    }
}

/** Tells the phone app (every connected phone) something changed here, e.g. an episode removed on the watch. */
fun tellPhone(ctx: android.content.Context, path: String, body: String) {
    val w = com.google.android.gms.wearable.Wearable.getNodeClient(ctx)
    w.connectedNodes.addOnSuccessListener { nodes ->
        nodes.forEach { com.google.android.gms.wearable.Wearable.getMessageClient(ctx).sendMessage(it.id, path, body.toByteArray(Charsets.UTF_8)) }
    }
}
