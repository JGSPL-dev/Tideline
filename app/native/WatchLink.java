package uk.co.appsforus.yourfeed;

import android.content.Context;
import android.util.Log;

import com.google.android.gms.tasks.Tasks;
import com.google.android.gms.wearable.CapabilityClient;
import com.google.android.gms.wearable.CapabilityInfo;
import com.google.android.gms.wearable.ChannelClient;
import com.google.android.gms.wearable.MessageClient;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.Node;
import com.google.android.gms.wearable.Wearable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * The phone's side of the YourFeed watch app (wear/). Finds a watch with YourFeed on it (capability
 * "yourfeed_watch"), sends it episode files and details, and passes the watch's answers to the page as
 * window.yfWatch({type: ...}). Nothing goes over the internet: Google Play services carries it between phone
 * and watch over Bluetooth or a shared Wi-Fi network.
 *
 * Messages (path, body): phone → watch "/yf/meta" episode JSON, "/yf/remove" id, "/yf/list" (empty);
 * a channel "/yf/episode/<key>" carries the file (key = SHA-1 of the id). Watch → phone "/yf/saved" id,
 * "/yf/removed" id, "/yf/failed" JSON {id, why}, "/yf/episodes" JSON array of ids. Places: phone → watch "/yf/sync"
 * [{id, posMs, at, played}], watch → phone "/yf/places" (same shape; also sent on pause, at the end and each minute).
 */
public class WatchLink implements MessageClient.OnMessageReceivedListener {
    public interface Page { void run(String js); }

    private static final String TAG = "YourFeedWatch";
    private final Context ctx;
    private final Page page;
    private final ExecutorService bg = Executors.newSingleThreadExecutor();
    // Sends stopped with the ✕ (checked by the copy loop in send(); a stop must not wait behind the send it stops)
    private final java.util.Set<String> stopped = java.util.concurrent.ConcurrentHashMap.newKeySet();

    WatchLink(Context ctx, Page page) {
        this.ctx = ctx.getApplicationContext();
        this.page = page;
        Wearable.getMessageClient(this.ctx).addListener(this);
    }

    void close() {
        try { Wearable.getMessageClient(ctx).removeListener(this); } catch (Throwable ignored) {}
        bg.shutdown();
    }

    private void emit(JSONObject o) {
        page.run("window.yfWatch && window.yfWatch(" + o + ")");
    }

    private void emit(String type, String id, String why) {
        try {
            JSONObject o = new JSONObject().put("type", type);
            if (id != null) o.put("id", id);
            if (why != null) o.put("why", why);
            emit(o);
        } catch (Throwable ignored) {}
    }

    static String key(String id) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-1").digest(id.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : h) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) { return Integer.toHexString(id.hashCode()); }
    }

    /** The nearest watch with the YourFeed watch app on it, or null. */
    private Node watch() throws Exception {
        CapabilityInfo info = Tasks.await(
            Wearable.getCapabilityClient(ctx).getCapability("yourfeed_watch", CapabilityClient.FILTER_REACHABLE),
            10, TimeUnit.SECONDS);
        Node best = null;
        for (Node n : info.getNodes()) { if (n.isNearby()) return n; best = n; }
        return best;
    }

    /** Is a watch there? Answers status, then asks the watch which episodes it holds. */
    void status() {
        bg.execute(() -> {
            try {
                Node n = watch();
                JSONObject o = new JSONObject().put("type", "status").put("connected", n != null);
                if (n != null) o.put("name", n.getDisplayName());
                emit(o);
                if (n != null) Tasks.await(Wearable.getMessageClient(ctx).sendMessage(n.getId(), "/yf/list", new byte[0]), 10, TimeUnit.SECONDS);
            } catch (Throwable e) {
                Log.w(TAG, "status", e);
                emit("status", null, null);
            }
        });
    }

    /** Sends one downloaded episode: its details as a message, then the file over a channel, with progress. */
    void send(String json) {
        bg.execute(() -> {
            String id = null;
            try {
                JSONObject meta = new JSONObject(json);
                id = meta.getString("id");
                stopped.remove(id);
                File f = new File(ctx.getFilesDir(), meta.getString("path"));
                if (!f.isFile()) { emit("failed", id, "the download is missing"); return; }
                Node n = watch();
                if (n == null) { emit("failed", id, "no watch connected"); return; }
                String k = key(id);
                meta.put("key", k).put("bytes", f.length());
                Tasks.await(Wearable.getMessageClient(ctx).sendMessage(n.getId(), "/yf/meta", meta.toString().getBytes(StandardCharsets.UTF_8)), 15, TimeUnit.SECONDS);
                ChannelClient cc = Wearable.getChannelClient(ctx);
                ChannelClient.Channel ch = Tasks.await(cc.openChannel(n.getId(), "/yf/episode/" + k), 20, TimeUnit.SECONDS);
                long total = Math.max(1, f.length()), sent = 0;
                int lastPct = -1;
                byte[] buf = new byte[64 * 1024];
                try (InputStream in = new FileInputStream(f);
                     OutputStream out = Tasks.await(cc.getOutputStream(ch), 20, TimeUnit.SECONDS)) {
                    int r;
                    while ((r = in.read(buf)) > 0) {
                        if (stopped.contains(id)) { Tasks.await(cc.close(ch), 10, TimeUnit.SECONDS); return; }
                        out.write(buf, 0, r);
                        sent += r;
                        int pct = (int) (sent * 100 / total);
                        if (pct != lastPct && pct < 100) {
                            lastPct = pct;
                            emit(new JSONObject().put("type", "progress").put("id", id).put("pct", pct));
                        }
                    }
                    out.flush();
                }
                emit("sent", id, null);
            } catch (Throwable e) {
                Log.w(TAG, "send", e);
                if (id == null || !stopped.remove(id)) emit("failed", id, e.getMessage() != null ? e.getMessage() : "connection lost");
            }
        });
    }

    /**
     * Stops sending an episode (the ✕): ends a Bluetooth send in progress here, and tells the watch to stop
     * downloading it and throw away what it has ("/yf/cancel" {id, key}). Runs on its own thread, not behind a send.
     */
    void cancel(String id) {
        stopped.add(id);
        new Thread(() -> {
            try {
                Node n = watch();
                if (n == null) return;
                JSONObject o = new JSONObject().put("id", id).put("key", key(id));
                Tasks.await(Wearable.getMessageClient(ctx).sendMessage(n.getId(), "/yf/cancel", o.toString().getBytes(StandardCharsets.UTF_8)), 10, TimeUnit.SECONDS);
            } catch (Throwable e) { Log.w(TAG, "cancel", e); }
        }, "yf-watch-cancel").start();
    }

    /**
     * Asks the watch to download the episode itself from the podcast (much faster than sending it over Bluetooth):
     * only the details go from here. The watch reports "/yf/progress" and "/yf/saved", or "/yf/failed" with
     * phone = true, when the page falls back to send().
     */
    void fetch(String json) {
        bg.execute(() -> {
            String id = null;
            try {
                JSONObject meta = new JSONObject(json);
                id = meta.getString("id");
                Node n = watch();
                if (n == null) { emit("failed", id, "no watch connected"); return; }
                meta.put("key", key(id));
                Tasks.await(Wearable.getMessageClient(ctx).sendMessage(n.getId(), "/yf/meta", meta.toString().getBytes(StandardCharsets.UTF_8)), 15, TimeUnit.SECONDS);
                emit(new JSONObject().put("type", "progress").put("id", id).put("pct", 0));
            } catch (Throwable e) {
                Log.w(TAG, "fetch", e);
                emit("failed", id, e.getMessage() != null ? e.getMessage() : "connection lost");
            }
        });
    }

    /** The phone's places for episodes on the watch ("/yf/sync"); the watch answers with its own ("/yf/places"). */
    void sync(String json) {
        bg.execute(() -> {
            try {
                Node n = watch();
                if (n != null) Tasks.await(Wearable.getMessageClient(ctx).sendMessage(n.getId(), "/yf/sync", json.getBytes(StandardCharsets.UTF_8)), 10, TimeUnit.SECONDS);
            } catch (Throwable e) { Log.w(TAG, "sync", e); }
        });
    }

    void remove(String id) {
        bg.execute(() -> {
            try {
                Node n = watch();
                if (n != null) Tasks.await(Wearable.getMessageClient(ctx).sendMessage(n.getId(), "/yf/remove", id.getBytes(StandardCharsets.UTF_8)), 10, TimeUnit.SECONDS);
            } catch (Throwable e) { Log.w(TAG, "remove", e); }
        });
    }

    @Override
    public void onMessageReceived(MessageEvent e) {
        try {
            String body = new String(e.getData(), StandardCharsets.UTF_8);
            switch (e.getPath()) {
                case "/yf/saved": emit("saved", body, null); break;
                case "/yf/progress": {
                    JSONObject o = new JSONObject(body);
                    emit(new JSONObject().put("type", "progress").put("id", o.optString("id")).put("pct", o.optInt("pct")));
                    break;
                }
                case "/yf/removed": emit("removed", body, null); break;
                case "/yf/failed": {
                    JSONObject o = new JSONObject(body);
                    emit(new JSONObject().put("type", "failed").put("id", o.optString("id"))
                        .put("why", o.optString("why", "the watch couldn't save it")).put("phone", o.optBoolean("phone")));
                    break;
                }
                case "/yf/places": emit(new JSONObject().put("type", "places").put("places", new JSONArray(body))); break;
                case "/yf/crash": { JSONObject c = new JSONObject(body); emit(new JSONObject().put("type", "crash").put("text", c.optString("text")).put("at", c.optLong("at"))); break; }
                case "/yf/episodes": emit(new JSONObject().put("type", "list").put("ids", new JSONArray(body))); break;
                default: break;
            }
        } catch (Throwable t) { Log.w(TAG, "message", t); }
    }
}
