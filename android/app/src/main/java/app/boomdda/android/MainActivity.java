package app.boomdda.android;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.util.UUID;

public class MainActivity extends Activity {
    static final String APP_HOST = "your-app.example.com";
    private static final String AUTH_HOST = "your-project.supabase.co";
    private static final int FILE_PICKER = 1;
    static final String OPEN_NOTIFICATIONS = "open_notifications";

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    // Android 13+ back gesture: registered only while the WebView has a page to go back to, so the last back still leaves the app.
    private Object backCallback;
    private boolean backRegistered;
    private String baseAgent;
    private SeasonImageDownload seasonImageDownload;

    @Override
    protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        webView = new WebView(this);
        seasonImageDownload = new SeasonImageDownload(this);
        webView.setDownloadListener((url, agent, disposition, mimeType, length) -> {
            Uri uri = Uri.parse(url);
            if (SeasonImageDownload.matches(uri)) seasonImageDownload.start(uri);
        });
        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(getColor(R.color.boomdda_paper));
        content.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        if (Build.VERSION.SDK_INT >= 35) {
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                int systemAreas = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout();
                Insets bars = insets.getInsets(systemAreas);
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return new WindowInsets.Builder(insets).setInsets(systemAreas, Insets.NONE).build();
            });
        }
        setContentView(content);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(lightBars, lightBars);
            }
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        String appAgent = BuildConfig.CARD_ALERTS ? " BoomddaAndroid/2" : "";
        if (NativePush.available()) appAgent += " BoomddaNativePush/1";
        appAgent += " BoomddaApp/" + BuildConfig.VERSION_CODE; // lets the web ask old installs to update
        baseAgent = settings.getUserAgentString() + appAgent;
        refreshCardAlertsAgent();
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (NativePush.available()) {
            webView.addJavascriptInterface(new Object() {
                @android.webkit.JavascriptInterface
                public void clear() {
                    runOnUiThread(() -> {
                        String url = webView.getUrl();
                        if (url == null) return;
                        Uri uri = Uri.parse(url);
                        if ("https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost()) &&
                            (uri.getPort() == -1 || uri.getPort() == 443)) {
                            NativePush.clearPostedNotifications(MainActivity.this);
                        }
                    });
                }
            }, "BoomddaNotificationBadge");
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (request.isForMainFrame() && request.hasGesture() && SeasonImageDownload.matches(uri)) {
                    seasonImageDownload.start(uri);
                    return true;
                }
                if (!"https".equals(uri.getScheme())) return true;
                String host = uri.getHost();
                if (request.isForMainFrame() && APP_HOST.equals(host) &&
                    (uri.getPort() == -1 || uri.getPort() == 443) && "/settings/native-push".equals(uri.getPath())) {
                    String user = uri.getQueryParameter("user");
                    if (request.hasGesture() && user != null) {
                        try {
                            if (UUID.fromString(user).toString().equals(user)) NativePush.show(MainActivity.this, user);
                        } catch (IllegalArgumentException ignored) {
                            // Invalid account identifier.
                        }
                    }
                    return true;
                }
                if (BuildConfig.CARD_ALERTS && request.isForMainFrame() && APP_HOST.equals(host) &&
                    (uri.getPort() == -1 || uri.getPort() == 443) &&
                    "/settings/native-card-alerts".equals(uri.getPath())) {
                    String user = uri.getQueryParameter("user");
                    if (request.hasGesture() && user != null) {
                        try {
                            if (UUID.fromString(user).toString().equals(user)) CardAlertSettings.show(MainActivity.this, user);
                        } catch (IllegalArgumentException ignored) {
                            // Invalid account identifier.
                        }
                    }
                    return true;
                }
                if (APP_HOST.equals(host) || AUTH_HOST.equals(host) ||
                    "kauth.kakao.com".equals(host) || "accounts.kakao.com".equals(host)) {
                    return false;
                }
                if (!request.isForMainFrame()) return true;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                    // Keep the current page when there is no browser to open the link.
                }
                return true;
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                updateBack();
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                Uri uri = Uri.parse(url);
                if (APP_HOST.equals(uri.getHost()) && "/login".equals(uri.getPath())) {
                    NativePush.clear(MainActivity.this);
                }
                if (BuildConfig.CARD_ALERTS && APP_HOST.equals(uri.getHost()) && "/login".equals(uri.getPath())) {
                    CardAlertSettings.preferences(MainActivity.this).edit().clear().apply();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_PICKER);
                    return true;
                } catch (ActivityNotFoundException ignored) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        if (savedState == null && opensNotifications(getIntent())) {
            webView.loadUrl("https://" + APP_HOST + "/notifications");
        } else if (savedState == null || webView.restoreState(savedState) == null) {
            webView.loadUrl("https://" + APP_HOST + "/");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshCardAlertsAgent(); // notification access may have been turned off in Android settings
        if (BuildConfig.CARD_ALERTS) {
            String url = webView.getUrl();
            if (url != null) {
                Uri uri = Uri.parse(url);
                if ("https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost()) &&
                    (uri.getPort() == -1 || uri.getPort() == 443)) {
                    webView.evaluateJavascript("window.dispatchEvent(new Event('boomdda-app-resume'))", null);
                }
            }
        }
    }

    /** Tells the web whether card alerts are connected ("BoomddaCardAlerts/on|off"); reloads when that changes. */
    void refreshCardAlertsAgent() {
        if (!BuildConfig.CARD_ALERTS) {
            webView.getSettings().setUserAgentString(baseAgent);
            return;
        }
        String agent = baseAgent + " BoomddaCardAlerts/" + (CardAlertSettings.connected(this) ? "on" : "off");
        WebSettings settings = webView.getSettings();
        if (agent.equals(settings.getUserAgentString())) return;
        boolean loaded = webView.getUrl() != null;
        settings.setUserAgentString(agent);
        if (loaded) webView.reload();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (opensNotifications(intent)) webView.loadUrl("https://" + APP_HOST + "/notifications");
    }

    private static boolean opensNotifications(Intent intent) {
        return intent.getBooleanExtra(OPEN_NOTIFICATIONS, false)
            || "1".equals(intent.getStringExtra("open_boomdda_inbox"));
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        NativePush.onPermissionResult(this, requestCode, results);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == SeasonImageDownload.PICK_DOCUMENT) {
            seasonImageDownload.onDocumentResult(resultCode, data);
            return;
        }
        if (requestCode == FILE_PICKER && fileCallback != null) {
            fileCallback.onReceiveValue(pickedFiles(resultCode, data));
            fileCallback = null;
        }
    }

    /** parseResult reads only getData(); multi-select pickers return ClipData even for one photo. */
    static Uri[] pickedFiles(int resultCode, Intent data) {
        if (resultCode != Activity.RESULT_OK || data == null) return null;
        ClipData clip = data.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            Uri[] uris = new Uri[clip.getItemCount()];
            for (int i = 0; i < uris.length; i++) uris[i] = clip.getItemAt(i).getUri();
            return uris;
        }
        return data.getData() == null ? null : new Uri[] { data.getData() };
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        webView.saveState(state);
        super.onSaveInstanceState(state);
    }

    private void updateBack() {
        if (Build.VERSION.SDK_INT < 33) return;
        boolean want = webView.canGoBack();
        if (want == backRegistered) return;
        OnBackInvokedDispatcher dispatcher = getOnBackInvokedDispatcher();
        if (backCallback == null) backCallback = (OnBackInvokedCallback) () -> {
            webView.goBack();
        };
        if (want) dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, (OnBackInvokedCallback) backCallback);
        else dispatcher.unregisterOnBackInvokedCallback((OnBackInvokedCallback) backCallback);
        backRegistered = want;
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}
