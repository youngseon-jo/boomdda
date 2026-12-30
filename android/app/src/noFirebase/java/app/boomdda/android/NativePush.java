package app.boomdda.android;

import android.app.Activity;

final class NativePush {
    static boolean available() { return false; }
    static void show(Activity activity, String user) {}
    static void clear(Activity activity) {}
    static void clearPostedNotifications(Activity activity) {}
    static void onPermissionResult(Activity activity, int requestCode, int[] results) {}
}
