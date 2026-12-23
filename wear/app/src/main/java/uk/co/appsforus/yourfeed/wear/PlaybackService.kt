package uk.co.appsforus.yourfeed.wear

import android.app.PendingIntent
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * Plays episodes in the background, so you can go back to the watch face while one plays. The media session gives the
 * watch its own media controls; headphones disconnecting pause it (as on the phone).
 */
class PlaybackService : MediaSessionService() {
    companion object {
        @Volatile private var current: PlaybackService? = null

        /** Id of the episode playing right now (its place on the watch is the newest, so the phone's isn't taken). */
        fun playingId(): String? = current?.playing

        /** Unloads an episode if it is loaded and not playing (before it is removed). Returns false if it is playing. */
        fun unload(id: String): Boolean {
            val s = current ?: return true
            if (s.playing == id) return false
            s.ticker.post {
                val p = s.session?.player ?: return@post
                if (p.currentMediaItem?.mediaId == id && !p.isPlaying) p.clearMediaItems()
            }
            return true
        }

        /** Moves a loaded but paused episode to a place that came from the phone. */
        fun moveTo(id: String, posMs: Long) {
            val s = current ?: return
            s.ticker.post {
                val p = s.session?.player ?: return@post
                if (p.currentMediaItem?.mediaId == id && !p.isPlaying) p.seekTo(posMs)
            }
        }
    }
    @Volatile private var playing: String? = null
    private var session: MediaSession? = null
    private val ticker = Handler(Looper.getMainLooper())
    private var ticks = 0
    private var finishing: String? = null

    private fun nearEnd(p: Player): Boolean {
        val dur = p.duration
        return dur > 0 && dur != C.TIME_UNSET && p.currentPosition >= dur - Places.NEAR_END_MS
    }

    /**
     * Played to the end (or within 45 s of it): marked played, sent to the phone, and taken off the watch if the phone's
     * setting says so. Safe to call twice for the same episode (end + stop both report it).
     */
    private fun finish(player: Player, id: String) {
        if (finishing == id) return
        finishing = id
        Places.finished(this, id); sendPlace(id)
        if (Settings.autoRemove(this)) {
            player.clearMediaItems()
            Store.remove(this, id)
            runCatching { tellPhone(this, "/yf/removed", id) }
        }
        ticker.postDelayed({ if (finishing == id) finishing = null }, 2_000)
    }

    /** Tells the phone where you are in an episode ("/yf/places"); the phone keeps it if it is newer than its own. */
    private fun sendPlace(id: String?) {
        if (id == null) return
        runCatching { tellPhone(this, "/yf/places", Places.export(this, listOf(id)).toString()) }
    }

    private val saveEvery = object : Runnable {
        override fun run() {
            session?.player?.let { if (it.isPlaying) Places.save(this@PlaybackService, it) }
            ticker.postDelayed(this, 10_000)
        }
    }

    private var exo: ExoPlayer? = null

    /** Sends the sound where Settings says: the watch speaker, or (null) wherever Android routes it, i.e. headphones. */
    private fun applySound() {
        val p = exo ?: return
        runCatching { p.setPreferredAudioDevice(if (Settings.useSpeaker(this)) watchSpeaker(this) else null) }
    }

    // Held here: Android keeps only a weak reference to preference listeners
    private val soundChanged = android.content.SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key == "useSpeaker") ticker.post { applySound() }
    }

    override fun onCreate() {
        super.onCreate()
        CrashLog.install(this)
        val player = ExoPlayer.Builder(this)
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(),
                true,
            )
            .setHandleAudioBecomingNoisy(true)
            .setSeekBackIncrementMs(15_000)
            .setSeekForwardIncrementMs(30_000)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build()
        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                playing = if (isPlaying) player.currentMediaItem?.mediaId else null
                if (isPlaying) return
                val id = player.currentMediaItem?.mediaId ?: return
                // Stopped within the last 45 s (fell asleep, headphones dropped near the end): that's finished
                if (nearEnd(player)) finish(player, id) else { Places.save(this@PlaybackService, player); sendPlace(id) }
            }

            override fun onPlaybackStateChanged(state: Int) {
                val id = player.currentMediaItem?.mediaId ?: return
                if (state == Player.STATE_READY) Places.setDuration(this@PlaybackService, id, player.duration)
                if (state == Player.STATE_ENDED) finish(player, id)
            }

            override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                // A file that stops short (a broken download) ends in an error rather than at the end
                val id = player.currentMediaItem?.mediaId ?: return
                if (nearEnd(player)) finish(player, id) else { Places.save(this@PlaybackService, player); sendPlace(id) }
            }
        })
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        session = MediaSession.Builder(this, SkipPlayer(player)).setSessionActivity(open).build()
        exo = player
        applySound()
        Settings.prefs(this, soundChanged)
        ticker.postDelayed(saveEvery, 10_000)
        current = this
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        val p = session?.player
        if (p == null || !p.playWhenReady || p.mediaItemCount == 0) stopSelf()
    }

    override fun onDestroy() {
        current = null
        getSharedPreferences("settings", MODE_PRIVATE).unregisterOnSharedPreferenceChangeListener(soundChanged)
        exo = null
        ticker.removeCallbacks(saveEvery)
        session?.run {
            Places.save(this@PlaybackService, player)
            player.release()
            release()
        }
        session = null
        super.onDestroy()
    }
}

/**
 * One episode plays at a time, so "next" and "previous" (headphone buttons, the watch's media controls) skip within it:
 * next = forward 30 s, previous = back 15 s, the same as the player's buttons. Without this, a headphone "next" did
 * nothing (there's no next item to go to).
 */
private class SkipPlayer(player: Player) : ForwardingPlayer(player) {
    override fun seekToNext() = seekForward()
    override fun seekToNextMediaItem() = seekForward()
    override fun seekToPrevious() = seekBack()
    override fun seekToPreviousMediaItem() = seekBack()

    private val skips = setOf(
        Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
        Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
    )

    override fun isCommandAvailable(command: Int): Boolean =
        if (command in skips) wrappedPlayer.mediaItemCount > 0 else super.isCommandAvailable(command)

    override fun getAvailableCommands(): Player.Commands {
        val base = super.getAvailableCommands()
        return if (wrappedPlayer.mediaItemCount > 0) base.buildUpon().addAll(*skips.toIntArray()).build() else base
    }
}
