package lk.balasuriyagroup.dineflow.till;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.Test;

public class LanTest {
    private final Lan lan = new Lan(new Lan.Route() {
        @Override
        public Socket socket() {
            return new Socket();
        }

        @Override
        public URLConnection open(URL url) throws IOException {
            return url.openConnection(java.net.Proxy.NO_PROXY);
        }
    });

    private static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[4096];
        for (int n = in.read(b); n >= 0; n = in.read(b)) out.write(b, 0, n);
        return out.toByteArray();
    }

    @Test
    public void aPrinterGetsEveryByteEvenWhenItKeepsTheLineOpen() throws Exception {
        try (ServerSocket printer = new ServerSocket(0)) {
            CompletableFuture<byte[]> got = new CompletableFuture<>();
            new Thread(() -> {
                try {
                    Socket s = printer.accept(); // never closed by the printer
                    got.complete(all(s.getInputStream()));
                } catch (IOException e) {
                    got.completeExceptionally(e);
                }
            }).start();
            byte[] receipt = new byte[300_000];
            new Random(1).nextBytes(receipt);
            lan.print("127.0.0.1", printer.getLocalPort(), receipt);
            assertArrayEquals(receipt, got.get(5, TimeUnit.SECONDS));
            assertEquals(List.of("127.0.0.1"), lan.findPrinters(List.of("127.0.0.9"), printer.getLocalPort()).subList(0, 1));
        }
    }

    @Test
    public void onlyReachesTheShopNetwork() {
        assertThrows(IOException.class, () -> lan.print("8.8.8.8", 9100, new byte[1]));
        assertThrows(IOException.class, () -> lan.fetch("http://8.8.8.8/", "GET", Collections.emptyMap(), null));
        assertThrows(IOException.class, () -> lan.fetch("file:///etc/hosts", "GET", Collections.emptyMap(), null));
    }

    @Test
    public void carriesRequestsToTheTillAndItsAnswersBack() throws Exception {
        LanServer server = new LanServer(0, (r) -> new LanServer.Answer(r.url.startsWith("/hub") ? 201 : 404, Map.of("content-type", "text/plain; charset=utf-8", "x-frame-options", "DENY"),
                (r.method + " " + r.url + " " + r.authorization + " " + r.body + " " + r.ip).getBytes(StandardCharsets.UTF_8)));
        String base = "http://127.0.0.1:" + server.port();
        Lan.Fetched ok = lan.fetch(base + "/hub/pair?x=1", "POST", Map.of("authorization", "Bearer abc", "content-type", "application/json"), "{\"n\":\"බත්\"}".getBytes(StandardCharsets.UTF_8));
        assertEquals(201, ok.status);
        assertEquals("POST /hub/pair?x=1 Bearer abc {\"n\":\"බත්\"} 127.0.0.1", ok.body);
        assertEquals(404, lan.fetch(base + "/nothing", "GET", Collections.emptyMap(), null).status);
        server.stop();
        assertThrows(IOException.class, () -> lan.fetch(base + "/hub", "GET", Collections.emptyMap(), null));
    }

    @Test
    public void refusesWhatIsNotAProperRequest() throws Exception {
        LanServer server = new LanServer(0, (r) -> {
            throw new IllegalStateException("the till did not answer");
        });
        assertTrue(raw(server, "hello\r\n\r\n").startsWith("HTTP/1.1 400"));
        assertTrue(raw(server, "PUT / HTTP/1.1\r\nContent-Length: 99999999\r\n\r\n").startsWith("HTTP/1.1 413"));
        assertTrue(raw(server, "GET / HTTP/1.1\r\nX: " + "y".repeat(20_000) + "\r\n\r\n").startsWith("HTTP/1.1 431"));
        assertTrue(raw(server, "GET / HTTP/1.1\r\n\r\n").startsWith("HTTP/1.1 503"));
        server.stop();
    }

    private static String raw(LanServer server, String request) throws IOException {
        try (Socket s = new Socket("127.0.0.1", server.port())) {
            s.setSoTimeout(5_000);
            s.getOutputStream().write(request.getBytes(StandardCharsets.UTF_8));
            byte[] head = new byte[12];
            for (int at = 0; at < head.length; ) at += s.getInputStream().read(head, at, head.length - at);
            return new String(head, StandardCharsets.UTF_8);
        }
    }

    @Test
    public void turnsWhatPeopleTypeIntoAnAddress() {
        assertEquals("https://app.example.lk/till/", Setup.page(Setup.Use.TILL, " app.example.lk ", false));
        assertEquals("https://app.example.lk/till/", Setup.page(Setup.Use.TILL, "https://app.example.lk/till/#x", false));
        assertThrows(IllegalArgumentException.class, () -> Setup.page(Setup.Use.TILL, "http://app.example.lk", false));
        assertEquals("http://10.0.2.2:4000/till/", Setup.page(Setup.Use.TILL, "http://10.0.2.2:4000", true));
        assertEquals("http://192.168.1.20:7420/kds", Setup.page(Setup.Use.KITCHEN, "192.168.1.20", false));
        assertEquals("http://192.168.1.20:8000/customer", Setup.page(Setup.Use.CUSTOMER, "http://192.168.1.20:8000/kds", false));
        assertThrows(IllegalArgumentException.class, () -> Setup.page(Setup.Use.KITCHEN, "", false));
        assertThrows(IllegalArgumentException.class, () -> Setup.page(Setup.Use.TILL, "not an address", false));
        assertEquals("https://app.example.lk:8443", Setup.originOf("https://app.example.lk:8443/till/"));
    }
}
