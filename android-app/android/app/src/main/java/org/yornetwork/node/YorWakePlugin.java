package org.yornetwork.node;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

@CapacitorPlugin(name = "YorWake")
public class YorWakePlugin extends Plugin {
    private static final String WORK_NAME = "yor_wake_periodic_sync";

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long vCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pi.getLongVersionCode() : pi.versionCode;
            JSObject ret = new JSObject();
            ret.put("versionCode", vCode);
            ret.put("versionName", pi.versionName != null ? pi.versionName : "0.3.0");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Nelze přečíst verzi aplikace: " + e.getMessage());
        }
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String url = call.getString("url", "https://github.com/Swargaloka/YOR-node/releases/latest/download/yor-node-android.apk");
        Context ctx = getContext();

        new Thread(() -> {
            try {
                OkHttpClient client = new OkHttpClient.Builder()
                        .followRedirects(true)
                        .followSslRedirects(true)
                        .connectTimeout(20, TimeUnit.SECONDS)
                        .readTimeout(120, TimeUnit.SECONDS)
                        .build();

                Request req = new Request.Builder().url(url).build();
                try (Response resp = client.newCall(req).execute()) {
                    if (!resp.isSuccessful() || resp.body() == null) {
                        call.reject("Stažení APK selhalo (HTTP " + resp.code() + ")");
                        return;
                    }
                    File outFile = new File(ctx.getCacheDir(), "yor-node-update.apk");
                    try (InputStream is = resp.body().byteStream();
                         FileOutputStream fos = new FileOutputStream(outFile)) {
                        byte[] buf = new byte[16384];
                        int read;
                        while ((read = is.read(buf)) != -1) {
                            fos.write(buf, 0, read);
                        }
                    }

                    Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", outFile);
                    Intent install = new Intent(Intent.ACTION_VIEW);
                    install.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    ctx.startActivity(install);

                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    ret.put("bytes", outFile.length());
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject("Aktualizace selhala: " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void configure(PluginCall call) {
        Context ctx = getContext();
        String mode = call.getString("mode", "foreground");
        String camp = call.getString("camp", "yor-kladno");
        String topicTag = call.getString("topicTag", "");
        String publicTopicTag = call.getString("publicTopicTag", "yor-public-catalog-v1");
        String campKeyB64 = call.getString("campKeyB64", "");
        String myPeerId = call.getString("myPeerId", "");

        StringBuilder relaysSb = new StringBuilder();
        JSArray relaysArr = call.getArray("relays");
        if (relaysArr != null) {
            for (int i = 0; i < relaysArr.length(); i++) {
                String r = relaysArr.optString(i, "");
                if (!r.isEmpty()) {
                    if (relaysSb.length() > 0) relaysSb.append(",");
                    relaysSb.append(r);
                }
            }
        }
        String relaysCsv = relaysSb.length() > 0 ? relaysSb.toString() : "wss://nos.lol,wss://relay.damus.io,wss://relay.primal.net";

        SharedPreferences.Editor ed = YorWakeCrypto.prefs(ctx).edit();
        ed.putString("mode", mode);
        ed.putString("camp", camp);
        ed.putString("topicTag", topicTag);
        ed.putString("publicTopicTag", publicTopicTag);
        ed.putString("campKeyB64", campKeyB64);
        ed.putString("myPeerId", myPeerId);
        ed.putString("relaysCsv", relaysCsv);
        ed.apply();

        Intent svcIntent = new Intent(ctx, YorWakeForegroundService.class);
        WorkManager wm = WorkManager.getInstance(ctx);

        if ("foreground".equals(mode)) {
            wm.cancelUniqueWork(WORK_NAME);
            ContextCompat.startForegroundService(ctx, svcIntent);
        } else if ("workmanager".equals(mode)) {
            ctx.stopService(svcIntent);
            Constraints cons = new Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build();
            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(YorWakeWorker.class, 15, TimeUnit.MINUTES)
                    .setConstraints(cons)
                    .build();
            wm.enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, req);
        } else {
            ctx.stopService(svcIntent);
            wm.cancelUniqueWork(WORK_NAME);
        }

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("mode", mode);
        ret.put("message", "foreground".equals(mode)
                ? "⚡ Živý uzel (Foreground Service WSS) je aktivní."
                : "workmanager".equals(mode)
                ? "🔋 Úsporný sběrač (WorkManager každých 15 min) je naplánován."
                : "⏸️ Probouzení na pozadí vypnuto.");
        call.resolve(ret);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                i.setData(Uri.parse("package:" + ctx.getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testNotification(PluginCall call) {
        String title = call.getString("title", "YOR Uzel");
        String body = call.getString("body", "Test nativní notifikace proběhl úspěšně.");
        YorWakeCrypto.showAlertNotification(getContext(), title, body);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }
}
