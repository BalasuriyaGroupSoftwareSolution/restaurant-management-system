package lk.balasuriyagroup.dineflow.till;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * A very small web server for kitchen screens, customer displays and other
 * tills on the shop Wi-Fi. It only carries requests: the till itself (the
 * website, HubDesk) decides every answer, as it does on Windows.
 */
final class LanServer {
    interface Handler {
        Answer answer(Request request) throws Exception;
    }

    static final class Request {
        String method;
        String url;
        String ip;
        String authorization = "";
        String body = "";
    }

    static final class Answer {
        final int status;
        final Map<String, String> headers;
        final byte[] body;

        Answer(int status, Map<String, String> headers, byte[] body) {
            this.status = status;
            this.headers = headers;
            this.body = body;
        }

        static Answer message(int status, String text) {
            Map<String, String> headers = new LinkedHashMap<>();
            headers.put("content-type", "application/json; charset=utf-8");
            return new Answer(status, headers, ("{\"message\":\"" + text + "\"}").getBytes(StandardCharsets.UTF_8));
        }
    }

    /** The most the hub ever takes: another till's whole set of tickets. */
    private static final int MAX_BODY = 1024 * 1024;
    private static final int MAX_HEAD = 16 * 1024;
    private static final int MAX_AT_ONCE = 32;
    private static final int READ_TIMEOUT_MS = 10_000;

    private final Handler handler;
    private final ServerSocket server = new ServerSocket();
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(0, MAX_AT_ONCE, 30, TimeUnit.SECONDS, new SynchronousQueue<>());

    LanServer(int port, Handler handler) throws IOException {
        this.handler = handler;
        try {
            server.setReuseAddress(true);
            server.bind(new InetSocketAddress(port));
        } catch (IOException e) {
            server.close();
            throw e;
        }
        Thread accept = new Thread(this::accept, "dineflow-hub");
        accept.setDaemon(true);
        accept.start();
    }

    int port() {
        return server.getLocalPort();
    }

    void stop() {
        close(server);
        workers.shutdownNow();
    }

    private void accept() {
        while (!server.isClosed()) {
            Socket socket;
            try {
                socket = server.accept();
            } catch (IOException e) {
                if (server.isClosed()) return;
                continue;
            }
            try {
                workers.execute(() -> serve(socket));
            } catch (RejectedExecutionException tooBusy) {
                close(socket);
            }
        }
    }

    private void serve(Socket socket) {
        try (socket) {
            socket.setSoTimeout(READ_TIMEOUT_MS);
            Answer answer;
            try {
                Request request = read(new BufferedInputStream(socket.getInputStream()));
                request.ip = socket.getInetAddress().getHostAddress();
                answer = handler.answer(request);
            } catch (BadRequest e) {
                answer = Answer.message(e.status, e.getMessage());
            } catch (IOException e) {
                return; // The other side went away.
            } catch (Exception e) {
                answer = Answer.message(503, "The till is busy. Try again.");
            }
            write(socket.getOutputStream(), answer);
            // Closing with unread data would throw the answer away on its way out.
            socket.shutdownOutput();
        } catch (IOException ignored) {
            // The other side went away.
        }
    }

    private static final class BadRequest extends Exception {
        final int status;

        BadRequest(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    private static Request read(InputStream in) throws IOException, BadRequest {
        int[] left = {MAX_HEAD};
        String[] first = line(in, left).split(" ");
        if (first.length != 3 || !first[1].startsWith("/")) throw new BadRequest(400, "Not a web request");
        Request request = new Request();
        request.method = first[0];
        request.url = first[1];
        Map<String, String> headers = new HashMap<>();
        for (String line = line(in, left); !line.isEmpty(); line = line(in, left)) {
            int colon = line.indexOf(':');
            if (colon > 0) headers.put(line.substring(0, colon).trim().toLowerCase(Locale.ROOT), line.substring(colon + 1).trim());
        }
        request.authorization = headers.getOrDefault("authorization", "");
        if (headers.containsKey("transfer-encoding")) throw new BadRequest(411, "Send the length");
        String length = headers.getOrDefault("content-length", "0");
        if (!length.matches("\\d{1,9}")) throw new BadRequest(400, "Not a web request");
        int size = Integer.parseInt(length);
        if (size > MAX_BODY) throw new BadRequest(413, "Too much data");
        byte[] body = new byte[size];
        for (int at = 0; at < size; ) {
            int n = in.read(body, at, size - at);
            if (n < 0) throw new IOException("Cut off");
            at += n;
        }
        request.body = new String(body, StandardCharsets.UTF_8);
        return request;
    }

    private static String line(InputStream in, int[] left) throws IOException, BadRequest {
        StringBuilder line = new StringBuilder();
        for (int c = in.read(); c != '\n'; c = in.read()) {
            if (c < 0) throw new IOException("Cut off");
            if (--left[0] < 0) throw new BadRequest(431, "Too much data");
            if (c != '\r') line.append((char) c);
        }
        return line.toString();
    }

    private static void write(OutputStream out, Answer answer) throws IOException {
        StringBuilder head = new StringBuilder("HTTP/1.1 ").append(answer.status).append(" -\r\n");
        for (Map.Entry<String, String> h : answer.headers.entrySet()) head.append(h.getKey()).append(": ").append(h.getValue().replaceAll("[\\r\\n]", " ")).append("\r\n");
        head.append("content-length: ").append(answer.body.length).append("\r\nconnection: close\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
        out.write(answer.body);
        out.flush();
    }

    private static void close(AutoCloseable c) {
        try {
            c.close();
        } catch (Exception ignored) {
            // Already closed.
        }
    }
}
