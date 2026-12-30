package app.boomdda.android;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.widget.Toast;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

public final class NativePush extends FirebaseMessagingService {
    private static final String CHANNEL = "boomdda-reminders";
    private static final int PERMISSION_REQUEST = 812;
    private static final String ENDPOINT = "https://" + MainActivity.APP_HOST + "/api/android-push";
    private static final ExecutorService network = Executors.newSingleThreadExecutor();
    private static final AtomicInteger revision = new AtomicInteger();
    private static String awaitingPermission;

    static boolean available() { return true; }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("native_push", Context.MODE_PRIVATE);
    }

    static void clearPostedNotifications(Activity activity) {
        NotificationManager manager = activity.getSystemService(NotificationManager.class);
        for (android.service.notification.StatusBarNotification notification : manager.getActiveNotifications()) {
            if (CHANNEL.equals(notification.getNotification().getChannelId())) {
                manager.cancel(notification.getTag(), notification.getId());
            }
        }
    }

    static void clear(Activity activity) {
        revision.incrementAndGet();
        awaitingPermission = null;
        prefs(activity).edit().remove("user").apply();
        FirebaseMessaging.getInstance().setAutoInitEnabled(false);
    }

    static void show(Activity activity, String user) {
        NotificationManager manager = activity.getSystemService(NotificationManager.class);
        boolean enabled = user.equals(prefs(activity).getString("user", null));
        AlertDialog.Builder dialog = new AlertDialog.Builder(activity)
            .setTitle("붐따 앱 알림")
            .setMessage("밤 9시 마감 알림과 아침 9시 순위 변동을 받습니다.")
            .setNegativeButton("닫기", null);
        if (enabled) dialog.setNeutralButton("알림 끄기", (d, which) -> register(activity, user, false));
        if (!manager.areNotificationsEnabled() && (enabled || Build.VERSION.SDK_INT < 33)) {
            dialog.setPositiveButton("휴대폰 설정", (d, which) -> activity.startActivity(
                new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName())
            ));
        } else if (enabled) {
            dialog.setPositiveButton("소리·진동 설정", (d, which) -> {
                ensureNotificationChannel(manager);
                activity.startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName())
                    .putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL));
            });
        } else {
            if (!manager.areNotificationsEnabled()) {
                dialog.setNeutralButton("휴대폰 설정", (d, which) -> activity.startActivity(
                    new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName())
                ));
            }
            dialog.setPositiveButton("알림 켜기", (d, which) -> {
                if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    awaitingPermission = user;
                    activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, PERMISSION_REQUEST);
                } else register(activity, user, true);
            });
        }
        dialog.show();
    }

    private static void ensureNotificationChannel(NotificationManager manager) {
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "붐따 알림", NotificationManager.IMPORTANCE_DEFAULT));
    }

    static void onPermissionResult(Activity activity, int requestCode, int[] results) {
        if (requestCode != PERMISSION_REQUEST) return;
        String user = awaitingPermission;
        awaitingPermission = null;
        if (user != null && results.length != 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            register(activity, user, true);
        } else {
            Toast.makeText(activity, "휴대폰 설정에서 붐따 알림을 허용해 주세요.", Toast.LENGTH_LONG).show();
        }
    }

    private static void register(Activity activity, String user, boolean enabled) {
        if (!enabled) clear(activity);
        int activeRevision = enabled ? revision.incrementAndGet() : revision.get();
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (activeRevision != revision.get()) return;
            if (!task.isSuccessful()) {
                Toast.makeText(activity, enabled ? "알림을 연결하지 못했어요." : "이 기기의 알림을 껐어요.", Toast.LENGTH_LONG).show();
                return;
            }
            network.execute(() -> {
                if (activeRevision != revision.get()) return;
                boolean result = post(task.getResult(), user, enabled);
                activity.runOnUiThread(() -> {
                    if (activeRevision != revision.get()) return;
                    if (result && enabled) {
                        prefs(activity).edit().putString("user", user).apply();
                        FirebaseMessaging.getInstance().setAutoInitEnabled(true);
                    }
                    Toast.makeText(activity, !enabled ? "이 기기의 알림을 껐어요."
                        : result ? "붐따 알림을 켰어요." : "알림을 연결하지 못했어요. 다시 시도해 주세요.", Toast.LENGTH_LONG).show();
                });
            });
        });
    }

    private static boolean post(String token, String user, boolean enabled) {
        HttpsURLConnection request = null;
        try {
            String cookie = CookieManager.getInstance().getCookie(ENDPOINT);
            if (cookie == null || cookie.isEmpty()) return false;
            request = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
            request.setRequestMethod("POST");
            request.setInstanceFollowRedirects(false);
            request.setConnectTimeout(6000);
            request.setReadTimeout(8000);
            request.setRequestProperty("Content-Type", "application/json");
            request.setRequestProperty("Cookie", cookie);
            request.setDoOutput(true);
            byte[] body = new JSONObject().put("token", token).put("user", user).put("enabled", enabled)
                .toString().getBytes(StandardCharsets.UTF_8);
            try (java.io.OutputStream out = request.getOutputStream()) {
                out.write(body);
            }
            return request.getResponseCode() == 204;
        } catch (java.io.IOException | org.json.JSONException ignored) {
            return false;
        } finally {
            if (request != null) request.disconnect();
        }
    }

    @Override
    public void onNewToken(String token) {
        String user = prefs(this).getString("user", null);
        if (user == null) return;
        network.execute(() -> {
            if (user.equals(prefs(this).getString("user", null))) post(token, user, true);
        });
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        String user = prefs(this).getString("user", null);
        String title = data.get("title");
        String body = data.get("body");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (user == null || !user.equals(data.get("user")) || title == null || body == null
                || !manager.areNotificationsEnabled()) return;
        ensureNotificationChannel(manager);
        int badge = 0;
        try {
            badge = Integer.parseInt(data.getOrDefault("badge", "0"));
        } catch (NumberFormatException ignored) {
            // Old server without a badge count.
        }
        // SINGLE_TOP reuses the open WebView instead of rebuilding it; the tap lands on the notification list.
        Intent open = new Intent(this, MainActivity.class).putExtra(MainActivity.OPEN_NOTIFICATIONS, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_boomdda_notification).setContentTitle(title).setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body)).setAutoCancel(true).setContentIntent(tap).setNumber(badge).build();
        manager.notify(title.hashCode(), notification);
    }
}
