package com.dailydosepilates.bank;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.NotificationManagerCompat;

/**
 * Aplikasi HP bank Daily Dose: membuka halaman /hp-bank di WebView dan menyediakan jembatan
 * window.DailyDoseBank untuk menyimpan token HP, membuka izin notifikasi, dan membaca status.
 * Halaman lain di luar domain aplikasi dibuka di browser, bukan di sini.
 */
public class MainActivity extends AppCompatActivity {

    private WebView web;
    private View offline;
    private String baseHost;
    /** Host halaman yang sedang tampil; jembatan hanya menerima perintah dari domain aplikasi. */
    private volatile String currentHost;
    private boolean mainFrameError;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        web = findViewById(R.id.web);
        offline = findViewById(R.id.offline);
        baseHost = Uri.parse(BuildConfig.APP_URL).getHost();

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.addJavascriptInterface(new Bridge(), "DailyDoseBank");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && baseHost != null && baseHost.equals(uri.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                    // Tidak ada aplikasi untuk link ini; tetap di halaman sekarang.
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                currentHost = url == null ? null : Uri.parse(url).getHost();
                mainFrameError = false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                currentHost = url == null ? null : Uri.parse(url).getHost();
                offline.setVisibility(mainFrameError ? View.VISIBLE : View.GONE);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    mainFrameError = true;
                    offline.setVisibility(View.VISIBLE);
                }
            }
        });

        findViewById(R.id.retry).setOnClickListener(v -> {
            mainFrameError = false;
            offline.setVisibility(View.GONE);
            if (web.getUrl() == null) web.loadUrl(BuildConfig.APP_URL + "/hp-bank");
            else web.reload();
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (web.canGoBack()) {
                    web.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });

        if (savedInstanceState == null) web.loadUrl(BuildConfig.APP_URL + "/hp-bank");
        else web.restoreState(savedInstanceState);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    private boolean accessGranted() {
        return NotificationManagerCompat.getEnabledListenerPackages(this).contains(getPackageName());
    }

    /** Fungsi yang dipanggil halaman /hp-bank. */
    private class Bridge {
        /** Menyimpan token HP dari Daily Dose. Ditolak bila halaman bukan dari domain aplikasi. */
        @JavascriptInterface
        public boolean setBankToken(String token, String url, String packages) {
            String host = currentHost;
            if (host == null || baseHost == null || !host.equals(baseHost)) return false;
            boolean ok = BankSender.link(MainActivity.this, token, url, packages, baseHost);
            if (ok) {
                BankSender.ping(MainActivity.this);
                BankSender.flush(MainActivity.this);
            }
            return ok;
        }

        @JavascriptInterface
        public void openNotificationAccess() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, R.string.open_access_manual, Toast.LENGTH_LONG).show();
                }
            });
        }

        /**
         * Membuka halaman info aplikasi bawaan Android (bukan versi Xiaomi/Oppo), tempat menu
         * "Allow restricted settings" berada. Dicoba beberapa nama; terakhir halaman info biasa.
         */
        @JavascriptInterface
        public void openStockAppInfo() {
            runOnUiThread(() -> {
                Uri data = Uri.parse("package:" + getPackageName());
                String[] names = {
                    "com.android.settings.applications.InstalledAppDetailsTop",
                    "com.android.settings.applications.InstalledAppDetails",
                    "com.android.settings.Settings$AppInfoDashboardActivity"
                };
                for (String name : names) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, data);
                        intent.setClassName("com.android.settings", name);
                        startActivity(intent);
                        return;
                    } catch (RuntimeException ignored) {
                        // Coba nama berikutnya.
                    }
                }
                try {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, data));
                } catch (RuntimeException e) {
                    Toast.makeText(MainActivity.this, R.string.open_info_manual, Toast.LENGTH_LONG).show();
                }
            });
        }

        /** Status untuk tiga baris di halaman: tanpa token, nominal, atau teks notifikasi. */
        @JavascriptInterface
        public String bankStatus() {
            return "{\"linked\":" + BankSender.isLinked(MainActivity.this) + ",\"access\":" + accessGranted() + BankSender.statusJson(MainActivity.this) + "}";
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        BankSender.flush(this);
        // Pembaca disambungkan lagi setiap aplikasi dibuka (HP sering memutusnya diam-diam).
        if (BankSender.isLinked(this) && accessGranted()) {
            try {
                NotificationListenerService.requestRebind(new ComponentName(this, BankNotificationListener.class));
            } catch (RuntimeException ignored) {
                // Sistem menyambungkan sendiri saat notifikasi berikutnya.
            }
            BankSender.ping(this);
        }
    }
}
