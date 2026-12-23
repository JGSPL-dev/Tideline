package uk.co.appsforus.yourfeed.wear

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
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
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.CircularProgressIndicator
import kotlinx.coroutines.delay

// The smaller screens: connect headphones, volume, and remove an episode from the watch.
@Composable
internal fun HeadphonesScreen(onReady: (speaker: Boolean) -> Unit) {
    val ctx = LocalContext.current
    // Carry on by itself once headphones connect (the Bluetooth screen closes itself when one does)
    LaunchedEffect(Unit) {
        while (true) { if (hasHeadphones(ctx)) { onReady(false); break }; delay(1000) }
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
        item { WordBlock("Use watch speaker", { onReady(true) }, Modifier.fillMaxWidth(), Black, White, White) }
    }
}

/**
 * SOUND (from the episode list): headphones or the watch speaker. The choice is kept (Settings.useSpeaker) and the
 * player follows it at once, so the speaker can be used even while headphones are connected, and back again.
 */
@Composable
internal fun SoundScreen() {
    val ctx = LocalContext.current
    val version = rememberStoreVersion()   // redraws when the choice changes, and every 2 s for headphones coming and going
    val onSpeaker = remember(version) { soundOnSpeaker(ctx) }
    val name = remember(version) { headphonesName(ctx) }
    val connected = remember(version) { hasHeadphones(ctx) }
    val hasSpeaker = remember { watchSpeaker(ctx) != null }
    val state = rememberScalingLazyListState()
    // The one in use is filled yellow, the other outlined
    val look = { used: Boolean -> if (used) Triple(Yellow, Black, null) else Triple(Black, White, White) }
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize().background(Black),
        state = state,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        item { Head("Sound", Yellow, 22.sp, 1) }
        item {
            Label(
                if (onSpeaker) "PLAYING ON THE WATCH SPEAKER" else "PLAYING ON ${(name ?: "HEADPHONES").uppercase()}",
                White, 10.sp, align = TextAlign.Center, lines = 2, modifier = Modifier.padding(horizontal = 12.dp),
            )
        }
        // Headphones: the connected pair's name, or CONNECT HEADPHONES (opens Bluetooth) when none are connected
        item {
            val (bg, fg, edge) = look(!onSpeaker)
            WordBlock(if (connected) (name ?: "Headphones") else "Connect headphones", {
                Settings.setUseSpeaker(ctx, false)
                if (!hasHeadphones(ctx)) openBluetooth(ctx)
            }, Modifier.fillMaxWidth(), bg, fg, edge)
        }
        if (hasSpeaker) item {
            val (bg, fg, edge) = look(onSpeaker)
            WordBlock("Watch speaker", { Settings.setUseSpeaker(ctx, true) }, Modifier.fillMaxWidth(), bg, fg, edge)
        }
        item { Label("Swipe right to go back", Grey, 10.sp, bold = false) }
    }
}

@Composable
internal fun VolumeScreen() {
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

@Composable
internal fun RemoveScreen(title: String, remove: () -> Unit) {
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
