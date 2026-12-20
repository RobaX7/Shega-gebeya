package com.melaseek.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

/**
 * Draws every MelaSeek push itself, so a message notification looks like a
 * chat notification: the sender's round photo on the left, the sender name as
 * the title, the message as the text, and the time on the right.
 *
 * The sender sends the photo address in the "image" data field (a short-lived
 * signed address). Without it the app icon is used, as before.
 */
public class PushMessagingService extends FirebaseMessagingService {

    private static final String CHANNEL_ID = "shega-default";
    private static final int ACCENT = 0xFF2FBF71;

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        RemoteMessage.Notification shown = message.getNotification();

        String title = firstNonEmpty(data.get("title"), shown != null ? shown.getTitle() : null);
        String body = firstNonEmpty(data.get("body"), shown != null ? shown.getBody() : null);
        if (title == null) title = "MelaSeek";
        if (body == null) body = "You have a new notification";

        String imageUrl = data.get("image");
        String group = firstNonEmpty(data.get("group"), data.get("source"), data.get("url"));
        String url = firstNonEmpty(data.get("url"), "/notifications");

        Bitmap avatar = imageUrl != null ? downloadCircle(imageUrl) : null;
        show(title, body, avatar, group, url, data);
    }

    private void show(
        String title,
        String body,
        Bitmap avatar,
        String group,
        String url,
        Map<String, String> data
    ) {
        NotificationManager manager =
            (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        ensureChannel(manager);

        Intent open = new Intent(this, MainActivity.class);
        open.setAction(Intent.ACTION_MAIN);
        open.addCategory(Intent.CATEGORY_LAUNCHER);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.setData(Uri.parse("melaseek://push/" + Math.abs((group + title).hashCode())));
        open.putExtra("url", url);
        for (Map.Entry<String, String> e : data.entrySet()) open.putExtra(e.getKey(), e.getValue());

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent tap = PendingIntent.getActivity(this, 0, open, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setColor(ACCENT)
            .setWhen(System.currentTimeMillis())
            .setShowWhen(true)
            .setAutoCancel(true)
            .setContentIntent(tap)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDefaults(NotificationCompat.DEFAULT_ALL);

        if (avatar != null) builder.setLargeIcon(avatar);

        Notification notification = builder.build();
        notification.flags |= Notification.FLAG_AUTO_CANCEL;

        // One card per chat: a new message replaces the old one.
        String tag = group != null ? group : "melaseek";
        try {
            NotificationManagerCompat.from(this).notify(tag, 1, notification);
        } catch (SecurityException ignored) {
            // Notification permission was refused.
        }
    }

    private void ensureChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL_ID);
        if (channel != null) {
            // The web app may have created it with a lower importance.
            if (channel.getImportance() < NotificationManager.IMPORTANCE_HIGH) {
                channel.setImportance(NotificationManager.IMPORTANCE_HIGH);
                manager.createNotificationChannel(channel);
            }
            return;
        }
        NotificationChannel created = new NotificationChannel(
            CHANNEL_ID, "MelaSeek", NotificationManager.IMPORTANCE_HIGH);
        created.setDescription("Order updates, broadcasts, and account activity");
        created.enableVibration(true);
        created.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(created);
    }

    /** Loads the sender photo and cuts it into a circle, like a chat avatar. */
    private Bitmap downloadCircle(String address) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(address);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(4000);
            conn.setReadTimeout(4000);
            conn.setInstanceFollowRedirects(true);
            conn.setDoInput(true);
            conn.connect();
            if (conn.getResponseCode() / 100 != 2) return null;
            Bitmap raw = BitmapFactory.decodeStream(conn.getInputStream());
            if (raw == null) return null;
            return circle(raw);
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private Bitmap circle(Bitmap source) {
        int size = Math.min(source.getWidth(), source.getHeight());
        if (size <= 0) return source;
        Bitmap square = Bitmap.createBitmap(source, (source.getWidth() - size) / 2,
            (source.getHeight() - size) / 2, size, size);
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        RectF rect = new RectF(0, 0, size, size);
        canvas.drawARGB(0, 0, 0, 0);
        paint.setColor(Color.WHITE);
        canvas.drawOval(rect, paint);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(square, new Rect(0, 0, size, size), rect, paint);
        return out;
    }

    private static String firstNonEmpty(String... values) {
        for (String v : values) {
            if (v != null && !v.trim().isEmpty()) return v.trim();
        }
        return null;
    }
}
