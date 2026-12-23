package uk.co.appsforus.yourfeed.wear

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player

/** One episode on the watch: sent from the phone, downloaded by the watch (FetchWorker) or sent over Bluetooth (LinkService). */
data class Episode(val id: String, val title: String, val show: String, val uri: String, val lengthMs: Long, val startMs: Long = 0)

object Episodes {
    /** Episodes on the watch, newest first. */
    fun all(ctx: Context): List<Episode> = Store.list(ctx)

    fun byId(ctx: Context, id: String?): Episode? = all(ctx).firstOrNull { it.id == id }

    fun mediaItem(e: Episode): MediaItem = MediaItem.Builder()
        .setMediaId(e.id)
        .setUri(e.uri)
        .setMediaMetadata(MediaMetadata.Builder().setTitle(e.title).setArtist(e.show).build())
        .build()
}

/**
 * Your place in each episode, kept on the watch. Each place carries the time it last moved, so the phone and watch
 * can swap places and the most recent change wins (LinkService "/yf/sync" and "/yf/places").
 */
object Places {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("places", Context.MODE_PRIVATE)

    fun position(ctx: Context, id: String): Long = prefs(ctx).getLong("pos_$id", 0L)
    fun played(ctx: Context, id: String): Boolean = prefs(ctx).getBoolean("played_$id", false)

    fun save(ctx: Context, player: Player) {
        val id = player.currentMediaItem?.mediaId ?: return
        val pos = player.currentPosition
        if (pos <= 0L) return
        val dur = player.duration
        if (dur > 0) setDuration(ctx, id, dur)
        prefs(ctx).edit().putLong("pos_$id", pos).putLong("at_$id", System.currentTimeMillis()).putBoolean("played_$id", false).apply()
    }

    fun set(ctx: Context, id: String, posMs: Long) {
        prefs(ctx).edit().putLong("pos_$id", posMs).putLong("at_$id", System.currentTimeMillis()).apply()
    }

    /** A place copied from the phone when the episode arrives: no time, so the phone's own record stays the newer one. */
    fun seed(ctx: Context, id: String, posMs: Long) { prefs(ctx).edit().putLong("pos_$id", posMs).apply() }

    /**
     * Where to start playing: your place; for an episode not started yet, the show's starting point (skips intros),
     * never past a third of a short episode, as on the phone.
     */
    fun startFor(ctx: Context, e: Episode): Long {
        if (played(ctx, e.id)) return 0L
        val pos = position(ctx, e.id)
        if (pos > 0) return pos
        if (e.startMs <= 0) return 0L
        return if (e.lengthMs > 0 && e.startMs > e.lengthMs / 3) 0L else e.startMs
    }

    /**
     * One-off repair (watch 0.1.10): earlier builds saved the show's starting point as a place when an episode arrived,
     * so an unplayed episode looked a minute shorter and that "place" was sent to the phone. Starting points are whole
     * steps (0:30, 1:00, 1:30, 2:00, 3:00); a real saved place almost never is.
     */
    fun repairStartPoints(ctx: Context) {
        val p = prefs(ctx)
        if (p.getBoolean("startFix1", false)) return
        val steps = setOf(30_000L, 60_000L, 90_000L, 120_000L, 180_000L)
        val ed = p.edit()
        Store.list(ctx).forEach { e ->
            if (!played(ctx, e.id) && position(ctx, e.id) in steps) ed.remove("pos_${e.id}").remove("at_${e.id}")
        }
        ed.putBoolean("startFix1", true).apply()
    }

    fun at(ctx: Context, id: String): Long = prefs(ctx).getLong("at_$id", 0L)

    /** This watch's places for the given episodes, as sent to the phone: [{id, posMs, at, played}]. */
    /** The real length of the downloaded file, once the player has opened it (the feed's stated length is often off). */
    fun duration(ctx: Context, id: String): Long = prefs(ctx).getLong("dur_$id", 0L)
    fun setDuration(ctx: Context, id: String, ms: Long) { if (ms > 0) prefs(ctx).edit().putLong("dur_$id", ms).apply() }

    /** Within this much of the end counts as finished (outros, a few seconds lost when headphones drop). */
    const val NEAR_END_MS = 45_000L

    /** Ids of every episode with a recorded change in the last 30 days, including ones already removed from the watch. */
    fun recentIds(ctx: Context): List<String> {
        val since = System.currentTimeMillis() - 30L * 24 * 3600 * 1000
        return prefs(ctx).all.mapNotNull { (k, v) -> if (k.startsWith("at_") && (v as? Long ?: 0L) > since) k.removePrefix("at_") else null }
    }

    fun export(ctx: Context, ids: List<String>): JSONArray {
        val a = JSONArray()
        ids.forEach { id ->
            val at = at(ctx, id)
            if (at > 0) a.put(JSONObject().put("id", id).put("posMs", position(ctx, id)).put("at", at).put("played", played(ctx, id)))
        }
        return a
    }

    /** Takes the phone's place for an episode if it changed more recently than the watch's own. Returns true if taken. */
    fun merge(ctx: Context, o: JSONObject): Boolean {
        val id = o.optString("id"); val at = o.optLong("at")
        if (id.isEmpty() || at <= at(ctx, id)) return false
        prefs(ctx).edit().putLong("pos_$id", if (o.optBoolean("played")) 0L else o.optLong("posMs"))
            .putLong("at_$id", at).putBoolean("played_$id", o.optBoolean("played")).apply()
        return true
    }

    fun finished(ctx: Context, id: String) {
        prefs(ctx).edit().putLong("pos_$id", 0L).putLong("at_$id", System.currentTimeMillis()).putBoolean("played_$id", true).apply()
    }
}

/** Choices made on the phone (Settings → Content → Watch), sent with each place sync. */
object Settings {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("settings", Context.MODE_PRIVATE)
    fun autoRemove(ctx: Context): Boolean = prefs(ctx).getBoolean("autoRemove", true)
    fun setAutoRemove(ctx: Context, on: Boolean) { prefs(ctx).edit().putBoolean("autoRemove", on).apply() }

    /** Sound: false = headphones (the usual choice), true = the watch speaker even when headphones are connected. */
    fun useSpeaker(ctx: Context): Boolean = prefs(ctx).getBoolean("useSpeaker", false)
    fun setUseSpeaker(ctx: Context, on: Boolean) { prefs(ctx).edit().putBoolean("useSpeaker", on).apply() }
    fun prefs(ctx: Context, listener: android.content.SharedPreferences.OnSharedPreferenceChangeListener) =
        prefs(ctx).also { it.registerOnSharedPreferenceChangeListener(listener) }
}

/**
 * Episodes received from the phone: files in the app's own storage (episodes/<key>), details in preferences
 * "episodes" as a JSON list. An episode's details ("/yf/meta") and its file arrive separately; `finish` adds it
 * once both are in.
 */
object Store {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("episodes", Context.MODE_PRIVATE)

    fun fileFor(ctx: Context, key: String) = File(File(ctx.filesDir, "episodes"), key.filter { it.isLetterOrDigit() })

    private fun saved(ctx: Context): JSONArray = try { JSONArray(prefs(ctx).getString("list", "[]")) } catch (e: Exception) { JSONArray() }

    fun list(ctx: Context): List<Episode> {
        val a = saved(ctx)
        return (0 until a.length()).mapNotNull { i ->
            val o = a.optJSONObject(i) ?: return@mapNotNull null
            val f = fileFor(ctx, o.optString("key"))
            if (!f.isFile) return@mapNotNull null
            Episode(o.optString("id"), o.optString("title"), o.optString("show"), Uri.fromFile(f).toString(), o.optLong("lengthMs"), o.optLong("startMs"))
        }
    }

    @Synchronized fun putMeta(ctx: Context, meta: JSONObject) {
        prefs(ctx).edit().putString("meta_" + meta.getString("key"), meta.toString()).apply()
    }

    fun meta(ctx: Context, key: String): JSONObject? =
        prefs(ctx).getString("meta_$key", null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    // Downloads in progress, shown in the watch's list as DOWNLOADING n%
    /** Forgets an episode that was still arriving (stopped from the phone): its details, progress and partial files. */
    @Synchronized fun cancel(ctx: Context, key: String, id: String) {
        if (list(ctx).any { it.id == id }) return   // already finished: it stays (the phone hears "/yf/saved")
        prefs(ctx).edit().remove("meta_$key").remove("pct_$id").remove("done_$key").apply()
        val f = fileFor(ctx, key)
        File(f.path + ".part").delete(); f.delete()
    }

    fun setProgress(ctx: Context, id: String, pct: Int) { prefs(ctx).edit().putInt("pct_$id", pct).apply() }
    fun clearProgress(ctx: Context, id: String) { prefs(ctx).edit().remove("pct_$id").apply() }
    fun downloading(ctx: Context): List<Pair<String, Int>> {
        val p = prefs(ctx)
        return p.all.keys.filter { it.startsWith("meta_") }.mapNotNull { k ->
            val m = runCatching { JSONObject(p.getString(k, "{}")!!) }.getOrNull() ?: return@mapNotNull null
            if (!m.has("url")) return@mapNotNull null
            m.optString("title") to p.getInt("pct_" + m.optString("id"), 0)
        }
    }

    fun metaId(ctx: Context, key: String): String? =
        prefs(ctx).getString("meta_$key", null)?.let { runCatching { JSONObject(it).optString("id") }.getOrNull() }

    fun metaBytes(ctx: Context, key: String): Long =
        prefs(ctx).getString("meta_$key", null)?.let { runCatching { JSONObject(it).optLong("bytes") }.getOrNull() } ?: 0L

    @Synchronized fun fileDone(ctx: Context, key: String) { prefs(ctx).edit().putBoolean("done_$key", true).commit() }

    /** Adds the episode once both its details and its file are in; returns its id (to tell the phone), else null. */
    @Synchronized fun finish(ctx: Context, key: String): String? {
        val p = prefs(ctx)
        val metaText = p.getString("meta_$key", null) ?: return null
        if (!p.getBoolean("done_$key", false)) return null
        val meta = JSONObject(metaText)
        val id = meta.getString("id")
        val a = saved(ctx)
        val keep = JSONArray().put(JSONObject()
            .put("id", id).put("key", key)
            .put("title", meta.optString("title")).put("show", meta.optString("show"))
            .put("lengthMs", meta.optLong("lengthMs")).put("startMs", meta.optLong("startMs")).put("added", System.currentTimeMillis()))
        for (i in 0 until a.length()) a.optJSONObject(i)?.let { if (it.optString("id") != id) keep.put(it) }
        p.edit().putString("list", keep.toString()).remove("meta_$key").remove("done_$key").commit()
        // Carry on where the phone had got to (kept without a time, so it isn't sent back as a new change). The show's
        // starting point is NOT a place: it's applied only when the episode is first played (`Places.startFor`).
        if (Places.position(ctx, id) == 0L) {
            val pos = meta.optLong("posMs")
            if (pos > 0) Places.seed(ctx, id, pos)
        }
        return id
    }

    fun has(ctx: Context, id: String): Boolean = list(ctx).any { it.id == id }

    @Synchronized fun remove(ctx: Context, id: String) {
        val a = saved(ctx)
        val keep = JSONArray()
        for (i in 0 until a.length()) {
            val o = a.optJSONObject(i) ?: continue
            if (o.optString("id") == id) fileFor(ctx, o.optString("key")).delete() else keep.put(o)
        }
        prefs(ctx).edit().putString("list", keep.toString()).commit()
    }
}
