package uk.co.appsforus.yourfeed.wear

import android.content.ComponentName
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.shape.CutCornerShape
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.DisposableEffect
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

// YourFeed brand: yellow #FFE600, black and white, with the hot pink of the Colourful look. Anton for headlines,
// Space Mono for labels and tags (the same fonts as the phone app, in res/font). Square blocks, not rounded pills.
private val Yellow = Color(0xFFFFE600)
private val Hot = Color(0xFFFF6FB5)
private val Black = Color(0xFF000000)
private val White = Color(0xFFFFFFFF)
private val Grey = Color(0xFF9A9A9A)
private val DarkGrey = Color(0xFF222222)
private val Anton = FontFamily(Font(R.font.anton))
private val Mono = FontFamily(Font(R.font.space_mono), Font(R.font.space_mono_bold, FontWeight.Bold))
private val Sharp: Shape = RoundedCornerShape(3.dp)

/** A headline in Anton capitals. */
@Composable
private fun Head(text: String, color: Color = White, size: TextUnit = 16.sp, lines: Int = 2, modifier: Modifier = Modifier, align: TextAlign? = null) =
    Text(text.uppercase(), color = color, fontFamily = Anton, fontSize = size, lineHeight = size * 1.08f, maxLines = lines,
        overflow = TextOverflow.Ellipsis, modifier = modifier, textAlign = align)

/** A label or tag in Space Mono. */
@Composable
private fun Label(text: String, color: Color = White, size: TextUnit = 11.sp, bold: Boolean = true, modifier: Modifier = Modifier, align: TextAlign? = null, lines: Int = 1) =
    Text(text, color = color, fontFamily = Mono, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal, fontSize = size,
        letterSpacing = 0.5.sp, maxLines = lines, overflow = TextOverflow.Ellipsis, modifier = modifier, textAlign = align)

/** A square YourFeed button: a coloured block with a word (or a drawing) in it. */
@Composable
private fun Block(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    bg: Color = Yellow,
    fg: Color = Black,
    border: Color? = null,
    content: @Composable () -> Unit,
) {
    Box(
        modifier = modifier
            .clip(Sharp)
            .background(bg)
            .then(if (border != null) Modifier.border(2.dp, border, Sharp) else Modifier)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { content() }
}

@Composable
private fun WordBlock(word: String, onClick: () -> Unit, modifier: Modifier = Modifier, bg: Color = Yellow, fg: Color = Black, border: Color? = null) =
    Block(onClick, modifier.height(40.dp), bg, fg, border) { Head(word, fg, 15.sp, 1) }

/** The wordmark: YOURFEED in Anton on a slightly tilted yellow block, like the phone app's rail. */
@Composable
private fun Wordmark() {
    Box(Modifier.rotate(-3f).background(Yellow).padding(horizontal = 10.dp, vertical = 1.dp)) {
        Text("YOURFEED", color = Black, fontFamily = Anton, fontSize = 20.sp, letterSpacing = 0.5.sp)
    }
}

private val SPEEDS = listOf(1f, 1.25f, 1.5f, 2f)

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

/**
 * A number that changes whenever the stored episodes, downloads or places change (and every 2 s as a safety net), so
 * the list redraws while nothing is playing: download progress, a finished download, an episode removed.
 */
@Composable
private fun rememberStoreVersion(): Int {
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
private fun start(ctx: android.content.Context, c: MediaController?, e: Episode) {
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
                if (hasHeadphones(ctx) || Ctl.c?.currentMediaItem?.mediaId == e.id) { start(ctx, Ctl.c, e); nav.navigate("player") }
                else nav.navigate("headphones/${android.net.Uri.encode(e.id)}")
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
    // Read again whenever the store changes, so downloads and episodes arriving from the phone show by themselves
    val version = rememberStoreVersion()
    val list = remember(version) { Episodes.all(ctx) }
    val downloading = remember(version) { Store.downloading(ctx) }
    val state = rememberScalingLazyListState()
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize().background(Black),
        state = state,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        item { Box(Modifier.padding(bottom = 4.dp)) { Wordmark() } }
        items(list.size) { i ->
            val e = list[i]
            val pos = if (now.id == e.id) now.pos else Places.position(ctx, e.id)
            val played = Places.played(ctx, e.id) && now.id != e.id
            // The real file's length once known; the feed's stated length until then
            val len = Places.duration(ctx, e.id).takeIf { it > 0 } ?: e.lengthMs
            val tag = when {
                now.id == e.id && now.playing -> "PLAYING"
                played -> "PLAYED"
                pos > 0 -> "${((len - pos).coerceAtLeast(0) / 60_000) + 1} MIN LEFT"
                else -> "NEW · ${(len + 30_000) / 60_000} MIN"
            }
            // Slabs cycle yellow / pink / black as on the phone; played ones turn white
            val (bg, fg, edge) = when {
                played -> Triple(White, Color(0xFF555555), null)
                i % 3 == 0 -> Triple(Yellow, Black, null)
                i % 3 == 1 -> Triple(Hot, Black, null)
                else -> Triple(Black, White, Yellow)
            }
            // Tap plays; a long press offers to remove it from the watch
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(Sharp)
                    .background(bg)
                    .then(if (edge != null) Modifier.border(2.dp, edge, Sharp) else Modifier)
                    .combinedClickable(onClick = { open(e) }, onLongClick = { if (e.id != "yf-test-tones") askRemove(e) })
                    .padding(horizontal = 12.dp, vertical = 9.dp),
            ) {
                Column {
                    Label(e.show.uppercase(), fg, 10.sp)
                    Head(e.title, fg, 15.sp, 3)
                    Spacer(Modifier.height(4.dp))
                    // The tag: a small block in the slab's opposite colour
                    Box(Modifier.background(if (fg == White) Yellow else Black).padding(horizontal = 5.dp, vertical = 1.dp)) {
                        Label(tag, if (fg == White) Black else bg.takeIf { it != White } ?: White, 10.sp)
                    }
                }
            }
        }
        // Episodes the watch is still downloading
        items(downloading) { (title, pct) ->
            Box(
                modifier = Modifier.fillMaxWidth().clip(Sharp).border(2.dp, DarkGrey, Sharp)
                    .padding(horizontal = 12.dp, vertical = 9.dp),
            ) {
                Column {
                    Head(title, Grey, 14.sp, 2)
                    Spacer(Modifier.height(5.dp))
                    Box(Modifier.fillMaxWidth().height(5.dp).background(DarkGrey)) {
                        Box(Modifier.fillMaxWidth(pct.coerceIn(0, 100) / 100f).height(5.dp).background(Yellow))
                    }
                    Spacer(Modifier.height(3.dp))
                    Label("DOWNLOADING $pct%", Yellow, 10.sp)
                }
            }
        }
        item {
            Label(
                if (list.size == 1 && list[0].id == "yf-test-tones") "Send episodes from YourFeed on your phone: open an episode and tap SEND TO WATCH."
                else "Hold an episode to remove it from the watch.",
                Grey, 10.sp, bold = false, align = TextAlign.Center, lines = 4,
                modifier = Modifier.padding(top = 6.dp, start = 14.dp, end = 14.dp),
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
            strokeWidth = 7.dp,
        )
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(horizontal = 28.dp)) {
            Label((e?.show ?: "YourFeed").uppercase(), Hot, 10.sp)
            Head(e?.title ?: "Nothing playing", White, 15.sp, 2, align = TextAlign.Center)
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Block({ Ctl.c?.seekBack() }, Modifier.size(40.dp), DarkGrey, White) { Label("-15", White, 12.sp) }
                Block({ Ctl.c?.let { if (now.playing) it.pause() else it.play() } }, Modifier.size(56.dp), Yellow, Black) { PlayPauseIcon(now.playing) }
                Block({ Ctl.c?.seekForward() }, Modifier.size(40.dp), DarkGrey, White) { Label("+30", White, 12.sp) }
            }
            Spacer(Modifier.height(5.dp))
            Label("${clock(now.pos)} / ${clock(now.dur)}", Grey, 10.sp)
            Spacer(Modifier.height(5.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                // Speed: tap to step 1X, 1.25X, 1.5X, 2X
                Block({ Ctl.c?.setPlaybackSpeed(nextSpeed(now.speed)) }, Modifier.height(28.dp).width(52.dp), Black, White, White) {
                    Label(speedWord(now.speed), White, 11.sp)
                }
                // Volume: its own screen with + / − (not every watch has a turning bezel)
                Block(openVolume, Modifier.height(28.dp).width(52.dp), Black, White, White) { Label("VOL", White, 11.sp) }
            }
        }
    }
}

private fun speedWord(s: Float) = if (s == s.toInt().toFloat()) "${s.toInt()}X" else "${s}X"
private fun nextSpeed(s: Float): Float = SPEEDS[(SPEEDS.indexOfFirst { kotlin.math.abs(it - s) < 0.01f } + 1).mod(SPEEDS.size)]

/** A play triangle or pause bars, drawn so no icon library is needed. */
@Composable
private fun PlayPauseIcon(playing: Boolean) {
    Canvas(Modifier.size(24.dp)) {
        val w = size.width
        val h = size.height
        if (playing) {
            drawRect(Black, Offset(w * 0.16f, h * 0.08f), Size(w * 0.24f, h * 0.84f))
            drawRect(Black, Offset(w * 0.60f, h * 0.08f), Size(w * 0.24f, h * 0.84f))
        } else {
            val p = Path().apply { moveTo(w * 0.2f, h * 0.06f); lineTo(w * 0.92f, h * 0.5f); lineTo(w * 0.2f, h * 0.94f); close() }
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
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        item { Head("Headphones", Yellow, 22.sp, 1) }
        item { Label("Connect Bluetooth headphones to listen.", White, 11.sp, bold = false, align = TextAlign.Center, lines = 3, modifier = Modifier.padding(horizontal = 10.dp)) }
        item { WordBlock("Connect", { openBluetooth(ctx) }, Modifier.fillMaxWidth()) }
        item { WordBlock("Use watch speaker", onReady, Modifier.fillMaxWidth(), Black, White, White) }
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
            indicatorColor = Hot, trackColor = DarkGrey, strokeWidth = 7.dp,
        )
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Head("Volume", Hot, 16.sp, 1)
            Head("$level / $max", White, 30.sp, 1)
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Block({ step(false) }, Modifier.size(52.dp), DarkGrey, White) { Head("−", White, 26.sp, 1) }
                Block({ step(true) }, Modifier.size(52.dp), Yellow, Black) { Head("+", Black, 26.sp, 1) }
            }
            Spacer(Modifier.height(6.dp))
            Label("Swipe right to go back", Grey, 10.sp, bold = false)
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
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        item { Head("Remove from watch?", Hot, 18.sp, 2, align = TextAlign.Center) }
        item { Label(title, White, 11.sp, bold = false, align = TextAlign.Center, lines = 3, modifier = Modifier.padding(horizontal = 10.dp)) }
        item { WordBlock("Remove", remove, Modifier.fillMaxWidth(), Hot, Black) }
        item { Label("Swipe right to keep it", Grey, 10.sp, bold = false) }
    }
}
