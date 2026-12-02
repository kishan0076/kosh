package com.kosh.app;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * Kosh's native shell — Capacitor's BridgeActivity plus three things a WebView app needs to feel native:
 *
 * 1. Edge-to-edge done right. Android 15+ forces apps targeting SDK 35 to draw under the status and
 *    navigation bars, and Capacitor 7 leaves its WebView underneath them by default — so the app's top bar
 *    hid behind the clock and the bottom tab bar behind the gesture bar. We go edge-to-edge on every
 *    version (consistent behaviour) and keep the WebView inside the safe area with margins from the window
 *    insets: system bars, display cutout, and the on-screen keyboard (so a focused field is never covered).
 * 2. Bars that match the app. The strips behind the transparent bars are painted in the app's own
 *    background colour with light/dark icons to suit. We start from the OS night mode; the web app then
 *    reports its real theme through {@link SystemUiPlugin} (Settings → Appearance can differ from the OS).
 * 3. No flashes on launch. The branded splash stays up until the web bundle has loaded (capped), and the
 *    WebView starts on the theme colour instead of white.
 */
public class MainActivity extends BridgeActivity {

    /** --bg in apps/web/src/index.css — keep these in sync (also res/values*\/colors.xml). */
    static final int LIGHT_BG = 0xFFF5F6F9;
    static final int DARK_BG = 0xFF0B1120;

    /** Never hold the splash longer than this, even if the page load stalls. */
    private static final long SPLASH_MAX_MS = 2500;

    private volatile boolean webReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        registerPlugin(SystemUiPlugin.class);
        super.onCreate(savedInstanceState);

        final long started = SystemClock.uptimeMillis();
        splash.setKeepOnScreenCondition(() -> !webReady && SystemClock.uptimeMillis() - started < SPLASH_MAX_MS);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        boolean dark = isSystemDark();
        applySystemBars(dark ? DARK_BG : LIGHT_BG, dark);

        Bridge bridge = getBridge();
        if (bridge == null || bridge.getWebView() == null) {
            webReady = true; // no WebView (Capacitor fell back to its error layout) — don't hold the splash
            return;
        }

        WebView webView = bridge.getWebView();
        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
            lp.leftMargin = bars.left;
            lp.topMargin = bars.top;
            lp.rightMargin = bars.right;
            // The keyboard replaces the navigation bar inset while it is up (adjustResize, by hand).
            lp.bottomMargin = Math.max(bars.bottom, ime.bottom);
            v.setLayoutParams(lp);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(webView);

        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView view) {
                webReady = true;
            }

            @Override
            public void onReceivedError(WebView view) {
                webReady = true; // show whatever we have rather than a frozen splash
            }
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // The manifest handles uiMode changes in-process (no activity restart), so follow an OS dark-mode
        // flip here; if the user pinned a theme in the app, the web side re-applies it right after.
        boolean dark = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        applySystemBars(dark ? DARK_BG : LIGHT_BG, dark);
    }

    private boolean isSystemDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /**
     * Paint the status/navigation bar areas with {@code color} and pick icon contrast for it. Must run on
     * the UI thread (SystemUiPlugin posts there).
     */
    void applySystemBars(int color, boolean dark) {
        Window window = getWindow();
        View decor = window.getDecorView();
        decor.setBackgroundColor(color); // what shows through the transparent bars around the WebView

        window.setStatusBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            window.setNavigationBarColor(Color.TRANSPARENT);
        } else {
            // Android 6–7 can't draw dark navigation-bar icons: on a light theme keep a dark scrim so the
            // white buttons stay visible.
            window.setNavigationBarColor(dark ? Color.TRANSPARENT : 0x66000000);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // No grey contrast scrim over the 3-button bar — we already guarantee contrast via icon colour.
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        controller.setAppearanceLightStatusBars(!dark);
        controller.setAppearanceLightNavigationBars(!dark);

        Bridge bridge = getBridge();
        if (bridge != null && bridge.getWebView() != null) {
            WebView webView = bridge.getWebView();
            webView.setBackgroundColor(color); // before first paint / during overscroll: never white
            if (webView.getParent() instanceof View) {
                ((View) webView.getParent()).setBackgroundColor(color);
            }
        }
    }
}
