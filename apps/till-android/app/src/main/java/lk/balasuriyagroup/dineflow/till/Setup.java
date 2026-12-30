package lk.balasuriyagroup.dineflow.till;

import java.net.URI;
import java.net.URISyntaxException;

/** What this tablet is used for, and the address it opens. */
final class Setup {
    enum Use {
        TILL,
        KITCHEN,
        CUSTOMER
    }

    static final int HUB_PORT = 7420;

    private Setup() {}

    /** Turns what a person types into the page to open; throws with a message they can read. */
    static String page(Use use, String typed, boolean allowHttp) {
        String text = typed.trim();
        if (text.isEmpty()) throw new IllegalArgumentException("Type the address");
        boolean till = use == Use.TILL;
        if (!text.contains("://")) text = (till ? "https://" : "http://") + text;
        URI uri;
        try {
            uri = new URI(text);
        } catch (URISyntaxException e) {
            throw new IllegalArgumentException("That is not an address");
        }
        String host = uri.getHost();
        if (host == null || uri.getUserInfo() != null) throw new IllegalArgumentException("That is not an address");
        boolean https = "https".equals(uri.getScheme());
        if (!https && !"http".equals(uri.getScheme())) throw new IllegalArgumentException("That is not an address");
        if (till) {
            if (!https && !allowHttp) throw new IllegalArgumentException("The address must start with https://");
            return uri.getScheme() + "://" + host + (uri.getPort() < 0 ? "" : ":" + uri.getPort()) + "/till/";
        }
        if (https) throw new IllegalArgumentException("Type the address the till shows under Screens on Wi-Fi, for example 192.168.1.20");
        return "http://" + host + ":" + (uri.getPort() < 0 ? HUB_PORT : uri.getPort()) + (use == Use.KITCHEN ? "/kds" : "/customer");
    }

    static String originOf(String page) {
        return page.substring(0, page.indexOf('/', page.indexOf("://") + 3));
    }
}
