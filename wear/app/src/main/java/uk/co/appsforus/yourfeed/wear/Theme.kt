package uk.co.appsforus.yourfeed.wear

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.TextUnit
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Text

// The YourFeed look on the watch: colours, fonts (Anton and Space Mono, in res/font) and the square blocks used for
// buttons, as in the phone app.
// YourFeed brand: yellow #FFE600, black and white, with the hot pink of the Colourful look. Anton for headlines,
// Space Mono for labels and tags (the same fonts as the phone app, in res/font). Square blocks, not rounded pills.
internal val Yellow = Color(0xFFFFE600)
internal val Hot = Color(0xFFFF6FB5)
internal val Black = Color(0xFF000000)
internal val White = Color(0xFFFFFFFF)
internal val Grey = Color(0xFF9A9A9A)
internal val DarkGrey = Color(0xFF222222)
private val Anton = FontFamily(Font(R.font.anton))
private val Mono = FontFamily(Font(R.font.space_mono), Font(R.font.space_mono_bold, FontWeight.Bold))
internal val Sharp: Shape = RoundedCornerShape(3.dp)

/** A headline in Anton capitals. */
@Composable
internal fun Head(text: String, color: Color = White, size: TextUnit = 16.sp, lines: Int = 2, modifier: Modifier = Modifier, align: TextAlign? = null) =
    Text(text.uppercase(), color = color, fontFamily = Anton, fontSize = size, lineHeight = size * 1.08f, maxLines = lines,
        overflow = TextOverflow.Ellipsis, modifier = modifier, textAlign = align)

/** A label or tag in Space Mono. */
@Composable
internal fun Label(text: String, color: Color = White, size: TextUnit = 11.sp, bold: Boolean = true, modifier: Modifier = Modifier, align: TextAlign? = null, lines: Int = 1) =
    Text(text, color = color, fontFamily = Mono, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal, fontSize = size,
        letterSpacing = 0.5.sp, maxLines = lines, overflow = TextOverflow.Ellipsis, modifier = modifier, textAlign = align)

/** A square YourFeed button: a coloured block with a word (or a drawing) in it. */
@Composable
internal fun Block(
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
internal fun WordBlock(word: String, onClick: () -> Unit, modifier: Modifier = Modifier, bg: Color = Yellow, fg: Color = Black, border: Color? = null) =
    Block(onClick, modifier.height(40.dp), bg, fg, border) { Head(word, fg, 15.sp, 1) }

/** The wordmark: YOURFEED in Anton on a slightly tilted yellow block, like the phone app's rail. */
@Composable
internal fun Wordmark() {
    Box(Modifier.rotate(-3f).background(Yellow).padding(horizontal = 10.dp, vertical = 1.dp)) {
        Text("YOURFEED", color = Black, fontFamily = Anton, fontSize = 20.sp, letterSpacing = 0.5.sp)
    }
}
