package org.yornetwork.node;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Base64;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

public final class YorWakeCrypto {
    public static final String PREFS = "yor_wake_prefs";
    public static final String CHANNEL_SERVICE = "yor_wake_service";
    public static final String CHANNEL_ALERTS = "yor_wake_alerts";

    public static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;

        NotificationChannel svc = new NotificationChannel(
                CHANNEL_SERVICE,
                "YOR Živý Uzel (na pozadí)",
                NotificationManager.IMPORTANCE_LOW
        );
        svc.setDescription("Tichá služba naslouchající šifrovaným událostem YOR tábora.");
        svc.setShowBadge(false);
        nm.createNotificationChannel(svc);

        NotificationChannel alerts = new NotificationChannel(
                CHANNEL_ALERTS,
                "YOR Shody, Nabídky & Zprávy",
                NotificationManager.IMPORTANCE_HIGH
        );
        alerts.setDescription("Okamžité upozornění na nové nabídky, ministránky a E2EE zprávy.");
        nm.createNotificationChannel(alerts);
    }

    public static JSONObject decryptCampEvent(String b64Cipher, String campKeyB64) {
        try {
            if (b64Cipher == null || campKeyB64 == null || campKeyB64.isEmpty()) return null;
            byte[] keyBytes = Base64.decode(campKeyB64, Base64.DEFAULT);
            byte[] packed = Base64.decode(b64Cipher, Base64.DEFAULT);
            if (keyBytes.length != 32 || packed.length <= 12) return null;

            byte[] iv = new byte[12];
            System.arraycopy(packed, 0, iv, 0, 12);
            byte[] ct = new byte[packed.length - 12];
            System.arraycopy(packed, 12, ct, 0, ct.length);

            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(keyBytes, "AES"), new GCMParameterSpec(128, iv));
            byte[] plain = cipher.doFinal(ct);
            return new JSONObject(new String(plain, StandardCharsets.UTF_8));
        } catch (Exception e) {
            return null;
        }
    }

    public static void handleDecryptedEnvelope(Context ctx, JSONObject env, String myPeerId) {
        if (env == null) return;
        String from = env.optString("fromPeerId", "");
        if (from.isEmpty() || from.equals(myPeerId)) return;

        String type = env.optString("type", "");
        if (!"mesh-data".equals(type)) return;

        JSONObject payload = env.optJSONObject("payload");
        if (payload == null) return;

        String kind = payload.optString("kind", "");
        if ("p2p-chat".equals(kind)) {
            String author = payload.optString("author", "Člen tábora");
            String text = payload.optString("text", "Nová šifrovaná zpráva");
            showAlertNotification(ctx, "💬 " + author, text);
        } else if ("p2p-page".equals(kind)) {
            JSONObject page = payload.optJSONObject("page");
            if (page != null) {
                String author = page.optString("authorName", "Člen");
                String title = page.optString("title", "Nová ministránka / nabídka");
                showAlertNotification(ctx, "📝 YOR: " + author, title);
            }
        } else if ("p2p-approve".equals(kind)) {
            String name = payload.optString("name", "Účastník");
            showAlertNotification(ctx, "✅ Podpis barterového kruhu", name + " podepsal(a) směnný kruh.");
        }
    }

    public static void showAlertNotification(Context ctx, String title, String body) {
        ensureChannels(ctx);
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                ctx,
                1001,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ALERTS)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi);

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify((int) (System.currentTimeMillis() & 0x7fffffff), b.build());
        }
    }
}
