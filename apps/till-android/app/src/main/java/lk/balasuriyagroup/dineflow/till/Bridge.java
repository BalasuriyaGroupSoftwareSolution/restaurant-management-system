package lk.balasuriyagroup.dineflow.till;

import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import androidx.webkit.JavaScriptReplyProxy;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** What the till's website may ask of this tablet (apps/web/till/src/device.ts). Only that website can reach it. */
final class Bridge {
    /** What only the window itself can do. */
    interface Screen {
        boolean hasSecondScreen();

        void showSecondScreen(boolean on, String path) throws Exception;

        boolean locked();

        boolean lock(boolean on);
    }

    private static final int HUB_ANSWER_SECONDS = 10;

    private final Lan lan;
    private final DevicePrinters printers;
    private final Screen screen;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService workers = Executors.newCachedThreadPool();
    /** One job at a time for each printer, or two receipts come out mixed. */
    private final Map<String, Object> lines = new ConcurrentHashMap<>();
    private final Map<String, CompletableFuture<LanServer.Answer>> asked = new ConcurrentHashMap<>();
    private LanServer hub;
    private volatile JavaScriptReplyProxy till;

    Bridge(Lan lan, DevicePrinters printers, Screen screen) {
        this.lan = lan;
        this.printers = printers;
        this.screen = screen;
    }

    void received(String message, JavaScriptReplyProxy page) {
        till = page;
        workers.execute(() -> {
            JSONObject answer = new JSONObject();
            try {
                JSONObject ask = new JSONObject(message);
                answer.put("id", ask.getInt("id"));
                try {
                    Object value = call(ask.getString("call"), ask.getJSONObject("args"));
                    answer.put("value", value == null ? JSONObject.NULL : value);
                } catch (Exception e) {
                    answer.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
                }
            } catch (Exception notForUs) {
                return;
            }
            send(page, answer);
        });
    }

    private void send(JavaScriptReplyProxy page, JSONObject message) {
        String text = message.toString();
        main.post(() -> {
            try {
                page.postMessage(text);
            } catch (RuntimeException gone) {
                // The page was closed or loaded again.
            }
        });
    }

    private Object call(String name, JSONObject args) throws Exception {
        switch (name) {
            case "info":
                return new JSONObject().put("app", "android").put("version", BuildConfig.VERSION_NAME).put("model", Build.MANUFACTURER + " " + Build.MODEL).put("secondScreen", screen.hasSecondScreen());
            case "print-network": {
                String host = args.getString("host");
                int port = args.getInt("port");
                synchronized (line(host + ":" + port)) {
                    lan.print(host, port, bytes(args));
                }
                return null;
            }
            case "print-device": {
                String id = args.getString("id");
                synchronized (line(id)) {
                    printers.print(id, bytes(args));
                }
                return null;
            }
            case "printers":
                return printers.list(args.getBoolean("ask"));
            case "find-network-printers":
                return new JSONArray(lan.findPrinters(Lan.addresses(), Lan.PRINTER_PORT));
            case "lan-addresses":
                return new JSONArray(Lan.addresses());
            case "lan-fetch":
                return fetch(args);
            case "hub-start":
                return startHub(args.getInt("port"));
            case "hub-stop":
                stopHub();
                return null;
            case "hub-answer": {
                CompletableFuture<LanServer.Answer> waiting = asked.remove(args.getString("request"));
                if (waiting != null) waiting.complete(new LanServer.Answer(args.getInt("status"), strings(args.getJSONObject("headers")), args.getString("body").getBytes(StandardCharsets.UTF_8)));
                return null;
            }
            case "second-screen":
                screen.showSecondScreen(args.getBoolean("on"), args.getString("path"));
                return null;
            case "locked":
                return screen.locked();
            case "lock":
                return screen.lock(args.getBoolean("on"));
            default:
                throw new Exception("Update the DineFlow till app for this");
        }
    }

    private Object line(String printer) {
        return lines.computeIfAbsent(printer, (k) -> new Object());
    }

    private static byte[] bytes(JSONObject args) throws Exception {
        return Base64.decode(args.getString("data"), Base64.DEFAULT);
    }

    private static Map<String, String> strings(JSONObject from) throws Exception {
        Map<String, String> out = new HashMap<>();
        for (Iterator<String> keys = from.keys(); keys.hasNext(); ) {
            String key = keys.next();
            out.put(key, from.getString(key));
        }
        return out;
    }

    private JSONObject fetch(JSONObject args) throws Exception {
        byte[] body = args.isNull("body") ? null : args.getString("body").getBytes(StandardCharsets.UTF_8);
        Lan.Fetched f = lan.fetch(args.getString("url"), args.getString("method"), strings(args.getJSONObject("headers")), body);
        return new JSONObject().put("status", f.status).put("body", f.body);
    }

    // ---------- the hub for screens on the shop Wi-Fi ----------

    private synchronized JSONArray startHub(int port) throws Exception {
        stopHub();
        hub = new LanServer(port, this::askTill);
        List<String> addresses = Lan.addresses();
        return new JSONArray(addresses);
    }

    synchronized void stopHub() {
        if (hub != null) hub.stop();
        hub = null;
    }

    private LanServer.Answer askTill(LanServer.Request r) throws Exception {
        JavaScriptReplyProxy page = till;
        String id = UUID.randomUUID().toString();
        CompletableFuture<LanServer.Answer> answer = new CompletableFuture<>();
        asked.put(id, answer);
        try {
            JSONObject request = new JSONObject().put("id", id).put("method", r.method).put("url", r.url).put("ip", r.ip).put("authorization", r.authorization).put("body", r.body);
            send(page, new JSONObject().put("event", new JSONObject().put("type", "hub-request").put("request", request)));
            return answer.get(HUB_ANSWER_SECONDS, TimeUnit.SECONDS);
        } finally {
            asked.remove(id);
        }
    }

    void close() {
        stopHub();
        workers.shutdownNow();
    }
}
