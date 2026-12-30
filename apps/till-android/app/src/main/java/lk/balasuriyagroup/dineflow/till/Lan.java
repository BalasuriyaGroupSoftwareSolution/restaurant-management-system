package lk.balasuriyagroup.dineflow.till;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URL;
import java.net.URLConnection;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** Everything on the shop's own network: printers and other tills. Nothing here reaches the internet. */
final class Lan {
    /**
     * How to open connections. On a tablet with a SIM card, Android sends
     * everything over mobile data when the Wi-Fi has no internet, so the app
     * names the Wi-Fi itself.
     */
    interface Route {
        Socket socket() throws IOException;

        URLConnection open(URL url) throws IOException;
    }

    static final int PRINTER_PORT = 9100;
    private static final int TIMEOUT_MS = 5_000;
    private static final int MAX_ANSWER = 2 * 1024 * 1024;

    private final Route route;

    Lan(Route route) {
        this.route = route;
    }

    /** Sends bytes to a network printer and waits until it has them. */
    void print(String host, int port, byte[] data) throws IOException {
        InetAddress address = shopAddress(host);
        try (Socket socket = route.socket()) {
            socket.connect(new InetSocketAddress(address, port), TIMEOUT_MS);
            socket.getOutputStream().write(data);
            socket.shutdownOutput();
            // Wait for the printer to close, or a moment, so nothing is cut off on the way.
            socket.setSoTimeout(1_000);
            try {
                InputStream in = socket.getInputStream();
                while (in.read() >= 0) { /* some printers send their status */ }
            } catch (IOException ignored) {
                // Many printers just leave the line open.
            }
        }
    }

    static final class Fetched {
        int status;
        String body;
    }

    /** One request to another till's hub. Plain http and shop addresses only. */
    Fetched fetch(String address, String method, Map<String, String> headers, byte[] body) throws IOException {
        URL url = new URL(address);
        if (!"http".equals(url.getProtocol())) throw new IOException("Only addresses on the shop network");
        shopAddress(url.getHost());
        HttpURLConnection c = (HttpURLConnection) route.open(url);
        try {
            c.setConnectTimeout(TIMEOUT_MS);
            c.setReadTimeout(TIMEOUT_MS);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setRequestMethod(method);
            for (Map.Entry<String, String> h : headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
            if (body != null) {
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream out = c.getOutputStream()) {
                    out.write(body);
                }
            }
            Fetched f = new Fetched();
            f.status = c.getResponseCode();
            try (InputStream in = f.status >= 400 ? c.getErrorStream() : c.getInputStream()) {
                f.body = in == null ? "" : readAll(in);
            }
            return f;
        } finally {
            c.disconnect();
        }
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
            out.write(buffer, 0, n);
            if (out.size() > MAX_ANSWER) throw new IOException("Too much data");
        }
        return out.toString("UTF-8");
    }

    /** The website may only use the app to reach the shop's own network. */
    static InetAddress shopAddress(String host) throws IOException {
        InetAddress a = InetAddress.getByName(host);
        if (!(a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isLoopbackAddress())) throw new IOException("This address is not on the shop network");
        return a;
    }

    /** This tablet's addresses on the shop network. */
    static List<String> addresses() throws IOException {
        List<String> out = new ArrayList<>();
        for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            // Mobile data can have a private address too, and no kitchen screen can reach it.
            if (!n.isUp() || n.isLoopback() || n.getName().matches("(rmnet|ccmni|pdp|tun|ppp|dummy).*")) continue;
            for (InetAddress a : Collections.list(n.getInetAddresses())) if (a instanceof Inet4Address && a.isSiteLocalAddress()) out.add(a.getHostAddress());
        }
        return out;
    }

    /** Knocks on the printer port of every address beside this tablet's own. Takes about two seconds. */
    List<String> findPrinters(List<String> mine, int port) throws InterruptedException {
        TreeSet<String> found = new TreeSet<>((a, b) -> Integer.compare(last(a), last(b)) != 0 ? Integer.compare(last(a), last(b)) : a.compareTo(b));
        ExecutorService pool = Executors.newFixedThreadPool(64);
        for (String own : mine) {
            String net = own.substring(0, own.lastIndexOf('.') + 1);
            for (int i = 1; i < 255; i++) {
                String host = net + i;
                if (host.equals(own)) continue;
                pool.execute(() -> {
                    try (Socket s = route.socket()) {
                        s.connect(new InetSocketAddress(host, port), 500);
                        synchronized (found) {
                            found.add(host);
                        }
                    } catch (IOException ignored) {
                        // Nobody there, or not a printer.
                    }
                });
            }
        }
        pool.shutdown();
        pool.awaitTermination(10, TimeUnit.SECONDS);
        synchronized (found) {
            return new ArrayList<>(found);
        }
    }

    private static int last(String ip) {
        return Integer.parseInt(ip.substring(ip.lastIndexOf('.') + 1));
    }
}
