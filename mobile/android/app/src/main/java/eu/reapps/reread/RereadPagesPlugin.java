package eu.reapps.reread;

import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Opens a page of the web in a view of its own ({@link PageActivity}) and answers with what the
 * reader's script made of it when Save was pressed, or with null when the view was closed.
 */
@CapacitorPlugin(name = "RereadPages")
public class RereadPagesPlugin extends Plugin {
    @PluginMethod
    public void open(PluginCall call) {
        PageActivity.script = call.getString("script", "");
        PageActivity.page = null;
        Intent intent = new Intent(getContext(), PageActivity.class)
            .putExtra("url", call.getString("url", ""))
            .putExtra("save", call.getString("save", ""))
            .putExtra("close", call.getString("close", ""));
        startActivityForResult(call, intent, "closed");
    }

    @ActivityCallback
    private void closed(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject answer = new JSObject();
        answer.put("page", PageActivity.page == null ? JSObject.NULL : PageActivity.page);
        PageActivity.page = null;
        call.resolve(answer);
    }
}
