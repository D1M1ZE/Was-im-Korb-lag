package io.github.d1m1ze.korb;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Android-Hülle für „Was im Korb lag“.
 *
 * Lädt die Web-App von GitHub Pages in ein WebView. Der Service Worker der Web-App
 * speichert sie zwischen, danach geht sie auch offline. Updates der App kommen wie
 * bisher über GitHub Pages; diese Hülle muss dafür nicht neu installiert werden.
 *
 * Was ein Browser von selbst kann, ein WebView aber nicht, erledigt diese Klasse:
 * Kamera-Erlaubnis, Datei auswählen (Backup einspielen), Datei speichern und teilen
 * (über die Brücke window.KorbAndroid), Zurück-Taste.
 *
 * Die Daten liegen im Speicher dieser App, getrennt vom Browser. Umzug: im Browser
 * Backup speichern, hier einspielen.
 */
public class MainActivity extends Activity {
    static final String START_URL = "https://d1m1ze.github.io/Was-im-Korb-lag/";
    static final String ORIGIN_HOST = "d1m1ze.github.io";
    static final String ORIGIN_PATH = "/Was-im-Korb-lag/";

    private static final int REQ_CAMERA = 1;
    private static final int REQ_FILE = 2;
    private static final int REQ_SAVE = 3;

    private WebView web;
    private PermissionRequest pendingPermission;
    private ValueCallback<Uri[]> pendingFileCallback;
    private byte[] pendingSave;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // Kamerabild muss sofort laufen
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " KorbAndroid/1");

        web.addJavascriptInterface(new Bridge(), "KorbAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (state != null) web.restoreState(state);
        else web.loadUrl(START_URL);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    static boolean isOwn(Uri u) {
        return u != null && "https".equals(u.getScheme()) && ORIGIN_HOST.equals(u.getHost())
                && u.getPath() != null && (u.getPath() + "/").startsWith(ORIGIN_PATH);
    }

    /** Kamera-Anfragen nennen nur den Ursprung (https://d1m1ze.github.io/), ohne Pfad. */
    static boolean isOwnOrigin(Uri u) {
        return u != null && "https".equals(u.getScheme()) && ORIGIN_HOST.equals(u.getHost());
    }

    // ------------------------------------------------------------ Seiten laden

    private class Client extends WebViewClient {
        @Override
        // Alte Form (String): Gebaut wird gegen Android 6; neuere Android-Versionen
        // rufen sie über die neue Form auf.
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            Uri u = Uri.parse(url);
            if (isOwn(u)) return false;
            // Fremde Links (z. B. Quellenangabe) im Browser öffnen
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
            } catch (Exception e) {
                toast("Kein Browser gefunden.");
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (!req.isForMainFrame()) return;
            // Erster Start ohne Internet: die App ist noch nicht zwischengespeichert
            String html = "<!doctype html><meta charset=utf-8>"
                    + "<meta name=viewport content='width=device-width,initial-scale=1'>"
                    + "<body style='font-family:sans-serif;background:#f6f5f1;color:#222;padding:24px'>"
                    + "<h2>Keine Verbindung</h2>"
                    + "<p>Beim ersten Start braucht die App einmal Internet. Danach geht sie auch offline.</p>"
                    + "<p><a href='" + START_URL + "' style='display:inline-block;padding:12px 20px;"
                    + "background:#2f6f4f;color:#fff;border-radius:8px;text-decoration:none'>Nochmal versuchen</a></p>";
            view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        }
    }

    // ------------------------------------------------------------ Kamera, Datei auswählen

    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (!isOwnOrigin(request.getOrigin())) { request.deny(); return; }
            boolean wantsCamera = false;
            for (String r : request.getResources()) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsCamera = true;
            }
            if (!wantsCamera) { request.deny(); return; }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else {
                pendingPermission = request;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
            }
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingFileCallback != null) pendingFileCallback.onReceiveValue(null);
            pendingFileCallback = callback;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*"); // .json hat auf Android oft keinen passenden Typ
            try {
                startActivityForResult(Intent.createChooser(i, "Backup auswählen"), REQ_FILE);
            } catch (Exception e) {
                pendingFileCallback = null;
                toast("Keine Dateiauswahl gefunden.");
                return false;
            }
            return true;
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code != REQ_CAMERA || pendingPermission == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            pendingPermission.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            pendingPermission.deny();
            // „Nicht mehr fragen“ bzw. zweimal abgelehnt: Android fragt nicht mehr,
            // dann direkt die App-Einstellungen öffnen
            if (!shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) {
                toast("Bitte unter Berechtigungen die Kamera erlauben.");
                try {
                    startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName())));
                } catch (Exception e) { /* egal */ }
            }
        }
        pendingPermission = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == REQ_FILE) {
            if (pendingFileCallback == null) return;
            Uri[] uris = null;
            if (result == RESULT_OK && data != null && data.getData() != null) uris = new Uri[]{data.getData()};
            pendingFileCallback.onReceiveValue(uris);
            pendingFileCallback = null;
        } else if (code == REQ_SAVE) {
            boolean ok = false;
            if (result == RESULT_OK && data != null && data.getData() != null && pendingSave != null) {
                try {
                    OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt");
                    out.write(pendingSave);
                    out.close();
                    ok = true;
                } catch (Exception e) {
                    toast("Speichern fehlgeschlagen: " + e.getMessage());
                }
            }
            pendingSave = null;
            web.evaluateJavascript("window.korbAndroidSaved && window.korbAndroidSaved(" + ok + ")", null);
        }
    }

    // ------------------------------------------------------------ Zurück-Taste

    @Override
    public void onBackPressed() {
        // Offenen Dialog schließen wie mit Esc, sonst die App in den Hintergrund
        String js = "(function(){var d=[].slice.call(document.querySelectorAll('dialog[open]')).pop();"
                + "if(!d)return 'none';var e=new Event('cancel',{cancelable:true});d.dispatchEvent(e);"
                + "if(!e.defaultPrevented)d.close();return 'closed';})()";
        web.evaluateJavascript(js, new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String v) {
                if (!"\"closed\"".equals(v)) moveTaskToBack(true);
            }
        });
    }

    // ------------------------------------------------------------ Brücke für die Web-App

    private void toast(final String msg) {
        runOnUiThread(new Runnable() {
            public void run() { Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show(); }
        });
    }

    /** window.KorbAndroid in der Web-App (js/data-dialog.js) */
    private class Bridge {
        /** Datei speichern: Android fragt, wohin. Ergebnis kommt über window.korbAndroidSaved(ok). */
        @JavascriptInterface
        public void saveFile(final String name, final String mime, String base64) {
            final byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            runOnUiThread(new Runnable() {
                public void run() {
                    pendingSave = bytes;
                    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType(mime);
                    i.putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(i, REQ_SAVE);
                    } catch (Exception e) {
                        pendingSave = null;
                        toast("Speichern geht auf diesem Gerät nicht.");
                        web.evaluateJavascript("window.korbAndroidSaved && window.korbAndroidSaved(false)", null);
                    }
                }
            });
        }

        /** Datei über das Teilen-Menü weitergeben (Mail, Cloud, Claude-App …) */
        @JavascriptInterface
        public boolean shareFile(String name, String mime, String base64) {
            try {
                String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
                File dir = new File(getCacheDir(), "share");
                dir.mkdirs();
                for (File old : dir.listFiles()) old.delete();
                File f = new File(dir, safe);
                FileOutputStream out = new FileOutputStream(f);
                out.write(Base64.decode(base64, Base64.DEFAULT));
                out.close();
                Uri uri = Uri.parse("content://" + ShareProvider.AUTHORITY + "/" + safe);
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_STREAM, uri);
                i.putExtra(Intent.EXTRA_SUBJECT, name);
                i.setClipData(ClipData.newRawUri(name, uri));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(i, name));
                return true;
            } catch (Exception e) {
                toast("Teilen fehlgeschlagen: " + e.getMessage());
                return false;
            }
        }

        /** Text teilen (Zusammenfassung für Claude) */
        @JavascriptInterface
        public void shareText(String title, String text) {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_SUBJECT, title);
            i.putExtra(Intent.EXTRA_TEXT, text);
            startActivity(Intent.createChooser(i, title));
        }

        @JavascriptInterface
        public boolean copyText(String text) {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("Korb", text));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }
    }
}
