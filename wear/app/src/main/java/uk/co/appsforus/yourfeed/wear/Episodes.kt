package uk.co.appsforus.yourfeed.wear

import android.content.Context
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player

/** One episode on the watch. Build 1 has only the test episode built into the app; build 2 adds episodes sent from the phone. */
data class Episode(val id: String, val title: String, val show: String, val uri: String, val lengthMs: Long)

object Episodes {
    fun all(ctx: Context): List<Episode> = listOf(
        Episode(
            id = "yf-test-tones",
            title = "Test tones",
            show = "YourFeed",
            uri = "android.resource://${ctx.packageName}/${R.raw.test_episode}",
            lengthMs = 5 * 60_000L,
        )
    )

    fun byId(ctx: Context, id: String?): Episode? = all(ctx).firstOrNull { it.id == id }

    fun mediaItem(e: Episode): MediaItem = MediaItem.Builder()
        .setMediaId(e.id)
        .setUri(e.uri)
        .setMediaMetadata(MediaMetadata.Builder().setTitle(e.title).setArtist(e.show).build())
        .build()
}

/**
 * Your place in each episode, kept on the watch. Each place carries the time it last moved, so that in build 3
 * the phone and watch can swap places and the most recent change wins.
 */
object Places {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("places", Context.MODE_PRIVATE)

    fun position(ctx: Context, id: String): Long = prefs(ctx).getLong("pos_$id", 0L)
    fun played(ctx: Context, id: String): Boolean = prefs(ctx).getBoolean("played_$id", false)

    fun save(ctx: Context, player: Player) {
        val id = player.currentMediaItem?.mediaId ?: return
        val pos = player.currentPosition
        if (pos <= 0L) return
        prefs(ctx).edit().putLong("pos_$id", pos).putLong("at_$id", System.currentTimeMillis()).putBoolean("played_$id", false).apply()
    }

    fun finished(ctx: Context, id: String) {
        prefs(ctx).edit().putLong("pos_$id", 0L).putLong("at_$id", System.currentTimeMillis()).putBoolean("played_$id", true).apply()
    }
}
