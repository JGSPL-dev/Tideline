package uk.co.appsforus.yourfeed.wear

import android.content.Context

/**
 * Notes a crash before Android closes the app, so it can be sent to the phone (it shows in Source health's
 * "Recent app problems"). Installed by the activity and both services; only the first install counts.
 */
object CrashLog {
    @Volatile private var installed = false

    fun install(ctx: Context) {
        if (installed) return
        installed = true
        val app = ctx.applicationContext
        val before = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            runCatching {
                val root = generateSequence(e) { it.cause }.last()
                val lines = e.stackTrace.take(6).joinToString("\n  at ")
                val text = "${e.javaClass.simpleName}: ${e.message}\n  at $lines" +
                    (if (root !== e) "\nCaused by ${root.javaClass.simpleName}: ${root.message}" else "") + "\nThread: ${t.name}"
                app.getSharedPreferences("crash", Context.MODE_PRIVATE).edit()
                    .putString("text", text.take(1500)).putLong("at", System.currentTimeMillis()).commit()
            }
            before?.uncaughtException(t, e)
        }
    }

    /** The last crash note, once (cleared when taken). */
    fun take(ctx: Context): String? {
        val p = ctx.getSharedPreferences("crash", Context.MODE_PRIVATE)
        val text = p.getString("text", null) ?: return null
        val at = p.getLong("at", 0L)
        p.edit().clear().apply()
        return org.json.JSONObject().put("text", text).put("at", at).toString()
    }
}
