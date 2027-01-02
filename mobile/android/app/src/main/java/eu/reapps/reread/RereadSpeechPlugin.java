package eu.reapps.reread;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Android's own speech service, for `mobile/src/speech.js`: the engine and the voices are the ones
 * chosen in the phone's settings. Whether a voice needs the network goes along with it, and the
 * page speaks with none that does (D155).
 */
@CapacitorPlugin(name = "RereadSpeech")
public class RereadSpeechPlugin extends Plugin {
    private TextToSpeech engine;
    /** Null until the service has answered. */
    private Boolean working = null;
    private final List<Runnable> waiting = new ArrayList<>();

    private synchronized void whenReady(PluginCall call, Runnable then) {
        Runnable guarded = () -> {
            if (Boolean.TRUE.equals(working)) then.run();
            else call.reject("No speech service");
        };
        if (working != null) {
            guarded.run();
            return;
        }
        waiting.add(guarded);
        if (engine == null) engine = new TextToSpeech(getContext(), this::ready);
    }

    private synchronized void ready(int status) {
        working = status == TextToSpeech.SUCCESS;
        if (working) engine.setOnUtteranceProgressListener(new Progress());
        for (Runnable run : waiting) run.run();
        waiting.clear();
    }

    @PluginMethod
    public void voices(PluginCall call) {
        whenReady(call, () -> {
            JSArray list = new JSArray();
            Set<Voice> voices = engine.getVoices();
            Voice usual = engine.getDefaultVoice();
            if (voices != null) {
                for (Voice voice : voices) {
                    if (voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    JSObject one = new JSObject();
                    one.put("name", voice.getName());
                    one.put("voiceURI", voice.getName());
                    one.put("lang", voice.getLocale().toLanguageTag());
                    one.put("localService", !voice.isNetworkConnectionRequired());
                    one.put("default", usual != null && usual.getName().equals(voice.getName()));
                    list.put(one);
                }
            }
            JSObject answer = new JSObject();
            answer.put("engine", engine.getDefaultEngine());
            answer.put("voices", list);
            call.resolve(answer);
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        whenReady(call, () -> {
            String wanted = call.getString("voice");
            Voice chosen = null;
            if (wanted != null && engine.getVoices() != null) {
                for (Voice voice : engine.getVoices()) if (voice.getName().equals(wanted)) chosen = voice;
            }
            if (chosen != null) engine.setVoice(chosen);
            else engine.setLanguage(Locale.forLanguageTag(call.getString("lang", "")));
            engine.setSpeechRate(call.getFloat("rate", 1f));
            int taken = engine.speak(call.getString("text", ""), TextToSpeech.QUEUE_ADD, new Bundle(), call.getString("id"));
            if (taken == TextToSpeech.SUCCESS) call.resolve();
            else call.reject("The speech service refused the text");
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (engine != null) engine.stop();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (engine != null) engine.shutdown();
    }

    private class Progress extends UtteranceProgressListener {
        private void tell(String id, String type, JSObject event) {
            event.put("id", id);
            event.put("type", type);
            notifyListeners("speech", event);
        }

        @Override
        public void onStart(String id) {
            tell(id, "start", new JSObject());
        }

        @Override
        public void onDone(String id) {
            tell(id, "end", new JSObject());
        }

        @Override
        public void onError(String id) {
            onError(id, TextToSpeech.ERROR);
        }

        @Override
        public void onError(String id, int code) {
            JSObject event = new JSObject();
            event.put("error", "synthesis-failed");
            event.put("code", code);
            tell(id, "error", event);
        }

        @Override
        public void onRangeStart(String id, int start, int end, int frame) {
            JSObject event = new JSObject();
            event.put("charIndex", start);
            event.put("charLength", end - start);
            tell(id, "boundary", event);
        }
    }
}
