package com.bomba.bombascope;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * BombaScope: a WebView around assets/dashboard.html and assets/lens.html.
 *
 * Java pushes data into the page with these hooks (same as the first version):
 *   window.__perms({granted, wifiOn})
 *   window.__sample({t, wifiOn, throttled, connected, ssid, bssid, rssi, freq})
 *   window.__scan({t, throttled, fresh, aps:[{ssid, bssid, rssi, freq}]})
 * New in this version:
 *   window.__mag({t, x, y, z})        magnetometer, microtesla, about 25 per second
 *   window.__heading({h, acc})        compass heading of the back camera, degrees, about 30 per second
 * The page calls back through window.Android:
 *   requestPerms(), rescan(), startMag(), stopMag(), vibrate(ms)
 */
public class MainActivity extends Activity implements SensorEventListener {

    private static final int REQ_SENSING = 1;
    private static final int REQ_CAMERA = 2;
    private static final long SAMPLE_MS = 500;      // connected-AP RSSI poll
    private static final long SCAN_MS = 30000;      // Android allows ~4 scans per 2 min

    private WebView web;
    private WifiManager wifi;
    private SensorManager sensors;
    private Sensor magnetometer;
    private Sensor rotation;
    private final float[] rotM = new float[9];
    private long lastHeadPush = 0;
    private int headAcc = 3;
    private final Handler main = new Handler(Looper.getMainLooper());
    private PermissionRequest pendingCamera;
    private boolean pageReady = false;
    private boolean magOn = false;
    private long lastMagPush = 0;
    private long lastScanRequest = 0;
    private boolean lastScanThrottled = false;

    private final Runnable sampler = new Runnable() {
        @Override public void run() {
            pushSample();
            if (System.currentTimeMillis() - lastScanRequest > SCAN_MS) requestScan();
            main.postDelayed(this, SAMPLE_MS);
        }
    };

    private final BroadcastReceiver scanReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            boolean fresh = i.getBooleanExtra(WifiManager.EXTRA_RESULTS_UPDATED, false);
            pushScan(fresh);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        sensors = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        magnetometer = sensors != null ? sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) : null;
        rotation = sensors != null ? sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) : null;

        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);

        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                pageReady = true;
                pushPerms();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // The lens page asks for the camera through getUserMedia; grant it
            // once the app itself holds the CAMERA permission.
            @Override public void onPermissionRequest(final PermissionRequest req) {
                main.post(new Runnable() { @Override public void run() { handleCameraRequest(req); } });
            }
        });

        if (state != null) web.restoreState(state);
        else web.loadUrl("file:///android_asset/dashboard.html");

        if (!hasSensingPermission()) requestSensingPermissions();
    }

    /* ---------------- permissions ---------------- */

    private String[] sensingPermissions() {
        List<String> p = new ArrayList<>();
        p.add(Manifest.permission.ACCESS_FINE_LOCATION);
        p.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        if (Build.VERSION.SDK_INT >= 33) p.add("android.permission.NEARBY_WIFI_DEVICES"); // literal so older build tools compile it
        return p.toArray(new String[0]);
    }

    private boolean hasSensingPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestSensingPermissions() {
        requestPermissions(sensingPermissions(), REQ_SENSING);
    }

    private void handleCameraRequest(PermissionRequest req) {
        boolean wantsVideo = false;
        for (String r : req.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsVideo = true;
        }
        if (!wantsVideo) { req.deny(); return; }
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            pendingCamera = req;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_CAMERA && pendingCamera != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                pendingCamera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else {
                pendingCamera.deny();
            }
            pendingCamera = null;
        } else if (code == REQ_SENSING) {
            pushPerms();
            requestScan();
        }
    }

    /* ---------------- Wi-Fi sensing ---------------- */

    private void requestScan() {
        lastScanRequest = System.currentTimeMillis();
        try {
            if (wifi != null && hasSensingPermission()) lastScanThrottled = !wifi.startScan();
        } catch (Exception ignored) { }
    }

    @SuppressWarnings("deprecation")
    private void pushSample() {
        if (!pageReady || wifi == null) return;
        try {
            JSONObject o = new JSONObject();
            o.put("t", System.currentTimeMillis());
            o.put("wifiOn", wifi.isWifiEnabled());
            o.put("throttled", lastScanThrottled);
            WifiInfo info = wifi.getConnectionInfo();
            boolean connected = info != null && info.getNetworkId() != -1 && info.getRssi() > -127;
            o.put("connected", connected);
            if (connected) {
                o.put("ssid", cleanSsid(info.getSSID()));
                o.put("bssid", info.getBSSID() == null ? "connected" : info.getBSSID());
                o.put("rssi", info.getRssi());
                o.put("freq", info.getFrequency());
            }
            js("window.__sample&&window.__sample(" + o + ")");
        } catch (Exception ignored) { }
    }

    private void pushScan(boolean fresh) {
        if (!pageReady || wifi == null || !hasSensingPermission()) return;
        try {
            JSONArray aps = new JSONArray();
            for (ScanResult r : wifi.getScanResults()) {
                JSONObject a = new JSONObject();
                a.put("ssid", r.SSID == null ? "" : r.SSID);
                a.put("bssid", r.BSSID);
                a.put("rssi", r.level);
                a.put("freq", r.frequency);
                aps.put(a);
            }
            JSONObject o = new JSONObject();
            o.put("t", System.currentTimeMillis());
            o.put("throttled", lastScanThrottled);
            o.put("fresh", fresh);
            o.put("aps", aps);
            js("window.__scan&&window.__scan(" + o + ")");
        } catch (Exception ignored) { }
    }

    private void pushPerms() {
        if (!pageReady) return;
        try {
            JSONObject o = new JSONObject();
            o.put("granted", hasSensingPermission());
            o.put("wifiOn", wifi != null && wifi.isWifiEnabled());
            js("window.__perms&&window.__perms(" + o + ")");
        } catch (Exception ignored) { }
    }

    private static String cleanSsid(String s) {
        if (s == null || s.equals("<unknown ssid>")) return "(hidden)";
        if (s.length() > 1 && s.startsWith("\"") && s.endsWith("\"")) return s.substring(1, s.length() - 1);
        return s;
    }

    /* ---------------- magnetometer (stud finder) ---------------- */

    private void setMag(boolean on) {
        if (magnetometer == null || on == magOn) return;
        magOn = on;
        if (on) sensors.registerListener(this, magnetometer, SensorManager.SENSOR_DELAY_GAME);
        else sensors.unregisterListener(this, magnetometer);
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        long now = System.currentTimeMillis();
        if (e.sensor.getType() == Sensor.TYPE_ROTATION_VECTOR) {
            if (now - lastHeadPush < 33 || !pageReady) return;
            lastHeadPush = now;
            SensorManager.getRotationMatrixFromVector(rotM, e.values);
            // Back camera looks along the device's -Z axis. Earth frame: x = east, y = north.
            double vx = -rotM[2], vy = -rotM[5];
            double h;
            if (Math.hypot(vx, vy) > 0.35) h = Math.toDegrees(Math.atan2(vx, vy));
            else h = Math.toDegrees(Math.atan2(rotM[1], rotM[4]));   // lying flat: top edge
            if (h < 0) h += 360;
            js("window.__heading&&window.__heading({h:" + Math.round(h * 10) / 10.0 + ",acc:" + headAcc + "})");
            return;
        }
        if (now - lastMagPush < 40 || !pageReady) return;   // about 25 per second
        lastMagPush = now;
        js("window.__mag&&window.__mag({t:" + now + ",x:" + e.values[0] + ",y:" + e.values[1] + ",z:" + e.values[2] + "})");
    }

    @Override public void onAccuracyChanged(Sensor s, int a) {
        if (s.getType() == Sensor.TYPE_MAGNETIC_FIELD || s.getType() == Sensor.TYPE_ROTATION_VECTOR) headAcc = a;
    }

    /* ---------------- plumbing ---------------- */

    private void js(final String code) {
        main.post(new Runnable() { @Override public void run() { web.evaluateJavascript(code, null); } });
    }

    private class Bridge {
        @JavascriptInterface public void requestPerms() {
            main.post(new Runnable() { @Override public void run() { requestSensingPermissions(); } });
        }
        @JavascriptInterface public void rescan() {
            main.post(new Runnable() { @Override public void run() { requestScan(); } });
        }
        @JavascriptInterface public void startMag() {
            main.post(new Runnable() { @Override public void run() { setMag(true); } });
        }
        @JavascriptInterface public void stopMag() {
            main.post(new Runnable() { @Override public void run() { setMag(false); } });
        }
        @JavascriptInterface public boolean hasMag() { return magnetometer != null; }
        @JavascriptInterface public void vibrate(int ms) {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null) v.vibrate(VibrationEffect.createOneShot(Math.max(10, Math.min(ms, 500)),
                    VibrationEffect.DEFAULT_AMPLITUDE));
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        IntentFilter f = new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(scanReceiver, f, 0x2 /* Context.RECEIVER_EXPORTED */);
        else registerReceiver(scanReceiver, f);
        main.post(sampler);
        pushPerms();
        if (rotation != null) sensors.registerListener(this, rotation, SensorManager.SENSOR_DELAY_GAME);
    }

    @Override
    protected void onPause() {
        super.onPause();
        main.removeCallbacks(sampler);
        try { unregisterReceiver(scanReceiver); } catch (Exception ignored) { }
        if (sensors != null) sensors.unregisterListener(this);
        magOn = false;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
