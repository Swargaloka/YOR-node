package org.yornetwork.node;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

public class YorWakeWorker extends Worker {
    public YorWakeWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        SharedPreferences p = YorWakeCrypto.prefs(ctx);
        String topicTag = p.getString("topicTag", "");
        String campKeyB64 = p.getString("campKeyB64", "");
        String myPeerId = p.getString("myPeerId", "");
        String relaysCsv = p.getString("relaysCsv", "wss://nos.lol,wss://relay.damus.io");
        if (topicTag.isEmpty() || campKeyB64.isEmpty()) return Result.success();

        long nowSec = System.currentTimeMillis() / 1000L;
        long since = p.getLong("lastWorkSyncSec", nowSec - 960);

        String url = relaysCsv.split(",")[0].trim();
        OkHttpClient client = new OkHttpClient.Builder()
                .connectTimeout(5, TimeUnit.SECONDS)
                .readTimeout(5, TimeUnit.SECONDS)
                .build();

        CountDownLatch latch = new CountDownLatch(1);
        Request req = new Request.Builder().url(url).build();

        WebSocket ws = client.newWebSocket(req, new WebSocketListener() {
            @Override
            public void onOpen(@NonNull WebSocket webSocket, @NonNull Response response) {
                String sub = "[\"REQ\",\"yor-wm\",{\"kinds\":[24242],\"#t\":[\"" + topicTag + "\"],\"since\":" + since + ",\"limit\":20}]";
                webSocket.send(sub);
            }

            @Override
            public void onMessage(@NonNull WebSocket webSocket, @NonNull String text) {
                try {
                    JSONArray arr = new JSONArray(text);
                    String frame = arr.optString(0);
                    if ("EOSE".equals(frame)) {
                        webSocket.close(1000, "done");
                        latch.countDown();
                        return;
                    }
                    if ("EVENT".equals(frame)) {
                        JSONObject ev = arr.optJSONObject(2);
                        if (ev != null) {
                            JSONObject env = YorWakeCrypto.decryptCampEvent(ev.optString("content", ""), campKeyB64);
                            YorWakeCrypto.handleDecryptedEnvelope(ctx, env, myPeerId);
                        }
                    }
                } catch (Exception ignored) {}
            }

            @Override
            public void onFailure(@NonNull WebSocket webSocket, @NonNull Throwable t, @Nullable Response response) {
                latch.countDown();
            }

            @Override
            public void onClosed(@NonNull WebSocket webSocket, int code, @NonNull String reason) {
                latch.countDown();
            }
        });

        try {
            latch.await(4500, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {}
        try { ws.close(1000, "timeout"); } catch (Exception ignored) {}
        client.dispatcher().executorService().shutdown();

        p.edit().putLong("lastWorkSyncSec", nowSec).apply();
        return Result.success();
    }
}
