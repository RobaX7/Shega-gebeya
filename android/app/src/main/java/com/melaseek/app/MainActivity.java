package com.melaseek.app;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.google.firebase.messaging.FirebaseMessaging;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;

        // The app owns its theme (light by default). Turn off Android's
        // algorithmic darkening so the OS cannot darken the WebView on a phone
        // whose system theme is dark.
        if (webView != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            webView.setForceDarkAllowed(false);
        }

        // Never draw the blue overscroll glow or stretch the page edge.
        if (webView != null) {
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            webView.setVerticalScrollBarEnabled(false);
        }

        // Draw the page behind the status bar and the bottom navigation bar.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }

        if (webView != null) {
            webView.addJavascriptInterface(new ThemeBridge(), "SGAndroidTheme");
            webView.addJavascriptInterface(new PushBridge(), "SGAndroidPush");
        }
        applySystemBarStyle(true);
    }

    /** Light theme = dark icons, dark theme = light icons, for both bars. */
    private void applySystemBarStyle(boolean lightTheme) {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setAppearanceLightStatusBars(lightTheme);
        controller.setAppearanceLightNavigationBars(lightTheme);
    }

    /** Lets the web app join a Firebase topic for "all users" push messages. */
    private class PushBridge {
        @JavascriptInterface
        public void subscribeToTopic(final String topic) {
            if (topic == null || topic.isEmpty()) return;
            FirebaseMessaging.getInstance().subscribeToTopic(topic);
        }
    }

    private class ThemeBridge {
        @JavascriptInterface
        public void setTheme(final String theme) {
            runOnUiThread(() -> applySystemBarStyle(!"dark".equals(theme)));
        }
    }
}
