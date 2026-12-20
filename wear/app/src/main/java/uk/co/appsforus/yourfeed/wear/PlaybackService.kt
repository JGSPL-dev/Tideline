package uk.co.appsforus.yourfeed.wear

import android.app.PendingIntent
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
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

    /** Tells the phone where you are in an episode ("/yf/places"); the phone keeps it if it is newer than its own. */
    private fun sendPlace(id: String?) {
        if (id == null || id == "yf-test-tones") return
        runCatching { tellPhone(this, "/yf/places", Places.export(this, listOf(id)).toString()) }
    }

    private val saveEvery = object : Runnable {
        override fun run() {
            session?.player?.let { if (it.isPlaying) Places.save(this@PlaybackService, it) }
            ticker.postDelayed(this, 10_000)
        }
    }

    override fun onCreate() {
        super.onCreate()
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
                if (!isPlaying) { Places.save(this@PlaybackService, player); sendPlace(player.currentMediaItem?.mediaId) }
            }

            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_ENDED) player.currentMediaItem?.mediaId?.let { id ->
                    Places.finished(this@PlaybackService, id); sendPlace(id)
                    // Played to the end: off the watch, if the phone's setting says so (on unless turned off)
                    if (id != "yf-test-tones" && Settings.autoRemove(this@PlaybackService)) {
                        player.clearMediaItems()
                        Store.remove(this@PlaybackService, id)
                        runCatching { tellPhone(this@PlaybackService, "/yf/removed", id) }
                    }
                }
            }
        })
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        session = MediaSession.Builder(this, player).setSessionActivity(open).build()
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
