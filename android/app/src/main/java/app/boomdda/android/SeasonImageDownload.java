package app.boomdda.android;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.CookieManager;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

final class SeasonImageDownload {
    static final int PICK_DOCUMENT = 2;
    private static final int MAX_BYTES = 12 * 1024 * 1024;
    private final Activity activity;
    private byte[] pendingImage;
    private boolean busy;

    SeasonImageDownload(Activity activity) {
        this.activity = activity;
    }

    static boolean matches(Uri uri) {
        return "https".equals(uri.getScheme()) && MainActivity.APP_HOST.equals(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443) && "/api/season-image".equals(uri.getPath());
    }

    void start(Uri uri) {
        if (!matches(uri) || busy) return;
        String month = uri.getQueryParameter("month");
        if (month == null || !month.matches("[0-9]{4}-(0[1-9]|1[0-2])")) return;
        busy = true;
        String filename = "boomdda-season-" + month + ".png";
        String cookie = CookieManager.getInstance().getCookie(uri.toString());
        toast("시즌 결과 사진을 만드는 중이에요.");
        new Thread(() -> {
            try {
                byte[] image = download(uri, cookie);
                if (Build.VERSION.SDK_INT >= 29) {
                    saveToGallery(image, filename);
                    finish("갤러리에 사진을 저장했어요.");
                } else {
                    activity.runOnUiThread(() -> {
                        pendingImage = image;
                        try {
                            activity.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                                .setType("image/png").addCategory(Intent.CATEGORY_OPENABLE)
                                .putExtra(Intent.EXTRA_TITLE, filename), PICK_DOCUMENT);
                        } catch (RuntimeException error) {
                            pendingImage = null;
                            finish("사진을 저장하지 못했어요.");
                        }
                    });
                }
            } catch (Exception error) {
                finish("사진을 저장하지 못했어요. 다시 시도해 주세요.");
            }
        }).start();
    }

    private byte[] download(Uri uri, String cookie) throws Exception {
        if (cookie == null || cookie.isEmpty()) throw new IllegalStateException("Sign-in required");
        HttpsURLConnection request = (HttpsURLConnection) new URL(uri.toString()).openConnection();
        request.setInstanceFollowRedirects(false);
        request.setConnectTimeout(10000);
        request.setReadTimeout(30000);
        request.setRequestProperty("Cookie", cookie);
        try {
            String type = request.getContentType();
            if (request.getResponseCode() != 200 || type == null || !type.startsWith("image/png")) throw new IllegalStateException("Invalid image");
            try (InputStream input = request.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    if (output.size() + read > MAX_BYTES) throw new IllegalStateException("Image too large");
                    output.write(buffer, 0, read);
                }
                return output.toByteArray();
            }
        } finally {
            request.disconnect();
        }
    }

    private void saveToGallery(byte[] image, String filename) throws Exception {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, filename);
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Boomdda");
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
        Uri target = activity.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (target == null) throw new IllegalStateException("Cannot create image");
        try {
            write(target, image);
            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            activity.getContentResolver().update(target, values, null, null);
        } catch (Exception error) {
            activity.getContentResolver().delete(target, null, null);
            throw error;
        }
    }

    void onDocumentResult(int resultCode, Intent data) {
        byte[] image = pendingImage;
        pendingImage = null;
        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null || image == null) {
            busy = false;
            return;
        }
        new Thread(() -> {
            try {
                write(data.getData(), image);
                finish("사진을 저장했어요.");
            } catch (Exception error) {
                finish("사진을 저장하지 못했어요.");
            }
        }).start();
    }

    private void write(Uri target, byte[] image) throws Exception {
        try (OutputStream output = activity.getContentResolver().openOutputStream(target)) {
            if (output == null) throw new IllegalStateException("Cannot write image");
            output.write(image);
        }
    }

    private void finish(String message) {
        activity.runOnUiThread(() -> {
            busy = false;
            toast(message);
        });
    }

    private void toast(String message) {
        Toast.makeText(activity, message, Toast.LENGTH_SHORT).show();
    }
}
