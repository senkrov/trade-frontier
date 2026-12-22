package com.senkrov.tradefrontier;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    private static final int VOID_BG_COLOR = Color.parseColor("#121617");
    private static final String LIVE_HOST = "tf.senkrov.com";
    private static final String EXTRA_SHORTCUT = "tf_shortcut";

    private String pendingShortcutAction = null;
    private boolean webPageLoaded = false;

    @Override
    protected void load() {
        super.load();
        installApiPassthroughWebViewClient();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FrontierNotificationsPlugin.class);
        super.onCreate(savedInstanceState);
        captureShortcutFromIntent(getIntent());
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        enableImmersiveFullscreen();
        installImeInsetsBridge();
        configureGameWebView();
        installBackPressHandler();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        setIntent(intent);
        super.onNewIntent(intent);
        captureShortcutFromIntent(intent);
        dispatchPendingShortcutIfReady();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enableImmersiveFullscreen();
        }
    }

    @Override
    public void onPause() {
        dispatchJsLifecycleEvent("tradefrontier:pause");
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        enableImmersiveFullscreen();
        configureGameWebView();
        dispatchJsLifecycleEvent("tradefrontier:resume");
        dispatchPendingShortcutIfReady();
    }

    private void enableImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().getDecorView().setBackgroundColor(VOID_BG_COLOR);
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    /**
     * In edge-to-edge immersive mode (`setDecorFitsSystemWindows(false)`), adjustResize alone
     * does not shrink the root container on Android 11+ when the soft keyboard opens.
     * Applying only IME bottom insets keeps Auth/Rename/Exchange inputs scrollable above the
     * Samsung soft keyboard in landscape while leaving full edge-to-edge immersion when closed.
     */
    private void installImeInsetsBridge() {
        View content = findViewById(android.R.id.content);
        if (content == null) return;
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            int bottomPad = Math.max(0, ime.bottom);
            if (v.getPaddingBottom() != bottomPad) {
                v.setPadding(0, 0, 0, bottomPad);
            }
            if (bottomPad == 0) {
                enableImmersiveFullscreen();
            }
            return insets;
        });
    }

    /**
     * Serve bundled web assets locally at https://tf.senkrov.com while letting /api/* and
     * /.well-known/* bypass Capacitor's local asset server over real HTTPS. Running the WebView
     * on the canonical domain lets Android Autofill & password managers (Google Password Manager,
     * Samsung Pass, Bitwarden, 1Password) recognize and share credentials cleanly with the web app.
     */
    private void installApiPassthroughWebViewClient() {
        Bridge bridge = getBridge();
        if (bridge == null) return;
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(
                    WebView view,
                    WebResourceRequest request
            ) {
                Uri url = request != null ? request.getUrl() : null;
                if (isLiveBackendRequest(url)) {
                    return null;
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && !"about:blank".equals(url)) {
                    webPageLoaded = true;
                    dispatchPendingShortcutIfReady();
                }
            }
        });
    }

    private static String sanitizeShortcutAction(Intent intent) {
        if (intent == null) return null;
        String raw = intent.getStringExtra(EXTRA_SHORTCUT);
        if ("barter".equals(raw) || "cart".equals(raw) || "bag".equals(raw)) {
            return raw;
        }
        return null;
    }

    private void captureShortcutFromIntent(Intent intent) {
        String action = sanitizeShortcutAction(intent);
        if (action != null) {
            pendingShortcutAction = action;
            intent.removeExtra(EXTRA_SHORTCUT);
        }
    }

    private void dispatchPendingShortcutIfReady() {
        if (!webPageLoaded || pendingShortcutAction == null) return;
        runOnUiThread(() -> {
            if (!webPageLoaded || pendingShortcutAction == null) return;
            Bridge bridge = getBridge();
            if (bridge == null) return;
            WebView webView = bridge.getWebView();
            if (webView == null) return;
            String action = pendingShortcutAction;
            pendingShortcutAction = null;
            webView.evaluateJavascript(
                    "(function(){window.__tfPendingShortcut='" + action + "';"
                            + "window.dispatchEvent(new CustomEvent('tradefrontier:shortcut',{detail:{action:'"
                            + action + "'}}));})();",
                    null
            );
        });
    }

    private static boolean isLiveBackendRequest(Uri url) {
        if (url == null) return false;
        String host = url.getHost();
        if (host != null && !LIVE_HOST.equalsIgnoreCase(host)) {
            return false;
        }
        String path = url.getPath();
        if (path == null) return false;
        return path.equals("/api")
                || path.startsWith("/api/")
                || path.startsWith("/.well-known/");
    }

    @SuppressWarnings("deprecation")
    private void configureGameWebView() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;

        webView.setBackgroundColor(VOID_BG_COLOR);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        // Keep native long-press and focusability enabled so Android's Autofill / Password Manager
        // action menu and inline keyboard suggestions work inside login inputs. Canvas long-press
        // callouts remain suppressed in CSS/JS for non-input elements.
        webView.setLongClickable(true);
        webView.setOnLongClickListener(null);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.getSettings().setSaveFormData(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getWindow().getDecorView().setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_AUTO);
            webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
        }
    }

    private void installBackPressHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null) {
                    moveTaskToBack(true);
                    return;
                }
                WebView webView = getBridge().getWebView();
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){return window.__tfHandleAndroidBack ? window.__tfHandleAndroidBack() : false;})()",
                        value -> {
                            if (!"true".equals(value)) {
                                moveTaskToBack(true);
                            }
                        }
                );
            }
        });
    }

    private void dispatchJsLifecycleEvent(String eventName) {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        webView.evaluateJavascript(
                "window.dispatchEvent(new Event('" + eventName + "'));",
                null
        );
    }
}
