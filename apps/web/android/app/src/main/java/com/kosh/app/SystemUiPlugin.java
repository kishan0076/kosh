package com.kosh.app;

import android.app.Activity;
import android.graphics.Color;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Keeps the Android status/navigation bars in step with the web app's theme.
 *
 * JS: {@code registerPlugin("SystemUi").setTheme({ dark: true, color: "#0B1120" })} — called from
 * apps/web/src/lib/native.ts whenever the theme resolves (start-up, Settings → Appearance, OS flips).
 */
@CapacitorPlugin(name = "SystemUi")
public class SystemUiPlugin extends Plugin {

    @PluginMethod
    public void setTheme(PluginCall call) {
        final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        final String color = call.getString("color");
        final int parsed;
        try {
            parsed = color != null ? Color.parseColor(color) : (dark ? MainActivity.DARK_BG : MainActivity.LIGHT_BG);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid color: " + color);
            return;
        }

        final Activity activity = getActivity();
        if (!(activity instanceof MainActivity)) {
            call.resolve();
            return;
        }
        // Plugin calls arrive on Capacitor's background thread; window/view changes belong on the UI thread.
        activity.runOnUiThread(() -> {
            ((MainActivity) activity).applySystemBars(parsed, dark);
            call.resolve();
        });
    }
}
