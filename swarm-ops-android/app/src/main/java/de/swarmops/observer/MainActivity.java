package de.swarmops.observer;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.WindowInsets;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "swarm-ops.invalid";
    private static final String SOURCE = "https://niknight1403.github.io/Agentforge2/swarm/";
    private static final int MAX_BYTES = 256 * 1024;
    private static final long DEADLINE_MS = 8500;
    private WebView web;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xff081321);
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            }
            return insets;
        });
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setDomStorageEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!"GET".equals(request.getMethod()) || !"https".equals(uri.getScheme())
                        || !APP_HOST.equals(uri.getEncodedAuthority()) || uri.getEncodedQuery() != null) {
                    return error(403, "Forbidden");
                }
                String path = uri.getEncodedPath();
                if ("/data/metrics.json".equals(path)) return snapshot("metrics.json");
                if ("/data/providers.json".equals(path)) return snapshot("providers.json");
                String mime;
                if ("/index.html".equals(path)) mime = "text/html";
                else if ("/style.css".equals(path)) mime = "text/css";
                else if ("/app.mjs".equals(path) || "/model.mjs".equals(path) || "/jobs.mjs".equals(path)) mime = "text/javascript";
                else return error(404, "Not Found");
                try {
                    return response(mime, 200, "OK", getAssets().open(path.substring(1)));
                } catch (IOException e) {
                    return error(500, "Asset unavailable");
                }
            }
        });
        setContentView(web);
        web.loadUrl("https://" + APP_HOST + "/index.html");
    }

    private static WebResourceResponse snapshot(String file) {
        HttpsURLConnection conn = null;
        final long deadline = android.os.SystemClock.elapsedRealtime() + DEADLINE_MS;
        try {
            conn = (HttpsURLConnection) new URL(SOURCE + file).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "application/json");
            conn.setConnectTimeout(4000);
            conn.setReadTimeout(4000);
            conn.setUseCaches(false);
            if (conn.getResponseCode() != 200) return error(502, "Snapshot unavailable");
            String type = conn.getContentType();
            if (type == null || !type.toLowerCase(Locale.ROOT).split(";", 2)[0].trim().equals("application/json")
                    || conn.getContentLengthLong() > MAX_BYTES) return error(502, "Invalid snapshot");
            try (InputStream input = conn.getInputStream();
                 ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
                byte[] chunk = new byte[4096];
                int n;
                while ((n = input.read(chunk)) != -1) {
                    if (android.os.SystemClock.elapsedRealtime() > deadline || buffer.size() + n > MAX_BYTES)
                        return error(502, "Snapshot exceeded limits");
                    buffer.write(chunk, 0, n);
                }
                if (android.os.SystemClock.elapsedRealtime() > deadline)
                    return error(502, "Snapshot timeout");
                return response("application/json", 200, "OK", new ByteArrayInputStream(buffer.toByteArray()));
            }
        } catch (IOException | RuntimeException e) {
            return error(502, "Snapshot unavailable");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static WebResourceResponse response(String mime, int status, String reason, InputStream data) {
        return new WebResourceResponse(mime, "UTF-8", status, reason,
                Collections.singletonMap("Cache-Control", "no-store"), data);
    }

    private static WebResourceResponse error(int status, String reason) {
        return response("text/plain", status, reason,
                new ByteArrayInputStream(reason.getBytes(StandardCharsets.UTF_8)));
    }

    @Override protected void onDestroy() {
        if (web != null) {
            setContentView(new android.widget.FrameLayout(this));
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
