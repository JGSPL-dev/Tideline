package uk.co.appsforus.yourfeed.wear

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.CircularProgressIndicator
import kotlinx.coroutines.delay

// The player: progress ring, −15 / play / +30, time, speed, and a VOL button (not every watch has a turning bezel).
private val SPEEDS = listOf(1f, 1.25f, 1.5f, 2f)

@Composable
internal fun PlayerScreen(openVolume: () -> Unit) {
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
