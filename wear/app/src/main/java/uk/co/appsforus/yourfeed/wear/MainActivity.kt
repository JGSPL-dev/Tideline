package uk.co.appsforus.yourfeed.wear

import android.content.ComponentName
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch

// The watch app's one screen host: connects to the player (PlaybackService), shows the episode list first, and moves
// between screens. Swipe right goes back. Coming back to the app while an episode is loaded opens the player.
/**
 * The player connection, read by every screen at the moment it needs it. Screens used to keep the controller they
 * were drawn with; after the app went to the background that one was released, so on return the player showed
 * "Nothing playing" while an episode played (found in testing, 20 Dec).
 */
object Ctl { @Volatile var c: MediaController? = null }

class MainActivity : ComponentActivity() {
    private var controller: MediaController?
        get() = Ctl.c
        set(v) { Ctl.c = v }
    // Set each time the app comes to the front: if an episode is loaded, open its player rather than the list
    private var cameBack by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        CrashLog.install(this)
        super.onCreate(savedInstanceState)
        runCatching { Places.repairStartPoints(this) }
        setContent { MaterialTheme { App(cameBack) { cameBack = false } } }
    }

    override fun onStart() {
        super.onStart()
        cameBack = true
        val token = SessionToken(this, ComponentName(this, PlaybackService::class.java))
        lifecycleScope.launch {
            controller = try { MediaController.Builder(this@MainActivity, token).buildAsync().await() } catch (e: Exception) { null }
        }
    }

    override fun onStop() {
        controller?.release()
        controller = null
        super.onStop()
    }
}

/** What the player is doing, read twice a second while a screen shows it. */
internal data class Now(val id: String?, val playing: Boolean, val pos: Long, val dur: Long, val speed: Float)

private fun read(c: MediaController?): Now =
    if (c == null) Now(null, false, 0, 0, 1f)
    else Now(c.currentMediaItem?.mediaId, c.isPlaying || (c.playWhenReady && c.playbackState == Player.STATE_BUFFERING),
        c.currentPosition.coerceAtLeast(0), c.duration.takeIf { it > 0 } ?: 0, c.playbackParameters.speed)

@Composable
internal fun rememberNow(): Now {
    var now by remember { mutableStateOf(read(Ctl.c)) }
    LaunchedEffect(Unit) {
        while (true) { now = read(Ctl.c); delay(500) }
    }
    return now
}

/**
 * A number that changes whenever the stored episodes, downloads or places change (and every 2 s as a safety net), so
 * the list redraws while nothing is playing: download progress, a finished download, an episode removed.
 */
@Composable
internal fun rememberStoreVersion(): Int {
    val ctx = LocalContext.current
    var v by remember { mutableIntStateOf(0) }
    DisposableEffect(Unit) {
        val prefs = listOf("episodes", "places").map { ctx.getSharedPreferences(it, android.content.Context.MODE_PRIVATE) }
        // Held here: Android keeps only a weak reference to listeners
        val listener = android.content.SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> v++ }
        prefs.forEach { it.registerOnSharedPreferenceChangeListener(listener) }
        onDispose { prefs.forEach { it.unregisterOnSharedPreferenceChangeListener(listener) } }
    }
    LaunchedEffect(Unit) { while (true) { delay(2_000); v++ } }
    return v
}

/** Starts an episode from your place in it (or carries on if it's already loaded). */
internal fun start(ctx: android.content.Context, c: MediaController?, e: Episode) {
    c ?: return
    if (c.currentMediaItem?.mediaId != e.id) {
        c.setMediaItem(Episodes.mediaItem(e), Places.startFor(ctx, e))
        c.prepare()
    }
    c.play()
}

@Composable
private fun App(cameBack: Boolean, handled: () -> Unit) {
    val nav = rememberSwipeDismissableNavController()
    val ctx = LocalContext.current
    LaunchedEffect(cameBack) {
        if (!cameBack) return@LaunchedEffect
        // Wait (up to 3 s) for the player connection, then open the player if an episode is loaded
        var c = Ctl.c
        var waited = 0
        while (c == null && waited < 3000) { delay(100); waited += 100; c = Ctl.c }
        if (c != null && c.currentMediaItem != null && nav.currentDestination?.route != "player") {
            nav.navigate("player") { launchSingleTop = true }
        }
        handled()
    }
    SwipeDismissableNavHost(navController = nav, startDestination = "list") {
        composable("list") {
            EpisodeList(open = { e ->
                if (hasHeadphones(ctx) || Settings.useSpeaker(ctx) || Ctl.c?.currentMediaItem?.mediaId == e.id) { start(ctx, Ctl.c, e); nav.navigate("player") }
                else nav.navigate("headphones/${android.net.Uri.encode(e.id)}")
            }, askRemove = { e -> nav.navigate("remove/${android.net.Uri.encode(e.id)}") }, openSound = { nav.navigate("sound") })
        }
        composable("player") { PlayerScreen { nav.navigate("volume") } }
        composable("volume") { VolumeScreen() }
        composable("sound") { SoundScreen() }
        composable("remove/{id}") { entry ->
            val id = entry.arguments?.getString("id") ?: ""
            RemoveScreen(Episodes.byId(ctx, id)?.title ?: "") {
                Ctl.c?.let { if (it.currentMediaItem?.mediaId == id) { it.stop(); it.clearMediaItems() } }
                Store.remove(ctx, id)
                tellPhone(ctx, "/yf/removed", id)
                nav.popBackStack()
            }
        }
        composable("headphones/{id}") { entry ->
            val e = Episodes.byId(ctx, entry.arguments?.getString("id"))
            HeadphonesScreen(
                onReady = { speaker ->
                    Settings.setUseSpeaker(ctx, speaker)
                    if (e != null) start(ctx, Ctl.c, e); nav.popBackStack(); nav.navigate("player")
                },
            )
        }
    }
}

internal fun clock(ms: Long): String {
    val s = ms / 1000
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s % 3600 / 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}
