package eu.reapps.reread;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.ViewGroup.LayoutParams;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONTokener;

/**
 * A page of the web, shown to be saved. It is somebody else's page with its own scripts, so it gets
 * nothing of the app: this WebView has no bridge and no interface, reads no files, and keeps its
 * cookies and its storage in a profile of its own.
 */
public class PageActivity extends AppCompatActivity {
    private static final String PROFILE = "pages";

    /** Too large for an Intent, which carries about a megabyte; both activities live in one process. */
    static String script = "";
    static String page = null;

    private WebView web;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String url = getIntent().getStringExtra("url");
        if (url == null || !url.startsWith("https://")) {
            finish();
            return;
        }

        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        Button close = new Button(this);
        close.setText(getIntent().getStringExtra("close"));
        close.setOnClickListener((pressed) -> finish());
        TextView address = new TextView(this);
        address.setSingleLine();
        address.setEllipsize(TextUtils.TruncateAt.END);
        Button save = new Button(this);
        save.setText(getIntent().getStringExtra("save"));
        save.setOnClickListener((pressed) -> {
            save.setEnabled(false);
            web.evaluateJavascript(script, (answer) -> {
                page = textOf(answer);
                if (page == null) save.setEnabled(true);
                else finish();
            });
        });
        bar.addView(close);
        bar.addView(address, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        bar.addView(save);

        web = new WebView(this);
        // Before anything is loaded, or it is too late to choose.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) WebViewCompat.setProfile(web, PROFILE);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void doUpdateVisitedHistory(WebView view, String shown, boolean reload) {
                address.setText(shown);
            }
        });

        LinearLayout all = new LinearLayout(this);
        all.setOrientation(LinearLayout.VERTICAL);
        all.addView(bar, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        all.addView(web, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(all);
        MainActivity.keepClearOfBars(all);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (web.canGoBack()) web.goBack();
                else finish();
            }
        });
        web.loadUrl(url);
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }

    /** The script answers with a text, and the WebView hands every answer over as JSON. */
    private static String textOf(String answer) {
        try {
            Object value = new JSONTokener(answer).nextValue();
            return value instanceof String ? (String) value : null;
        } catch (JSONException | NullPointerException notText) {
            return null;
        }
    }
}
