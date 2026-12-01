package com.nexzek.nexbizos;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.content.Context;
import android.net.Uri;
import android.net.http.SslError;
import android.print.PrintManager;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private WebView web;
    private String origin;
    private LinearLayout layout;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(layout);
        String savedOrigin = getPreferences(MODE_PRIVATE).getString("origin", "");
        if (savedOrigin.isEmpty()) configure(); else open(savedOrigin);
    }

    private void configure() {
        if (web != null) { web.destroy(); web = null; }
        layout.removeAllViews();
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(32, 40, 32, 24);
        TextView title = new TextView(this);
        title.setText("NEXBIZOS\nConnect your business server");
        title.setTextSize(24);
        form.addView(title);
        TextView help = new TextView(this);
        help.setText("Enter your business HTTPS address. Your administrator supplies this after deploying NEXBIZOS. All connected devices use the same business records.");
        help.setTextSize(16);
        help.setPadding(0, 24, 0, 24);
        form.addView(help);
        EditText address = new EditText(this);
        address.setSingleLine(true);
        address.setHint("https://your-business-address");
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setText(getPreferences(MODE_PRIVATE).getString("origin", ""));
        form.addView(address);
        Button connect = new Button(this);
        connect.setText("Connect to workspace");
        connect.setOnClickListener(view -> {
            try {
                Uri uri = Uri.parse(address.getText().toString().trim());
                if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                    || uri.getQuery() != null || uri.getFragment() != null
                    || (uri.getPath() != null && !uri.getPath().isEmpty() && !"/".equals(uri.getPath()))) {
                    throw new IllegalArgumentException();
                }
                String value = "https://" + uri.getEncodedAuthority();
                getPreferences(MODE_PRIVATE).edit().putString("origin", value).apply();
                open(value);
            } catch (Exception error) {
                Toast.makeText(this, "Enter a valid HTTPS address without a path.", Toast.LENGTH_LONG).show();
            }
        });
        form.addView(connect);
        layout.addView(form);
    }

    private boolean sameOrigin(String value) {
        Uri expected = Uri.parse(origin);
        Uri actual = Uri.parse(value);
        int expectedPort = expected.getPort() == -1 ? 443 : expected.getPort();
        int actualPort = actual.getPort() == -1 ? 443 : actual.getPort();
        return "https".equals(actual.getScheme()) && expected.getHost().equalsIgnoreCase(actual.getHost() == null ? "" : actual.getHost())
            && expectedPort == actualPort && actual.getUserInfo() == null;
    }

    private void open(String value) {
        origin = value;
        layout.removeAllViews();
        Button settings = new Button(this);
        settings.setText("NEXBIZOS · Connection settings");
        settings.setOnClickListener(view -> new AlertDialog.Builder(this)
            .setMessage("Return to connection settings? Sign out first when changing businesses on a shared device.")
            .setNegativeButton("Stay here", null).setPositiveButton("Connection settings", (dialog, which) -> configure()).show());
        layout.addView(settings);
        web = new WebView(this);
        WebSettings options = web.getSettings();
        options.setJavaScriptEnabled(true);
        options.setDomStorageEnabled(true);
        options.setAllowFileAccess(false);
        options.setAllowContentAccess(false);
        options.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        options.setSafeBrowsingEnabled(true);
        web.addJavascriptInterface(new Printer(), "NexbizosDevice");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !sameOrigin(request.getUrl().toString());
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                Toast.makeText(MainActivity.this, "A valid HTTPS certificate is required.", Toast.LENGTH_LONG).show();
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (sameOrigin(url)) view.evaluateJavascript("window.print = function(){ NexbizosDevice.printReceipt(); };", null);
            }
        });
        layout.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        web.loadUrl(origin + "/?mode=pos");
    }

    public final class Printer {
        @JavascriptInterface public void printReceipt() {
            runOnUiThread(() -> {
                if (web == null || !sameOrigin(web.getUrl())) return;
                PrintManager manager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                manager.print("NEXBIZOS receipt", web.createPrintDocumentAdapter("NEXBIZOS receipt"), null);
            });
        }
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
    @Override public void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
