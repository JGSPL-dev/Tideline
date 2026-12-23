package uk.co.appsforus.yourfeed.wear

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.coroutines.resume

/**
 * Downloads an episode straight from the podcast onto the watch. Sending the file from the phone goes over
 * Bluetooth (about 40% of an episode in 5 minutes in testing), so the watch asks Android for its fast
 * Wi-Fi connection and fetches the file itself; without Wi-Fi it uses whatever connection the watch has. Resumes
 * where it stopped if it's interrupted (Range), and reports progress to the phone ("/yf/progress").
 * If it can't download at all it tells the phone ("/yf/failed" with phone = true), which then sends the file itself.
 */
class FetchWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    companion object {
        fun start(ctx: Context, key: String) {
            val req = OneTimeWorkRequestBuilder<FetchWorker>()
                .setInputData(workDataOf("key" to key))
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .setBackoffCriteria(androidx.work.BackoffPolicy.LINEAR, 15, java.util.concurrent.TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(ctx).enqueueUniqueWork("fetch-$key", ExistingWorkPolicy.KEEP, req)
        }
    }

    private val wifi = WifiHold(ctx)

    override suspend fun getForegroundInfo(): ForegroundInfo {
        val nm = applicationContext.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(NotificationChannel("fetch", "Downloads", NotificationManager.IMPORTANCE_LOW))
        }
        val n = NotificationCompat.Builder(applicationContext, "fetch")
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Downloading an episode")
            .setOngoing(true)
            .build()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ForegroundInfo(71, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else ForegroundInfo(71, n)
    }

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val ctx = applicationContext
        val key = inputData.getString("key") ?: return@withContext Result.failure()
        val meta = Store.meta(ctx, key) ?: return@withContext Result.failure()
        val id = meta.optString("id")
        val f = Store.fileFor(ctx, key)
        try {
            val net = withTimeoutOrNull(15_000) { wifi.get() }
            download(meta, f, net) { pct -> Store.setProgress(ctx, id, pct); tellPhone(ctx, "/yf/progress", JSONObject().put("id", id).put("pct", pct).toString()) }
            Store.fileDone(ctx, key)
            Store.clearProgress(ctx, id)
            Store.finish(ctx, key)?.let { tellPhone(ctx, "/yf/saved", it) }
            Result.success()
        } catch (e: Exception) {
            // Stopped from the phone (the work was cancelled): nothing to report, the phone already knows
            if (e is kotlinx.coroutines.CancellationException || isStopped) throw e
            // Two more tries (each carries on where the last stopped), then the phone is told and stops waiting
            if (runAttemptCount < 2 && e !is NoRoom) return@withContext Result.retry()
            Store.clearProgress(ctx, id)
            File(f.path + ".part").delete()
            tellPhone(ctx, "/yf/failed", JSONObject().put("id", id)
                .put("why", if (e is NoRoom) "the watch is full" else "the watch couldn't download it")
                .put("phone", e !is NoRoom).toString())
            Result.failure()
        } finally {
            wifi.release()
        }
    }

    class NoRoom : IOException("the watch is full")

    private fun download(meta: JSONObject, f: File, net: Network?, progress: (Int) -> Unit) {
        val part = File(f.path + ".part")
        f.parentFile?.mkdirs()
        var url = URL(meta.getString("url").replaceFirst(Regex("^http://", RegexOption.IGNORE_CASE), "https://"))
        var hops = 0
        while (true) {
            val have = part.length()
            val conn = ((net?.openConnection(url)) ?: url.openConnection()) as HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 20_000
            conn.readTimeout = 30_000
            conn.setRequestProperty("User-Agent", "YourFeed/0.3 (Wear OS)")
            if (have > 0) conn.setRequestProperty("Range", "bytes=$have-")
            val code = conn.responseCode
            if (code in 300..399) {
                val loc = conn.getHeaderField("Location") ?: throw IOException("redirect without an address")
                conn.disconnect()
                url = URL(url, loc)
                if (url.protocol == "http") url = URL("https" + url.toString().substring(4))
                if (++hops > 8) throw IOException("too many redirects")
                continue
            }
            if (code == 416 && have > 0) { conn.disconnect(); break }   // already complete
            if (code !in 200..299) { conn.disconnect(); throw IOException("HTTP $code") }
            val append = code == 206 && have > 0
            val start = if (append) have else 0L
            val total = start + conn.contentLengthLong.coerceAtLeast(0)
            // Leave at least 50 MB free on the watch
            if (total > 0 && applicationContext.filesDir.usableSpace < (total - start) + 50L * 1024 * 1024) { conn.disconnect(); throw NoRoom() }
            var got = start
            var last = -1
            FileOutputStream(part, append).use { out ->
                conn.inputStream.use { inp ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (isStopped) throw IOException("stopped")
                        val r = inp.read(buf)
                        if (r < 0) break
                        out.write(buf, 0, r)
                        got += r
                        if (total > 0) {
                            val pct = (got * 100 / total).toInt().coerceIn(0, 99)
                            if (pct >= last + 5) { last = pct; progress(pct) }
                        }
                    }
                }
            }
            conn.disconnect()
            // The connection can simply end part-way: never keep a short file as if it were whole. The retry carries on
            // from where it stopped (Range), so a dropped connection costs only the rest of the file.
            if (total > 0 && part.length() < total) throw IOException("download stopped early (${part.length()} of $total bytes)")
            break
        }
        if (part.length() == 0L) throw IOException("empty file")
        f.delete()
        if (!part.renameTo(f)) throw IOException("couldn't save the file")
    }
}

/** Asks Android for the watch's Wi-Fi (it is normally switched off while the phone is near) and lets it go after. */
class WifiHold(private val ctx: Context) {
    private var cb: ConnectivityManager.NetworkCallback? = null
    private val cm get() = ctx.getSystemService(ConnectivityManager::class.java)

    suspend fun get(): Network? = suspendCancellableCoroutine { cont ->
        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .build()
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { if (cont.isActive) cont.resume(network) }
            override fun onUnavailable() { if (cont.isActive) cont.resume(null) }
        }
        cb = callback
        try { cm.requestNetwork(req, callback) } catch (e: Exception) { if (cont.isActive) cont.resume(null) }
    }

    fun release() {
        cb?.let { runCatching { cm.unregisterNetworkCallback(it) } }
        cb = null
    }
}
