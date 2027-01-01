package org.yornetwork.node;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

public class YorWakeForegroundService extends Service {
    private static final int FOREGROUND_ID = 9481;

    private OkHttpClient client;
    private WebSocket ws;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Set<String> seenIds = new HashSet<>();
    private int relayIndex = 0;
    private volatile boolean stopped = false;

    @Override
    public void onCreate() {
        super.onCreate();
        YorWakeCrypto.ensureChannels(this);
        client = new OkHttpClient.Builder()
                .pingInterval(45, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        stopped = false;
        SharedPreferences p = YorWakeCrypto.prefs(this);
        String camp = p.getString("camp", "yor-kladno");

        Intent openIntent = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(
                this, 0, openIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notif = new NotificationCompat.Builder(this, YorWakeCrypto.CHANNEL_SERVICE)
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle("YOR Uzel aktivní (" + camp + ")")
                .setContentText("Naslouchá šifrovaným nabídkám a zprávám bez Googlu")
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(pi)
                .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(FOREGROUND_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(FOREGROUND_ID, notif);
        }

        connectRelay();
        return START_STICKY;
    }

    private void connectRelay() {
        if (stopped) return;
        if (ws != null) {
            try { ws.close(1000, "reconnect"); } catch (Exception ignored) {}
            ws = null;
        }

        SharedPreferences p = YorWakeCrypto.prefs(this);
        String topicTag = p.getString("topicTag", "");
        String campKeyB64 = p.getString("campKeyB64", "");
        String myPeerId = p.getString("myPeerId", "");
        String relaysCsv = p.getString("relaysCsv", "wss://nos.lol,wss://relay.damus.io,wss://relay.primal.net");
        if (topicTag.isEmpty() || campKeyB64.isEmpty()) return;

        String[] relays = relaysCsv.split(",");
        String url = relays[relayIndex % relays.length].trim();
        relayIndex++;

        Request req = new Request.Builder().url(url).build();
        ws = client.newWebSocket(req, new WebSocketListener() {
            @Override
            public void onOpen(@NonNull WebSocket webSocket, @NonNull Response response) {
                long nowSec = System.currentTimeMillis() / 1000L;
                String sub = "[\"REQ\",\"yor-fg\",{\"kinds\":[24242],\"#t\":[\"" + topicTag + "\"],\"since\":" + nowSec + "}]";
                webSocket.send(sub);
            }

            @Override
            public void onMessage(@NonNull WebSocket webSocket, @NonNull String text) {
                try {
                    JSONArray arr = new JSONArray(text);
                    if (!"EVENT".equals(arr.optString(0))) return;
                    JSONObject ev = arr.optJSONObject(2);
                    if (ev == null) return;
                    String evId = ev.optString("id", "");
                    if (evId.isEmpty() || seenIds.contains(evId)) return;
                    if (seenIds.size() > 300) seenIds.clear();
                    seenIds.add(evId);

                    JSONObject env = YorWakeCrypto.decryptCampEvent(ev.optString("content", ""), campKeyB64);
                    YorWakeCrypto.handleDecryptedEnvelope(getApplicationContext(), env, myPeerId);
                } catch (Exception ignored) {}
            }

            @Override
            public void onFailure(@NonNull WebSocket webSocket, @NonNull Throwable t, @Nullable Response response) {
                scheduleReconnect();
            }

            @Override
            public void onClosed(@NonNull WebSocket webSocket, int code, @NonNull String reason) {
                scheduleReconnect();
            }
        });
    }

    private void scheduleReconnect() {
        if (stopped) return;
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(this::connectRelay, 8000);
    }

    @Override
    public void onDestroy() {
        stopped = true;
        handler.removeCallbacksAndMessages(null);
        if (ws != null) {
            try { ws.close(1000, "stopped"); } catch (Exception ignored) {}
        }
        if (client != null) {
            client.dispatcher().executorService().shutdown();
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
