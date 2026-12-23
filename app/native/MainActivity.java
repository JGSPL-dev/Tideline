package uk.co.appsforus.yourfeed;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioManager;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.webkit.WebChromeClient;
import android.widget.FrameLayout;

import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.WebViewListener;

// YourFeed: lets videos played inside the app go full screen, turning the phone to landscape
// (Capacitor's own web view closes full-screen video straight away). Copied in by the Android build.
public class MainActivity extends BridgeActivity {
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private OnBackPressedCallback exitFull;
    // Set by the page before a video plays: short clips (mostly Shorts) stay upright in full screen
    private volatile boolean rotateFull = true;
    // Screen stays on while a video plays (the page says so). Full screen counts too until the page has said
    // anything (if its player never reports); a paused video lets the screen dim as usual.
    private volatile boolean pagePlaying = false, pageReported = false;
    private void applyAwake() {
        if (pagePlaying || (fullView != null && !pageReported)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
    // Headphones unplugged or a Bluetooth headset gone: Android says audio is "becoming noisy", so pause
    private BroadcastReceiver noisy;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (bridge == null) return;
        // A crash on the Android side closes the app with no trace the page can see: note what it was (one line
        // and the first few places in our code), then let Android carry on as usual. Read once by takeCrash().
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, e) -> {
            try {
                StringBuilder sb = new StringBuilder(String.valueOf(e)).append(" on ").append(thread.getName());
                StackTraceElement[] st = e.getStackTrace();
                for (int i = 0; i < Math.min(6, st.length); i++) sb.append(" | ").append(st[i]);
                // The real reason is usually at the bottom of the chain (a plugin's error arrives wrapped twice)
                Throwable root = e; while (root.getCause() != null && root.getCause() != root) root = root.getCause();
                if (root != e) {
                    sb.append(" || ROOT ").append(root);
                    StackTraceElement[] rs = root.getStackTrace();
                    for (int i = 0; i < Math.min(5, rs.length); i++) sb.append(" | ").append(rs[i]);
                }
                getSharedPreferences("yourfeed", Context.MODE_PRIVATE).edit()
                    .putString("crash", sb.toString() + " at " + System.currentTimeMillis()).commit();
            } catch (Throwable ignored) {}
            if (previous != null) previous.uncaughtException(thread, e);
        });
        noisy = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction()) || bridge == null) return;
                runOnUiThread(() -> bridge.getWebView().evaluateJavascript("window.yfNoisy && window.yfNoisy()", null));
            }
        };
        ContextCompat.registerReceiver(this, noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
        bridge.getWebView().addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void setRotateFull(boolean landscape) { rotateFull = landscape; }

            // The page says a video is playing (or has stopped): keep the screen on meanwhile. The WebView only
            // does this for the view the video started in, so after re-entering full screen the phone dimmed.
            @JavascriptInterface
            public void keepAwake(boolean on) { pagePlaying = on; pageReported = true; runOnUiThread(() -> applyAwake()); }

            // The page's background colour for Android's status and navigation bars, so they match the app
            @JavascriptInterface
            public void setBars(String hex, boolean dark) {
                final int c;
                try { c = Color.parseColor(hex); } catch (IllegalArgumentException e) { return; }
                runOnUiThread(() -> {
                    getWindow().getDecorView().setBackgroundColor(c);
                    getWindow().setStatusBarColor(c);
                    getWindow().setNavigationBarColor(c);
                    WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
                    bars.setAppearanceLightStatusBars(!dark);
                    bars.setAppearanceLightNavigationBars(!dark);
                });
            }

            // What the last Android-side crash was (see onCreate), once; "" if there wasn't one
            // The YourFeed watch app (WatchLink.java): answers arrive in the page as window.yfWatch(...)
            @JavascriptInterface
            public void watchStatus() { WatchLink w = watchLink(); if (w != null) w.status(); }
            @JavascriptInterface
            public void watchFetch(String json) { WatchLink w = watchLink(); if (w != null) w.fetch(json); }
            @JavascriptInterface
            public void sendToWatch(String json) { WatchLink w = watchLink(); if (w != null) w.send(json); }
            @JavascriptInterface
            public void cancelWatch(String id) { WatchLink w = watchLink(); if (w != null) w.cancel(id); }
            @JavascriptInterface
            public void watchSync(String json) { WatchLink w = watchLink(); if (w != null) w.sync(json); }
            @JavascriptInterface
            public void removeFromWatch(String id) { WatchLink w = watchLink(); if (w != null) w.remove(id); }
            @JavascriptInterface
            public String takeCrash() {
                SharedPreferences prefs = getSharedPreferences("yourfeed", Context.MODE_PRIVATE);
                String what = prefs.getString("crash", "");
                prefs.edit().remove("crash").apply();
                return what;
            }

            // Why the page was last restarted (see onRenderProcessGone below), once; "" if it wasn't
            @JavascriptInterface
            public String takeRestart() {
                SharedPreferences prefs = getSharedPreferences("yourfeed", Context.MODE_PRIVATE);
                String why = prefs.getString("restart", "");
                prefs.edit().remove("restart").apply();
                return why;
            }
        }, "YFNative");
        // If Android stops the page's process (usually to free memory), Capacitor lets the whole app close.
        // Instead: note why, and start the page again. YourFeed then shows the note, and its crash guard
        // pauses whatever source was loading at the time.
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                String why = "stopped";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail != null) {
                    why = detail.didCrash() ? "crashed" : "was closed by Android to free memory";
                }
                Log.e("YourFeed", "Web page process gone: " + why + (fullView != null ? " (in full screen)" : ""));
                if (fullView != null) why += " during a full-screen video";
                getSharedPreferences("yourfeed", Context.MODE_PRIVATE).edit()
                    .putString("restart", why + " at " + System.currentTimeMillis()).apply();
                // Take the full-screen video layer down first, without touching the page (it's gone): restarting
                // with it still attached could close the app instead (28 Nov 2026, crashes in full-screen video)
                runOnUiThread(() -> { dropFullScreen(); recreate(); });
                return true;
            }
        });
        bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullView != null) { callback.onCustomViewHidden(); return; }
                fullCallback = callback;
                ViewGroup decor = (ViewGroup) getWindow().getDecorView();
                // The video sits in a frame that can be dragged down to close it
                FrameLayout frame = new DragToClose();
                frame.setBackgroundColor(Color.BLACK);
                frame.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                fullView = frame;
                decor.addView(frame, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                bridge.getWebView().evaluateJavascript("window.yfVideoEnter && window.yfVideoEnter()", null);
                WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(getWindow(), decor);
                bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsetsCompat.Type.systemBars());
                if (rotateFull) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                exitFull.setEnabled(true);
                applyAwake();
            }

            @Override
            public void onHideCustomView() {
                leaveFullScreen();
            }
        });
        // The keyboard: Android 15 draws apps edge to edge, so it would cover the page instead of shrinking it.
        // Pad the app by the keyboard's height (less the navigation bar the page already sits above),
        // so the page gets smaller and boxes can be scrolled into view above the keyboard.
        final View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            int ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            int nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom;
            int pad = Math.max(0, ime - nav);
            if (v.getPaddingBottom() != pad) v.setPadding(0, 0, 0, pad);
            return insets;
        });
        // Back while a video is full screen: leave full screen first
        exitFull = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() {
                leaveFullScreen();
            }
        };
        getOnBackPressedDispatcher().addCallback(this, exitFull);
    }

    // Full-screen video frame: a firm downward drag closes it (taps and sideways swipes still reach the player)
    private class DragToClose extends FrameLayout {
        private float startX, startY;
        private boolean dragging;
        DragToClose() { super(MainActivity.this); }

        @Override
        public boolean onInterceptTouchEvent(MotionEvent ev) {
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    startX = ev.getRawX(); startY = ev.getRawY(); dragging = false;
                    return false;
                case MotionEvent.ACTION_MOVE:
                    float dy = ev.getRawY() - startY, dx = Math.abs(ev.getRawX() - startX);
                    if (dy > 48 * getResources().getDisplayMetrics().density && dy > dx * 2) { dragging = true; return true; }
                    return false;
                default:
                    return false;
            }
        }

        @Override
        public boolean onTouchEvent(MotionEvent ev) {
            if (!dragging) return ev.getActionMasked() == MotionEvent.ACTION_DOWN;
            float dy = Math.max(0, ev.getRawY() - startY), h = Math.max(1, getHeight());
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_MOVE:
                    setTranslationY(dy);
                    setAlpha(Math.max(0.35f, 1f - dy / h));
                    return true;
                case MotionEvent.ACTION_UP:
                    if (dy > h * 0.18f) { leaveFullScreen(); }
                    else { animate().translationY(0).alpha(1f).setDuration(180).start(); }
                    dragging = false;
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    animate().translationY(0).alpha(1f).setDuration(180).start();
                    dragging = false;
                    return true;
            }
            return true;
        }
    }

    // Full screen torn down without talking to the page: for when the page's process has gone
    private void dropFullScreen() {
        if (fullView == null) return;
        try { ((ViewGroup) getWindow().getDecorView()).removeView(fullView); } catch (Exception ignored) {}
        fullView = null; fullCallback = null; pagePlaying = false;
        try { getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); } catch (Exception ignored) {}
        try { setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED); } catch (Exception ignored) {}
        if (exitFull != null) exitFull.setEnabled(false);
    }

    private void leaveFullScreen() {
        if (fullView == null) return;
        ViewGroup decor = (ViewGroup) getWindow().getDecorView();
        decor.removeView(fullView);
        fullView = null;
        applyAwake();
        new WindowInsetsControllerCompat(getWindow(), decor).show(WindowInsetsCompat.Type.systemBars());
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        if (exitFull != null) exitFull.setEnabled(false);
        try { if (fullCallback != null) fullCallback.onCustomViewHidden(); } catch (Exception e) { Log.e("YourFeed", "Leaving full screen", e); }
        fullCallback = null;
        // Tell the page: it pauses the video and scrolls back to where you were
        try { bridge.getWebView().evaluateJavascript("window.yfVideoExit && window.yfVideoExit()", null); } catch (Exception e) { Log.e("YourFeed", "Leaving full screen", e); }
    }

    private WatchLink watch;
    // Made on first use; Google Play services may be missing (then the page just never hears from a watch)
    private synchronized WatchLink watchLink() {
        if (watch == null) {
            try {
                watch = new WatchLink(this, js -> runOnUiThread(() -> {
                    try { if (bridge != null) bridge.getWebView().evaluateJavascript(js, null); } catch (Throwable ignored) {}
                }));
            } catch (Throwable e) { Log.w("YourFeed", "Watch link unavailable", e); }
        }
        return watch;
    }

    @Override
    public void onDestroy() {
        if (noisy != null) { try { unregisterReceiver(noisy); } catch (Exception ignored) {} noisy = null; }
        if (watch != null) { watch.close(); watch = null; }
        super.onDestroy();
    }
}
