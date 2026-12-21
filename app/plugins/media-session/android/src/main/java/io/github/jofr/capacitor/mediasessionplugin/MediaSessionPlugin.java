package io.github.jofr.capacitor.mediasessionplugin;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.IBinder;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Base64;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@CapacitorPlugin(name = "MediaSession")
public class MediaSessionPlugin extends Plugin {
    private static final String TAG = "MediaSessionPlugin";

    private boolean startServiceOnlyDuringPlayback = true;

    private String title = "";
    private String artist = "";
    private String album = "";
    private Bitmap artwork = null;
    private String playbackState = "none";
    private double duration = 0.0;
    private double position = 0.0;
    private double playbackRate = 1.0;
    private final Map<String, PluginCall> actionHandlers = new HashMap<>();

    private MediaSessionService service = null;

    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName componentName, IBinder iBinder) {
            MediaSessionService.LocalBinder binder = (MediaSessionService.LocalBinder) iBinder;
            service = binder.getService();
            Intent intent = new Intent(getActivity(), getActivity().getClass());
            service.connectAndInitialize(MediaSessionPlugin.this, intent);
            updateServiceMetadata();
            updateServicePlaybackState();
            updateServicePositionState();
        }

        @Override
        public void onServiceDisconnected(ComponentName componentName) {
            Log.d(TAG, "Disconnected from MediaSessionService");
        }
    };

    @Override
    public void load() {
        super.load();

        final String foregroundServiceConfig = getConfig().getString("foregroundService", "");
        if (foregroundServiceConfig.equals("always")) {
            startServiceOnlyDuringPlayback = false;
        }

        if (!startServiceOnlyDuringPlayback) {
            startMediaService();
        }
    }

    // YourFeed fork: the service is stopped a few seconds after playback ends, not at once, so the next episode in a
    // queue (often started with the screen off) reuses it. Android 12+ refuses to start a foreground service from the
    // background (ForegroundServiceStartNotAllowedException, which closed the app).
    private final android.os.Handler stopper = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable stopLater = () -> {
        if (service != null && !(playbackState.equals("playing") || playbackState.equals("paused"))) {
            try { getContext().unbindService(serviceConnection); } catch (Throwable e) { Log.w(TAG, "unbind", e); }
            service = null;
        }
    };

    public void startMediaService() {
        Intent intent = new Intent(getActivity(), MediaSessionService.class);
        intent.putExtra(MediaSessionService.FROM_PLUGIN, true);
        try {
            ContextCompat.startForegroundService(getContext(), intent);
        } catch (Throwable e) {
            // Not allowed from the background: play on without the foreground service rather than close the app
            Log.w(TAG, "Couldn't start the playback service in the foreground", e);
        }
        getContext().bindService(intent, serviceConnection, Context.BIND_AUTO_CREATE);
    }

    private void updateServiceMetadata() {
        service.setTitle(title);
        service.setArtist(artist);
        service.setAlbum(album);
        service.setArtwork(artwork);
        service.update();
    }


    private Bitmap urlToBitmap(String url) throws IOException {
        final boolean blobUrl = url.startsWith("blob:");
        if (blobUrl) {
            Log.i(TAG, "Converting Blob URLs to Bitmap for media artwork is not yet supported");
        }

        final boolean httpUrl = url.startsWith("http");
        if (httpUrl) {
            // YourFeed: time limits, and the picture read in full first so it can be shrunk (a huge artwork file
            // could use up memory). A failure is thrown and caught by setMetadata: no artwork, no crash.
            HttpURLConnection connection = (HttpURLConnection) (new URL(url)).openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(8000);
            connection.setDoInput(true);
            connection.connect();
            try (InputStream inputStream = connection.getInputStream()) {
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[16384]; int n, total = 0;
                while ((n = inputStream.read(buf)) != -1) {
                    total += n; if (total > 8 * 1024 * 1024) throw new IOException("Artwork too large");
                    out.write(buf, 0, n);
                }
                return decodeSmall(out.toByteArray());
            } finally { connection.disconnect(); }
        }

        int base64Index = url.indexOf(";base64,");
        if (base64Index != -1) {
            String base64Data = url.substring(base64Index + 8);
            byte[] decoded = Base64.decode(base64Data, Base64.DEFAULT);
            return decodeSmall(decoded);
        }

        return null;
    }

    // Lock-screen artwork never needs more than about 512 px: decode at a fraction of a bigger picture's size
    private static Bitmap decodeSmall(byte[] data) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
        int sample = 1;
        while (bounds.outWidth / (sample * 2) >= 512 && bounds.outHeight / (sample * 2) >= 512) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        return BitmapFactory.decodeByteArray(data, 0, data.length, opts);
    }

    @PluginMethod
    public void setMetadata(PluginCall call) throws JSONException, IOException {
        title = call.getString("title", title);
        artist = call.getString("artist", artist);
        album = call.getString("album", album);

        // YourFeed: offline (a downloaded episode) the artwork can't be fetched; that used to throw out of here and
        // close the app every time play was pressed (29 Nov 2026). Now any failure just means no artwork.
        final JSArray artworkArray = call.getArray("artwork");
        if (artworkArray != null) {
            this.artwork = null;
            try {
                final List<JSONObject> artworkList = artworkArray.toList();
                for (JSONObject artwork : artworkList) {
                    String src = artwork.optString("src", null);
                    if (src == null) continue;
                    try {
                        Bitmap b = urlToBitmap(src);
                        if (b != null) { this.artwork = b; break; }
                    } catch (Throwable e) {
                        Log.w(TAG, "Couldn't load media artwork: " + e);
                    }
                }
            } catch (Throwable e) {
                Log.w(TAG, "Couldn't read media artwork list: " + e);
            }
        }

        if (service != null) { updateServiceMetadata(); };
        call.resolve();
    }

    // YourFeed fork: the episode plays in the page, and Android freezes a WebView's page process once it's out of sight
    // and nothing has played for a while. A headphone or lock-screen "play" then waited until the app was opened. While
    // an episode is loaded (playing or paused), the page process is kept at "important" even when not visible; once
    // playback ends it goes back to the normal setting.
    private Boolean pageAwake = null;
    private void keepPageAwake(boolean on) {
        if (pageAwake != null && pageAwake == on) return;
        pageAwake = on;
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) return;
        try {
            getActivity().runOnUiThread(() -> {
                try {
                    android.webkit.WebView w = getBridge().getWebView();
                    if (w != null) w.setRendererPriorityPolicy(
                        on ? android.webkit.WebView.RENDERER_PRIORITY_IMPORTANT : android.webkit.WebView.RENDERER_PRIORITY_BOUND, !on);
                } catch (Throwable e) { Log.w(TAG, "renderer priority", e); }
            });
        } catch (Throwable e) { Log.w(TAG, "renderer priority", e); }
    }

    private void updateServicePlaybackState() {
        if (playbackState.equals("playing")) {
            service.setPlaybackState(PlaybackStateCompat.STATE_PLAYING);
            service.update();
        } else if (playbackState.equals("paused")) {
            service.setPlaybackState(PlaybackStateCompat.STATE_PAUSED);
            service.update();
        } else {
            service.setPlaybackState(PlaybackStateCompat.STATE_NONE);
            service.update();
        }
    }

    @PluginMethod
    public void setPlaybackState(PluginCall call) {
        playbackState = call.getString("playbackState", playbackState);

        final boolean playback = playbackState.equals("playing") || playbackState.equals("paused");
        keepPageAwake(playback);
        stopper.removeCallbacks(stopLater);
        if (startServiceOnlyDuringPlayback && service == null && playback) {
            startMediaService();
        } else if (service != null) {
            updateServicePlaybackState();
            if (startServiceOnlyDuringPlayback && !playback) stopper.postDelayed(stopLater, 5000);
        }
        call.resolve();
    }

    private void updateServicePositionState() {
        service.setDuration(Math.round(duration * 1000));
        service.setPosition(Math.round(position * 1000));
        float playbackSpeed = playbackRate == 0.0 ? (float) 1.0 : (float) playbackRate;
        service.setPlaybackSpeed(playbackSpeed);
        service.update();
    }

    @PluginMethod
    public void setPositionState(PluginCall call) {
        duration = call.getDouble("duration", 0.0);
        position = call.getDouble("position", 0.0);
        playbackRate = call.getFloat("playbackRate", 1.0F);

        if (service != null) { updateServicePositionState(); };
        call.resolve();
    }

    @PluginMethod(returnType = PluginMethod.RETURN_CALLBACK)
    public void setActionHandler(PluginCall call) {
        call.setKeepAlive(true);
        actionHandlers.put(call.getString("action"), call);

        if (service != null) { service.updatePossibleActions(); };
    }

    public boolean hasActionHandler(String action) {
        return actionHandlers.containsKey(action) && !actionHandlers.get(action).getCallbackId().equals(PluginCall.CALLBACK_ID_DANGLING);
    }

    public void actionCallback(String action) {
        actionCallback(action, new JSObject());
    }

    public void actionCallback(String action, JSObject data) {
        PluginCall call = actionHandlers.get(action);
        if (call != null && !call.getCallbackId().equals(PluginCall.CALLBACK_ID_DANGLING)) {
            data.put("action", action);
            call.resolve(data);
        } else {
            Log.d(TAG, "No handler for action " + action);
        }
    }
}
