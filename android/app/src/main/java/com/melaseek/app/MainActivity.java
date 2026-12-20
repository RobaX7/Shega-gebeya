package com.melaseek.app;

import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.google.firebase.messaging.FirebaseMessaging;

public class MainActivity extends BridgeActivity {
    /** Screen asked for by a tapped push card, until the web app reads it. */
    private String pendingPushUrl;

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

        // The app was opened by a push card tap.
        handlePushTap(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handlePushTap(intent);
    }

    /**
     * A tap on a push card opens the screen named in the card (for example a
     * chat room). The web app gets the address now if it is loaded, and gets
     * it from consumeLaunchUrl() if it is not loaded yet.
     */
    private void handlePushTap(Intent intent) {
        if (intent == null) return;
        String url = intent.getStringExtra("url");
        if (url == null || url.trim().isEmpty()) return;
        pendingPushUrl = url;

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        String js = "window.dispatchEvent(new CustomEvent('sgPushOpen',{detail:{url:"
            + JSONObject.quote(url) + "}}));";
        webView.post(() -> webView.evaluateJavascript(js, null));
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

        /** The screen from the card that started the app, read once. */
        @JavascriptInterface
        public String consumeLaunchUrl() {
            String url = pendingPushUrl;
            pendingPushUrl = null;
            return url;
        }
    }

    private class ThemeBridge {
        @JavascriptInterface
        public void setTheme(final String theme) {
            runOnUiThread(() -> applySystemBarStyle(!"dark".equals(theme)));
        }
    }
}
