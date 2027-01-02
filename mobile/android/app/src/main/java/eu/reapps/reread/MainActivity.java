package eu.reapps.reread;

import android.os.Bundle;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugins, before super.onCreate: the bridge takes them up while it is made.
        registerPlugin(RereadHttpPlugin.class);
        registerPlugin(RereadPagesPlugin.class);
        registerPlugin(RereadSpeechPlugin.class);
        super.onCreate(savedInstanceState);

        // From Android 15 on an app is drawn under the system's bars. The pages keep clear of them by
        // standing between them, so no page has to know how tall a bar is on this phone.
        keepClearOfBars((View) getBridge().getWebView().getParent());
    }

    static void keepClearOfBars(View view) {
        ViewCompat.setOnApplyWindowInsetsListener(view, (shown, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime()
            );
            shown.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(view);
    }
}
