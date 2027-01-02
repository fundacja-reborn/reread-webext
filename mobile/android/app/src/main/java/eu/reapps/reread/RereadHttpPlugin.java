package eu.reapps.reread;

import android.util.Base64;
import android.webkit.WebSettings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.IOException;
import java.util.Iterator;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.CookieJar;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.BufferedSink;
import okio.Okio;

/**
 * Requests to other hosts, for `mobile/src/network.js`. OkHttp and not the system's own connection,
 * because that one refuses the methods WebDAV is made of (PROPFIND, MKCOL).
 *
 * No cookies are kept and nothing is cached. The body of an answer goes into a file of the app's
 * cache, and the page reads it from there and gives the file back (`release`).
 */
@CapacitorPlugin(name = "RereadHttp")
public class RereadHttpPlugin extends Plugin {
    private final Map<String, Call> running = new ConcurrentHashMap<>();
    private OkHttpClient following;
    private OkHttpClient staying;
    private File answers;
    private String agent;

    @Override
    public void load() {
        // How long a whole request may take is the page's to say: it cancels what took too long.
        following = new OkHttpClient.Builder()
            .cookieJar(CookieJar.NO_COOKIES)
            .cache(null)
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .writeTimeout(120, TimeUnit.SECONDS)
            .build();
        staying = following.newBuilder().followRedirects(false).followSslRedirects(false).build();
        agent = WebSettings.getDefaultUserAgent(getContext());
        answers = new File(getContext().getCacheDir(), "answers");
        File[] left = answers.listFiles();
        if (left != null) for (File file : left) file.delete();
        answers.mkdirs();
    }

    @PluginMethod
    public void request(PluginCall call) {
        String id = call.getString("id", "");
        Request request;
        try {
            Request.Builder builder = new Request.Builder().url(call.getString("url", "")).header("User-Agent", agent);
            JSObject headers = call.getObject("headers", new JSObject());
            for (Iterator<String> names = headers.keys(); names.hasNext(); ) {
                String name = names.next();
                builder.header(name, headers.getString(name, ""));
            }
            String method = call.getString("method", "GET");
            String body = call.getString("body");
            RequestBody sent = body != null ? RequestBody.create(Base64.decode(body, Base64.DEFAULT)) : null;
            if (sent == null && (method.equals("POST") || method.equals("PUT") || method.equals("PATCH"))) {
                sent = RequestBody.create(new byte[0]);
            }
            request = builder.method(method, sent).build();
        } catch (IllegalArgumentException refused) {
            call.reject("Not a request: " + refused.getMessage());
            return;
        }

        Call asked = (Boolean.TRUE.equals(call.getBoolean("follow", true)) ? following : staying).newCall(request);
        running.put(id, asked);
        asked.enqueue(new Callback() {
            @Override
            public void onFailure(Call failed, IOException error) {
                running.remove(id);
                call.reject(error.getClass().getSimpleName());
            }

            @Override
            public void onResponse(Call answered, Response response) {
                File file = new File(answers, UUID.randomUUID().toString());
                try (ResponseBody body = response.body(); BufferedSink sink = Okio.buffer(Okio.sink(file))) {
                    if (body != null) sink.writeAll(body.source());
                } catch (IOException error) {
                    file.delete();
                    call.reject(error.getClass().getSimpleName());
                    return;
                } finally {
                    running.remove(id);
                }
                JSObject headers = new JSObject();
                for (String name : response.headers().names()) headers.put(name.toLowerCase(), response.header(name));
                JSObject answer = new JSObject();
                answer.put("status", response.code());
                answer.put("statusText", response.message());
                answer.put("url", response.request().url().toString());
                answer.put("headers", headers);
                answer.put("path", file.getAbsolutePath());
                call.resolve(answer);
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        Call asked = running.remove(call.getString("id", ""));
        if (asked != null) asked.cancel();
        call.resolve();
    }

    @PluginMethod
    public void release(PluginCall call) {
        File file = new File(call.getString("path", ""));
        // Only what this plugin wrote: the path comes from a page.
        if (answers.equals(file.getParentFile())) file.delete();
        call.resolve();
    }
}
