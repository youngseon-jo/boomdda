package app.boomdda.android;

import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.webkit.CookieManager;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONException;
import org.json.JSONObject;

public final class CardAlertListener extends NotificationListenerService {
    private static final String ENDPOINT = "https://" + MainActivity.APP_HOST + "/api/card-push";
    private static final Pattern PAYMENT = Pattern.compile("승인|결제|취소|사용|신용|체크|출금");
    private static final Pattern DEPOSIT = Pattern.compile("(?m)^\\s*입금(?:\\s|$)");
    private static final Pattern BILLING_NOTICE = Pattern.compile("결제\\s*예정|청구\\s*(?:금액|예정)|이용\\s*대금\\s*명세서");
    private static final Pattern AMOUNT = Pattern.compile("[0-9][0-9,]*\\s*원|[₩￦]\\s*[+−-]?\\s*[0-9][0-9,]*|해외\\s*승인\\s*[A-Z]{3}\\s*[0-9]");
    private static final Pattern PRIVATE = Pattern.compile("인증\\s*(번호|코드)|일회용|비밀번호|OTP", Pattern.CASE_INSENSITIVE);
    private final ThreadPoolExecutor network = new ThreadPoolExecutor(
        1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(32), new ThreadPoolExecutor.DiscardPolicy());

    @Override
    public void onNotificationPosted(StatusBarNotification event) {
        SharedPreferences prefs = CardAlertSettings.preferences(this);
        String app = event.getPackageName();
        String user = prefs.getString(CardAlertSettings.USER, null);
        if (user == null || !enabled(prefs, user, app)) return;

        Notification alert = event.getNotification();
        if (alert == null || alert.extras == null || (alert.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle extras = alert.extras;
        String title = value(extras, Notification.EXTRA_TITLE);
        String body = value(extras, Notification.EXTRA_BIG_TEXT);
        if (body.isEmpty()) body = value(extras, Notification.EXTRA_TEXT);
        String text = (title + "\n" + body).trim();
        if (text.length() > 2000 || !PAYMENT.matcher(text).find() || !AMOUNT.matcher(text).find() || BILLING_NOTICE.matcher(text).find() ||
            PRIVATE.matcher(text).find() || DEPOSIT.matcher(text).find()) return;

        try {
            byte[] payload = new JSONObject().put("package", app).put("text", text)
                .put("postedAt", event.getPostTime()).toString().getBytes(StandardCharsets.UTF_8);
            network.execute(() -> send(prefs, user, app, payload));
        } catch (JSONException ignored) {
            // The alert cannot be encoded.
        }
    }

    private static boolean enabled(SharedPreferences prefs, String user, String app) {
        return user.equals(prefs.getString(CardAlertSettings.USER, null))
            && user.equals(prefs.getString(CardAlertSettings.CONSENT_USER, null))
            && !prefs.getBoolean(CardAlertSettings.NEED_LOGIN, false)
            && prefs.getStringSet(CardAlertSettings.APPS, Collections.emptySet()).contains(app);
    }

    private static String value(Bundle extras, String key) {
        CharSequence text = extras.getCharSequence(key);
        return text == null ? "" : text.toString().trim();
    }

    private void send(SharedPreferences prefs, String user, String app, byte[] payload) {
        for (int attempt = 0; attempt < 3 && enabled(prefs, user, app); attempt++) {
            try {
                int status = post(user, payload);
                if (!enabled(prefs, user, app)) return;
                if (status >= 200 && status < 300) {
                    prefs.edit().putLong(CardAlertSettings.LAST_ALERT, System.currentTimeMillis()).apply();
                    return;
                }
                if (status == 401) {
                    prefs.edit().putBoolean(CardAlertSettings.NEED_LOGIN, true).apply();
                    return;
                }
                if (status < 500 && status != 429) return;
            } catch (IOException ignored) {
                // Retry transient network failures with the same original alert.
            }
            if (attempt == 2) return;
            try {
                Thread.sleep(1000L << attempt);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private int post(String user, byte[] payload) throws IOException {
        CookieManager cookies = CookieManager.getInstance();
        String session = cookies.getCookie(ENDPOINT);
        if (session == null || session.isEmpty()) return 401;
        HttpsURLConnection request = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        try {
            request.setRequestMethod("POST");
            request.setInstanceFollowRedirects(false);
            request.setConnectTimeout(6000);
            request.setReadTimeout(8000);
            request.setRequestProperty("Content-Type", "application/json");
            request.setRequestProperty("Cookie", session);
            request.setRequestProperty("X-Boomdda-Card-User", user);
            request.setDoOutput(true);
            try (OutputStream output = request.getOutputStream()) {
                output.write(payload);
            }
            int status = request.getResponseCode();
            if (session.equals(cookies.getCookie(ENDPOINT))) {
                for (Map.Entry<String, List<String>> header : request.getHeaderFields().entrySet()) {
                    if ("Set-Cookie".equalsIgnoreCase(header.getKey())) {
                        for (String cookie : header.getValue()) cookies.setCookie(ENDPOINT, cookie);
                    }
                }
            }
            return status;
        } finally {
            request.disconnect();
        }
    }

    @Override
    public void onDestroy() {
        network.shutdownNow();
        super.onDestroy();
    }
}
