package uk.co.appsforus.yourfeed.wear

import androidx.compose.foundation.background
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState

// The first screen: episodes on the watch (tap to play, hold to remove) and any still downloading.
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun EpisodeList(open: (Episode) -> Unit, askRemove: (Episode) -> Unit, openSound: () -> Unit) {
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
        // Where the sound goes; tap to change it (re-read with the list every 2 s, so headphones coming and going show)
        item {
            val word = remember(version) {
                when { Settings.useSpeaker(ctx) -> "WATCH SPEAKER"; hasHeadphones(ctx) -> "HEADPHONES"; else -> "NO HEADPHONES" }
            }
            Block(openSound, Modifier.height(30.dp).padding(horizontal = 18.dp).fillMaxWidth(), Black, White, White) {
                Label("SOUND · $word", White, 10.sp)
            }
        }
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
                    .combinedClickable(onClick = { open(e) }, onLongClick = { askRemove(e) })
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
                if (list.isEmpty() && downloading.isEmpty()) "Nothing on your watch yet. In YourFeed on your phone, open an episode and tap SEND TO WATCH."
                else "Hold an episode to remove it from the watch.",
                Grey, 10.sp, bold = false, align = TextAlign.Center, lines = 4,
                modifier = Modifier.padding(top = 6.dp, start = 14.dp, end = 14.dp),
            )
        }
    }
}
