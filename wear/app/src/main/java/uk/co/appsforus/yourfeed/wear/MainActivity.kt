package uk.co.appsforus.yourfeed.wear

import android.content.ComponentName
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.CircularProgressIndicator
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch

// YourFeed colours: yellow, black, white
private val Yellow = Color(0xFFFFE600)
private val Black = Color(0xFF000000)
private val White = Color(0xFFFFFFFF)
private val Grey = Color(0xFFB0B0B0)
private val DarkGrey = Color(0xFF2A2A2A)

private val SPEEDS = listOf(1f, 1.25f, 1.5f, 2f)

/**
 * The player connection, read by every screen at the moment it needs it. Screens used to keep the controller they
 * were drawn with; after the app went to the background that one was released, so on return the player showed
 * "Nothing playing" while an episode played (Josh, 20 Dec).
 */
object Ctl { @Volatile var c: MediaController? = null }

class MainActivity : ComponentActivity() {
    private var controller: MediaController?
        get() = Ctl.c
        set(v) { Ctl.c = v }
    // Set each time the app comes to the front: if an episode is loaded, open its player rather than the list
    private var cameBack by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
private data class Now(val id: String?, val playing: Boolean, val pos: Long, val dur: Long, val speed: Float)

private fun read(c: MediaController?): Now =
    if (c == null) Now(null, false, 0, 0, 1f)
    else Now(c.currentMediaItem?.mediaId, c.isPlaying || (c.playWhenReady && c.playbackState == Player.STATE_BUFFERING),
        c.currentPosition.coerceAtLeast(0), c.duration.takeIf { it > 0 } ?: 0, c.playbackParameters.speed)

@Composable
private fun rememberNow(): Now {
    var now by remember { mutableStateOf(read(Ctl.c)) }
    LaunchedEffect(Unit) {
        while (true) { now = read(Ctl.c); delay(500) }
    }
    return now
}

/** Starts an episode from your place in it (or carries on if it's already loaded). */
private fun start(ctx: android.content.Context, c: MediaController?, e: Episode) {
    c ?: return
    if (c.currentMediaItem?.mediaId != e.id) {
        c.setMediaItem(Episodes.mediaItem(e), if (Places.played(ctx, e.id)) 0L else Places.position(ctx, e.id))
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
                if (hasHeadphones(ctx) || Ctl.c?.currentMediaItem?.mediaId == e.id) { start(ctx, Ctl.c, e); nav.navigate("player") }
                else nav.navigate("headphones/${e.id}")
            }, askRemove = { e -> nav.navigate("remove/${android.net.Uri.encode(e.id)}") })
        }
        composable("player") { PlayerScreen { nav.navigate("volume") } }
        composable("volume") { VolumeScreen() }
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
                onReady = { if (e != null) start(ctx, Ctl.c, e); nav.popBackStack(); nav.navigate("player") },
            )
        }
    }
}

private fun clock(ms: Long): String {
    val s = ms / 1000
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s % 3600 / 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun EpisodeList(open: (Episode) -> Unit, askRemove: (Episode) -> Unit) {
    val ctx = LocalContext.current
    val now = rememberNow()
    // Read again on every redraw (twice a second), so episodes arriving from the phone appear by themselves
    val list = Episodes.all(ctx)
    val state = rememberScalingLazyListState()
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize().background(Black),
        state = state,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item {
            Text("YOURFEED", color = Yellow, fontWeight = FontWeight.Black, fontSize = 18.sp, letterSpacing = 1.sp)
        }
        items(list) { e ->
            val pos = if (now.id == e.id) now.pos else Places.position(ctx, e.id)
            val tag = when {
                now.id == e.id && now.playing -> "PLAYING"
                Places.played(ctx, e.id) -> "PLAYED"
                pos > 0 -> "${((e.lengthMs - pos).coerceAtLeast(0) / 60_000) + 1} MIN LEFT"
                else -> "NEW · ${e.lengthMs / 60_000} MIN"
            }
            // Tap plays; a long press offers to remove it from the watch
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(26.dp))
                    .background(DarkGrey)
                    .combinedClickable(onClick = { open(e) }, onLongClick = { if (e.id != "yf-test-tones") askRemove(e) })
                    .padding(horizontal = 16.dp, vertical = 10.dp),
            ) {
                Column {
                    Text(e.title, color = White, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text("${e.show} · $tag", color = Yellow, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        // Episodes the watch is still downloading
        items(Store.downloading(ctx)) { (title, pct) ->
            Box(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(Black)
                    .padding(horizontal = 16.dp, vertical = 10.dp),
            ) {
                Column {
                    Text(title, color = Grey, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text("DOWNLOADING $pct%", color = Yellow, fontSize = 12.sp)
                }
            }
        }
        item {
            Text(
                if (list.size == 1 && list[0].id == "yf-test-tones") "Send episodes from YourFeed on your phone: open an episode and tap SEND TO WATCH."
                else "Hold an episode to remove it from the watch.",
                color = Grey, fontSize = 12.sp, textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 8.dp, start = 12.dp, end = 12.dp),
            )
        }
    }
}

@Composable
private fun PlayerScreen(openVolume: () -> Unit) {
    val ctx = LocalContext.current
    val now = rememberNow()
    val e = Episodes.byId(ctx, now.id)
    val focus = remember { FocusRequester() }
    var turned by remember { mutableFloatStateOf(0f) }
    // The bezel only reaches the screen that has focus; ask again after the screen has settled
    LaunchedEffect(Unit) { delay(300); runCatching { focus.requestFocus() } }
    val progress = if (now.dur > 0) (now.pos.toFloat() / now.dur).coerceIn(0f, 1f) else 0f

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Black)
            // Bezel or crown: volume, one step per notch
            .onRotaryScrollEvent { ev ->
                turned += ev.verticalScrollPixels
                if (kotlin.math.abs(turned) > 40f) { stepVolume(ctx, turned > 0); turned = 0f }
                true
            }
            .focusRequester(focus)
            .focusable(),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator(
            progress = progress,
            modifier = Modifier.fillMaxSize().padding(3.dp),
            startAngle = 290f,
            endAngle = 250f,
            indicatorColor = Yellow,
            trackColor = DarkGrey,
            strokeWidth = 6.dp,
        )
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(horizontal = 26.dp)) {
            Text((e?.show ?: "YourFeed").uppercase(), color = Yellow, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1)
            Text(e?.title ?: "Nothing playing", color = White, fontSize = 14.sp, fontWeight = FontWeight.Bold,
                maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                SmallButton("-15") { Ctl.c?.seekBack() }
                Button(
                    onClick = { Ctl.c?.let { if (now.playing) it.pause() else it.play() } },
                    modifier = Modifier.size(ButtonDefaults.LargeButtonSize),
                    colors = ButtonDefaults.buttonColors(backgroundColor = Yellow, contentColor = Black),
                ) { PlayPauseIcon(now.playing) }
                SmallButton("+30") { Ctl.c?.seekForward() }
            }
            Spacer(Modifier.height(4.dp))
            Text("${clock(now.pos)} / ${clock(now.dur)}", color = Grey, fontSize = 11.sp)
            Spacer(Modifier.height(4.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                // Speed: tap to step 1X, 1.25X, 1.5X, 2X
                Chip(
                    onClick = { Ctl.c?.setPlaybackSpeed(nextSpeed(now.speed)) },
                    label = { Text(speedWord(now.speed), fontSize = 12.sp, fontWeight = FontWeight.Bold) },
                    colors = ChipDefaults.chipColors(backgroundColor = DarkGrey, contentColor = White),
                    modifier = Modifier.height(32.dp),
                )
                // Volume: its own screen with + / − (not every watch has a turning bezel)
                Chip(
                    onClick = openVolume,
                    label = { Text("VOL", fontSize = 12.sp, fontWeight = FontWeight.Bold) },
                    colors = ChipDefaults.chipColors(backgroundColor = DarkGrey, contentColor = White),
                    modifier = Modifier.height(32.dp),
                )
            }
        }
    }
}

private fun speedWord(s: Float) = if (s == s.toInt().toFloat()) "${s.toInt()}X" else "${s}X"
private fun nextSpeed(s: Float): Float = SPEEDS[(SPEEDS.indexOfFirst { kotlin.math.abs(it - s) < 0.01f } + 1).mod(SPEEDS.size)]

@Composable
private fun SmallButton(label: String, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.size(ButtonDefaults.SmallButtonSize),
        colors = ButtonDefaults.buttonColors(backgroundColor = DarkGrey, contentColor = White),
    ) { Text(label, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
}

/** A play triangle or pause bars, drawn so no icon library is needed. */
@Composable
private fun PlayPauseIcon(playing: Boolean) {
    Canvas(Modifier.size(26.dp)) {
        val w = size.width
        val h = size.height
        if (playing) {
            drawRect(Black, Offset(w * 0.18f, h * 0.1f), Size(w * 0.22f, h * 0.8f))
            drawRect(Black, Offset(w * 0.60f, h * 0.1f), Size(w * 0.22f, h * 0.8f))
        } else {
            val p = Path().apply { moveTo(w * 0.22f, h * 0.08f); lineTo(w * 0.9f, h * 0.5f); lineTo(w * 0.22f, h * 0.92f); close() }
            drawPath(p, Black)
        }
    }
}

@Composable
private fun HeadphonesScreen(onReady: () -> Unit) {
    val ctx = LocalContext.current
    // Carry on by itself once headphones connect (the Bluetooth screen closes itself when one does)
    LaunchedEffect(Unit) {
        while (true) { if (hasHeadphones(ctx)) { onReady(); break }; delay(1000) }
    }
    val state = rememberScalingLazyListState()
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize().background(Black),
        state = state,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item { Text("HEADPHONES", color = Yellow, fontWeight = FontWeight.Black, fontSize = 16.sp) }
        item {
            Text("Connect Bluetooth headphones to listen.", color = White, fontSize = 13.sp, textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 8.dp))
        }
        item {
            Chip(
                onClick = { openBluetooth(ctx) },
                modifier = Modifier.fillMaxWidth(),
                colors = ChipDefaults.chipColors(backgroundColor = Yellow, contentColor = Black),
                label = { Text("CONNECT", fontWeight = FontWeight.Bold) },
            )
        }
        item {
            Chip(
                onClick = onReady,
                modifier = Modifier.fillMaxWidth(),
                colors = ChipDefaults.chipColors(backgroundColor = DarkGrey, contentColor = White),
                label = { Text("USE WATCH SPEAKER") },
            )
        }
    }
}

@Composable
private fun VolumeScreen() {
    val ctx = LocalContext.current
    val am = remember { ctx.getSystemService(android.media.AudioManager::class.java) }
    val max = remember { am?.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC) ?: 15 }
    var level by remember { mutableStateOf(am?.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) ?: 0) }
    val focus = remember { FocusRequester() }
    var turned by remember { mutableFloatStateOf(0f) }
    fun step(up: Boolean) {
        am?.adjustStreamVolume(android.media.AudioManager.STREAM_MUSIC,
            if (up) android.media.AudioManager.ADJUST_RAISE else android.media.AudioManager.ADJUST_LOWER, 0)
        level = am?.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) ?: level
    }
    LaunchedEffect(Unit) { delay(300); runCatching { focus.requestFocus() } }
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Black)
            .onRotaryScrollEvent { ev ->
                turned += ev.verticalScrollPixels
                if (kotlin.math.abs(turned) > 40f) { step(turned > 0); turned = 0f }
                true
            }
            .focusRequester(focus)
            .focusable(),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator(
            progress = if (max > 0) level.toFloat() / max else 0f,
            modifier = Modifier.fillMaxSize().padding(3.dp),
            startAngle = 290f, endAngle = 250f,
            indicatorColor = Yellow, trackColor = DarkGrey, strokeWidth = 6.dp,
        )
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text("VOLUME", color = Yellow, fontSize = 13.sp, fontWeight = FontWeight.Black)
            Text("$level / $max", color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(onClick = { step(false) }, modifier = Modifier.size(ButtonDefaults.DefaultButtonSize),
                    colors = ButtonDefaults.buttonColors(backgroundColor = DarkGrey, contentColor = White)) {
                    Text("−", fontSize = 26.sp, fontWeight = FontWeight.Bold)
                }
                Button(onClick = { step(true) }, modifier = Modifier.size(ButtonDefaults.DefaultButtonSize),
                    colors = ButtonDefaults.buttonColors(backgroundColor = Yellow, contentColor = Black)) {
                    Text("+", fontSize = 26.sp, fontWeight = FontWeight.Bold)
                }
            }
            Spacer(Modifier.height(6.dp))
            Text("Swipe right to go back", color = Grey, fontSize = 11.sp)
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

@Composable
private fun RemoveScreen(title: String, remove: () -> Unit) {
    val state = rememberScalingLazyListState()
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize().background(Black),
        state = state,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item { Text("REMOVE FROM WATCH?", color = Yellow, fontWeight = FontWeight.Black, fontSize = 14.sp, textAlign = TextAlign.Center) }
        item {
            Text(title, color = White, fontSize = 13.sp, textAlign = TextAlign.Center, maxLines = 3, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 8.dp))
        }
        item {
            Chip(
                onClick = remove,
                modifier = Modifier.fillMaxWidth(),
                colors = ChipDefaults.chipColors(backgroundColor = Yellow, contentColor = Black),
                label = { Text("REMOVE", fontWeight = FontWeight.Bold) },
            )
        }
        item { Text("Swipe right to keep it", color = Grey, fontSize = 11.sp) }
    }
}
