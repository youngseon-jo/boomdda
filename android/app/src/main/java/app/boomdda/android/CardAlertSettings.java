package app.boomdda.android;

import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.drawable.Drawable;
import android.provider.Settings;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

final class CardAlertSettings {
    // Known card apps go on top of the list; every other installed app follows by name.
    private static final String[] KNOWN_LABELS = {"하나Pay", "KB Pay", "신한 SOL페이", "모니모 (삼성카드)", "현대카드"};
    private static final String[] KNOWN_PACKAGES = {
        "com.hanaskcard.paycla", "com.kbcard.cxh.appcard", "com.shcard.smartpay",
        "net.ib.android.smcard", "com.hyundaicard.appcard",
    };
    static final String USER = "linked-user";
    static final String APPS = "card-apps";
    static final String LAST_ALERT = "last-alert";
    static final String NEED_LOGIN = "need-login";
    static final String CONSENT_USER = "consent-user";

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("card-alerts", Context.MODE_PRIVATE);
    }

    /** Connected = notification access on, apps chosen for the linked account, no re-login needed. Reported to the web. */
    static boolean connected(Context context) {
        SharedPreferences prefs = preferences(context);
        String user = prefs.getString(USER, null);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        return user != null && user.equals(prefs.getString(CONSENT_USER, null))
            && !prefs.getStringSet(APPS, Collections.emptySet()).isEmpty()
            && !prefs.getBoolean(NEED_LOGIN, false)
            && manager.isNotificationListenerAccessGranted(new ComponentName(context, CardAlertListener.class));
    }

    static void show(MainActivity activity, String user) {
        SharedPreferences prefs = preferences(activity);
        NotificationManager manager = activity.getSystemService(NotificationManager.class);
        ComponentName listener = new ComponentName(activity, CardAlertListener.class);
        boolean accessGranted = manager.isNotificationListenerAccessGranted(listener);
        if (!accessGranted || !user.equals(prefs.getString(CONSENT_USER, ""))) {
            new AlertDialog.Builder(activity)
                .setTitle("카드 결제 알림을 자동으로 가져올까요?")
                .setMessage("붐따는 앱을 닫아도 선택한 앱의 알림 제목·내용과 도착 시각을 읽어요. 금액이 있는 결제·취소로 보이는 알림만 앱 식별 정보와 함께 붐따 서버로 보내 수신함을 만들고 중복을 확인해요. 메신저처럼 결제와 상관없는 앱은 켜지 마세요. 설정에서 앱 선택을 모두 해제하거나 안드로이드에서 알림 접근을 끄면 연결을 중단할 수 있어요.")
                .setNegativeButton("동의하지 않음", null)
                .setPositiveButton(accessGranted ? "동의하고 앱 선택" : "동의하고 권한 설정", (dialog, which) -> {
                    prefs.edit().putString(CONSENT_USER, user).apply();
                    if (accessGranted) show(activity, user);
                    else activity.startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
                }).show();
            return;
        }

        boolean sameUser = user.equals(prefs.getString(USER, ""));
        Set<String> saved = sameUser ? prefs.getStringSet(APPS, Collections.emptySet()) : Collections.emptySet();
        List<String> packages = new ArrayList<>();
        List<String> labels = new ArrayList<>();
        PackageManager packageManager = activity.getPackageManager();
        List<ResolveInfo> apps = packageManager.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
        Set<String> installed = new HashSet<>();
        for (ResolveInfo app : apps) installed.add(app.activityInfo.packageName);
        for (int i = 0; i < KNOWN_PACKAGES.length; i++) {
            if (!installed.contains(KNOWN_PACKAGES[i]) && !saved.contains(KNOWN_PACKAGES[i])) continue;
            packages.add(KNOWN_PACKAGES[i]);
            labels.add(KNOWN_LABELS[i]);
        }
        Map<String, String> others = new HashMap<>(); // one app can have several launcher icons
        for (ResolveInfo app : apps) {
            String name = app.activityInfo.packageName;
            if (!name.equals(activity.getPackageName()) && !packages.contains(name) && !others.containsKey(name))
                others.put(name, String.valueOf(app.loadLabel(packageManager)));
        }
        List<Map.Entry<String, String>> sorted = new ArrayList<>(others.entrySet());
        Collections.sort(sorted, (a, b) -> a.getValue().compareTo(b.getValue()));
        for (Map.Entry<String, String> app : sorted) {
            packages.add(app.getKey());
            labels.add(app.getValue());
        }
        // Keep apps that are selected but no longer listed, so saving does not silently drop them.
        for (String name : saved) {
            if (packages.contains(name)) continue;
            packages.add(name);
            labels.add(name + " (목록에 없음)");
        }
        Set<String> selected = new HashSet<>(saved);
        // Chosen apps first, so they are easy to find and turn off.
        List<Integer> order = new ArrayList<>();
        for (int i = 0; i < packages.size(); i++) if (selected.contains(packages.get(i))) order.add(i);
        for (int i = 0; i < packages.size(); i++) if (!selected.contains(packages.get(i))) order.add(i);
        List<Integer> shown = new ArrayList<>(order);
        Map<String, Drawable> icons = new HashMap<>();
        int pad = Math.round(activity.getResources().getDisplayMetrics().density * 8);

        BaseAdapter adapter = new BaseAdapter() {
            @Override public int getCount() { return shown.size(); }
            @Override public Object getItem(int position) { return shown.get(position); }
            @Override public long getItemId(int position) { return shown.get(position); }
            @Override public View getView(int position, View view, ViewGroup parent) {
                LinearLayout row = view instanceof LinearLayout ? (LinearLayout) view : appRow(activity, pad);
                int index = shown.get(position);
                String name = packages.get(index);
                Drawable icon = icons.get(name);
                if (icon == null) { // loaded only for rows on screen
                    try {
                        icon = packageManager.getApplicationIcon(name);
                    } catch (PackageManager.NameNotFoundException missing) {
                        icon = packageManager.getDefaultActivityIcon();
                    }
                    icons.put(name, icon);
                }
                ((ImageView) row.getChildAt(0)).setImageDrawable(icon);
                ((TextView) row.getChildAt(1)).setText(labels.get(index));
                ((CheckBox) row.getChildAt(2)).setChecked(selected.contains(name));
                return row;
            }
        };
        ListView list = new ListView(activity);
        list.setAdapter(adapter);
        list.setOnItemClickListener((parent, view, position, id) -> {
            String name = packages.get(shown.get(position));
            if (!selected.remove(name)) selected.add(name);
            adapter.notifyDataSetChanged();
        });
        EditText search = new EditText(activity);
        search.setHint("앱 이름 검색");
        search.setSingleLine(true);
        search.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence text, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence text, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable text) {
                String query = text.toString().trim().toLowerCase(Locale.ROOT);
                shown.clear();
                for (int index : order) {
                    if (query.isEmpty() || labels.get(index).toLowerCase(Locale.ROOT).contains(query)
                        || packages.get(index).toLowerCase(Locale.ROOT).contains(query)) shown.add(index);
                }
                adapter.notifyDataSetChanged();
            }
        });
        LinearLayout picker = new LinearLayout(activity);
        picker.setOrientation(LinearLayout.VERTICAL);
        picker.setPadding(pad * 2, pad, pad * 2, 0);
        picker.addView(search, new LinearLayout.LayoutParams(-1, -2));
        picker.addView(list, new LinearLayout.LayoutParams(-1, Math.round(activity.getResources().getDisplayMetrics().heightPixels * 0.5f)));

        long last = sameUser ? prefs.getLong(LAST_ALERT, 0) : 0;
        String status = sameUser && prefs.getBoolean(NEED_LOGIN, false)
            ? "다시 연결하려면 앱을 선택하고 저장해 주세요."
            : last == 0 ? "아직 받은 결제 알림이 없어요." : "최근 수신 " + DateFormat.getDateTimeInstance().format(new Date(last));

        new AlertDialog.Builder(activity)
            .setTitle("결제 알림을 보내는 앱만 켜 주세요")
            .setView(picker)
            .setNegativeButton("취소", null)
            .setNeutralButton("연결 상태", (dialog, which) -> new AlertDialog.Builder(activity)
                .setTitle(saved.isEmpty() ? "연결된 앱 없음" : "카드 알림 연결 상태")
                .setMessage(status).setPositiveButton("확인", null).show())
            .setPositiveButton("저장", (dialog, which) -> {
                SharedPreferences.Editor edit = prefs.edit();
                if (!sameUser || selected.isEmpty()) edit.clear();
                if (!selected.isEmpty()) edit.putString(USER, user).putString(CONSENT_USER, user)
                    .putStringSet(APPS, selected).remove(NEED_LOGIN);
                edit.apply();
                activity.refreshCardAlertsAgent();
            }).show();
    }

    private static LinearLayout appRow(Context context, int pad) {
        LinearLayout row = new LinearLayout(context);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, pad, 0, pad);
        ImageView icon = new ImageView(context);
        row.addView(icon, new LinearLayout.LayoutParams(pad * 4, pad * 4));
        TextView label = new TextView(context);
        label.setTextSize(16);
        label.setPadding(pad * 3 / 2, 0, pad, 0);
        row.addView(label, new LinearLayout.LayoutParams(0, -2, 1));
        CheckBox box = new CheckBox(context);
        box.setClickable(false); // the whole row toggles
        box.setFocusable(false);
        row.addView(box);
        return row;
    }
}
