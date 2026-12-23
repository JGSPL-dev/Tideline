package uk.co.appsforus.yourfeed.wear

import android.content.Context
import android.content.Intent
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.provider.Settings

/** Wear OS expects headphones for media. Is a Bluetooth (or wired) headset connected? */
fun hasHeadphones(ctx: Context): Boolean = headphones(ctx) != null

/** The connected headphones' name (as the watch shows it), or null when there are none. */
fun headphonesName(ctx: Context): String? = headphones(ctx)?.productName?.toString()?.takeIf { it.isNotBlank() }

/**
 * Where the sound is going right now: the watch speaker when it's chosen (and the watch has one), or when no headphones
 * are connected; otherwise the headphones. The SOUND button and the Sound screen both show this.
 */
fun soundOnSpeaker(ctx: Context): Boolean =
    (uk.co.appsforus.yourfeed.wear.Settings.useSpeaker(ctx) && watchSpeaker(ctx) != null) || !hasHeadphones(ctx)

/** The watch's own speaker, if it has one. */
fun watchSpeaker(ctx: Context): AudioDeviceInfo? =
    ctx.getSystemService(AudioManager::class.java)?.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        ?.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }

private fun headphones(ctx: Context): AudioDeviceInfo? {
    val am = ctx.getSystemService(AudioManager::class.java) ?: return null
    val kinds = mutableSetOf(
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET,
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        kinds += AudioDeviceInfo.TYPE_BLE_HEADSET
        kinds += AudioDeviceInfo.TYPE_BLE_SPEAKER
    }
    return am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).firstOrNull { it.type in kinds }
}

/** The watch's Bluetooth screen, showing only devices to connect and closing itself once one connects. */
fun openBluetooth(ctx: Context) {
    val i = Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        .putExtra("EXTRA_CONNECTION_ONLY", true)
        .putExtra("EXTRA_CLOSE_ON_CONNECT", true)
        .putExtra("android.bluetooth.devicepicker.extra.FILTER_TYPE", 1)
    try { ctx.startActivity(i) } catch (e: Exception) { /* no Bluetooth screen: nothing to open */ }
}

/** Turns the volume up or down a step (the bezel or crown on the player screen). */
fun stepVolume(ctx: Context, up: Boolean) {
    val am = ctx.getSystemService(AudioManager::class.java) ?: return
    am.adjustStreamVolume(
        AudioManager.STREAM_MUSIC,
        if (up) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER,
        AudioManager.FLAG_SHOW_UI,
    )
}
