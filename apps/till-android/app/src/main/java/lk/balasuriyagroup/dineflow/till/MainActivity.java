package lk.balasuriyagroup.dineflow.till;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.app.Presentation;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.hardware.display.DisplayManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.InputType;
import android.view.Display;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.IOException;
import java.net.Socket;
import java.net.URL;
import java.net.URLConnection;
import java.util.Collections;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/**
 * DineFlow on an Android tablet: full screen, always on, and showing one of
 * three things: the till (the website till at /till/, with this tablet's
 * printers and Wi-Fi added by Bridge), or a kitchen screen or customer
 * display that connects to a till on the shop Wi-Fi.
 */
@SuppressWarnings("deprecation") // Older full-screen calls, for tablets before Android 11.
public final class MainActivity extends Activity implements Bridge.Screen {
    private static final String USE = "use";
    private static final String PAGE = "page";
    private static final String LOCKED = "locked";
    private static final int TRY_AGAIN_MS = 5_000;
    private static final int GOLD = 0xFFC8913A;
    private static final int INK = 0xFF1C1F24;

    private SharedPreferences saved;
    private FrameLayout root;
    private WebView web;
    private Bridge bridge;
    private DevicePrinters printers;
    private Presentation secondScreen;
    private long backSince;
    private int backs;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        saved = getSharedPreferences("setup", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root = new FrameLayout(this);
        root.setBackgroundColor(INK);
        // The page stays clear of the keyboard and of a camera cut-out.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets in = insets.getInsets(WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                v.setPadding(in.left, in.top, in.right, in.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(0, 0, 0, insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(root);
        printers = new DevicePrinters(this);
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::backPressed);
        if (saved.contains(PAGE)) open();
        else showSetup();
    }

    private Setup.Use use() {
        return Setup.Use.valueOf(saved.getString(USE, Setup.Use.TILL.name()));
    }

    // ---------- the page ----------

    @SuppressLint("SetJavaScriptEnabled") // The page is DineFlow's own.
    private static WebView newWebView(Context context) {
        WebView view = new WebView(context);
        view.setBackgroundColor(INK);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // The bell for new orders.
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setTextZoom(100);
        return view;
    }

    private void open() {
        closePage();
        String page = saved.getString(PAGE, "");
        String origin = Setup.originOf(page);
        web = newWebView(this);
        web.setWebChromeClient(new WebChromeClient()); // Shows the page's own questions ("Restore this backup?").
        web.setWebViewClient(new WebViewClient() {
            private boolean failed;

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith(origin + "/")) return false;
                if (url.startsWith("https://") && request.hasGesture()) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (RuntimeException noBrowser) {
                        // Nothing to open it with, or the tablet is kept on the till.
                    }
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                failed = false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                failed = true;
                showProblem(page);
                view.postDelayed(() -> {
                    if (view == web) view.reload();
                }, TRY_AGAIN_MS);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!failed) hideProblem();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Android stopped the page to save memory. Everything is saved, so start it again.
                if (view == web) root.post(MainActivity.this::open);
                return true;
            }
        });
        if (use() == Setup.Use.TILL) {
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                web.destroy();
                web = null;
                showMessage("Update this tablet first", "Open the Play Store, update \"Android System WebView\" and \"Chrome\", then start DineFlow again.", null);
                return;
            }
            bridge = new Bridge(new Lan(new ShopWifi()), printers, this);
            Bridge b = bridge;
            WebViewCompat.addWebMessageListener(web, "dineflowDevice", Collections.singleton(origin), (view, message, source, mainFrame, reply) -> {
                if (mainFrame && message.getData() != null) b.received(message.getData(), reply);
            });
        }
        root.removeAllViews();
        root.addView(web);
        web.loadUrl(page);
        if (use() == Setup.Use.TILL && saved.getBoolean(LOCKED, false)) root.post(this::startLockTask);
    }

    private void closePage() {
        closeSecondScreen();
        if (bridge != null) bridge.close();
        bridge = null;
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        web = null;
    }

    /** Wi-Fi or cable, even while Android prefers mobile data because the Wi-Fi has no internet. */
    private final class ShopWifi implements Lan.Route {
        private Network network() {
            ConnectivityManager networks = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            for (Network n : networks.getAllNetworks()) {
                NetworkCapabilities c = networks.getNetworkCapabilities(n);
                if (c != null && !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) && (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) return n;
            }
            return null;
        }

        @Override
        public Socket socket() throws IOException {
            Network n = network();
            return n == null ? new Socket() : n.getSocketFactory().createSocket();
        }

        @Override
        public URLConnection open(URL url) throws IOException {
            Network n = network();
            return n == null ? url.openConnection() : n.openConnection(url);
        }
    }

    // ---------- second screen and staying on the till ----------

    private Display customerDisplay() {
        Display[] displays = ((DisplayManager) getSystemService(DISPLAY_SERVICE)).getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION);
        return displays.length == 0 ? null : displays[0];
    }

    @Override
    public boolean hasSecondScreen() {
        return customerDisplay() != null;
    }

    @Override
    public void showSecondScreen(boolean on, String path) throws Exception {
        if (!path.startsWith("/till/")) throw new IllegalArgumentException("Not a till page");
        onScreen(() -> {
            closeSecondScreen();
            if (!on) return null;
            Display display = customerDisplay();
            if (display == null) throw new IOException("This tablet has no second screen");
            Presentation screen = new Presentation(this, display);
            WebView view = newWebView(screen.getContext());
            view.setWebViewClient(new WebViewClient() {
                @Override
                public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                    return true; // The till's own page comes back, and opens this again.
                }
            });
            screen.setContentView(view);
            screen.setOnDismissListener((d) -> view.destroy());
            screen.show();
            view.loadUrl(Setup.originOf(saved.getString(PAGE, "")) + path);
            secondScreen = screen;
            return null;
        });
    }

    private void closeSecondScreen() {
        if (secondScreen != null) secondScreen.dismiss();
        secondScreen = null;
    }

    @Override
    public boolean locked() {
        return saved.getBoolean(LOCKED, false);
    }

    @Override
    public boolean lock(boolean on) {
        saved.edit().putBoolean(LOCKED, on).apply();
        runOnUiThread(() -> {
            boolean now = ((ActivityManager) getSystemService(ACTIVITY_SERVICE)).getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
            if (on && !now) startLockTask();
            if (!on && now) stopLockTask();
        });
        return on;
    }

    private interface Work<T> {
        T run() throws Exception;
    }

    private <T> void onScreen(Work<T> work) throws Exception {
        CompletableFuture<T> done = new CompletableFuture<>();
        runOnUiThread(() -> {
            try {
                done.complete(work.run());
            } catch (Exception e) {
                done.completeExceptionally(e);
            }
        });
        try {
            done.get(10, TimeUnit.SECONDS);
        } catch (java.util.concurrent.ExecutionException e) {
            throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
        }
    }

    // ---------- the app's own few screens ----------

    private View problem;

    private void showProblem(String page) {
        if (problem != null) return;
        problem = message("Cannot open DineFlow", "Trying again by itself. Check the Wi-Fi.\n\n" + page, this::showSetup);
        root.addView(problem);
    }

    private void hideProblem() {
        if (problem != null) root.removeView(problem);
        problem = null;
    }

    private void showMessage(String title, String text, Runnable change) {
        root.removeAllViews();
        problem = null;
        root.addView(message(title, text, change));
    }

    private View message(String title, String text, Runnable change) {
        LinearLayout box = box();
        box.addView(text(title, 26, true));
        box.addView(text(text, 17, false));
        if (change != null) box.addView(button("Change the address", change));
        return centred(box);
    }

    private void showSetup() {
        closePage();
        root.removeAllViews();
        problem = null;
        LinearLayout box = box();
        box.addView(text("What is this tablet for?", 26, true));
        RadioGroup uses = new RadioGroup(this);
        String[] names = {"Till", "Kitchen screen", "Customer display"};
        for (Setup.Use u : Setup.Use.values()) {
            RadioButton b = new RadioButton(this);
            b.setId(View.generateViewId());
            b.setText(names[u.ordinal()]);
            b.setTextSize(20);
            b.setTextColor(INK);
            b.setPadding(dp(8), dp(10), dp(8), dp(10));
            uses.addView(b);
        }
        box.addView(uses);
        TextView hint = text("", 15, false);
        EditText address = new EditText(this);
        address.setTextSize(20);
        address.setSingleLine();
        address.setTextColor(INK);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        TextView error = text("", 15, false);
        error.setTextColor(0xFFB91C1C);
        Setup.Use before = use();
        String page = saved.getString(PAGE, null);
        uses.setOnCheckedChangeListener((g, id) -> {
            Setup.Use u = Setup.Use.values()[g.indexOfChild(g.findViewById(id))];
            hint.setText(u == Setup.Use.TILL ? "Address of your DineFlow website" : "Address of the till on the shop Wi-Fi. The till shows it under Till settings, Screens on Wi-Fi.");
            address.setHint(u == Setup.Use.TILL ? "app.example.lk" : "192.168.1.20");
            address.setText(page != null && u == before ? Setup.originOf(page) : u == Setup.Use.TILL ? BuildConfig.TILL_ADDRESS : "");
        });
        uses.check(uses.getChildAt(before.ordinal()).getId());
        box.addView(hint);
        box.addView(address);
        box.addView(error);
        box.addView(button("Start", () -> {
            Setup.Use u = Setup.Use.values()[uses.indexOfChild(uses.findViewById(uses.getCheckedRadioButtonId()))];
            try {
                String to = Setup.page(u, address.getText().toString(), BuildConfig.DEBUG);
                saved.edit().putString(USE, u.name()).putString(PAGE, to).apply();
                open();
                goFullScreen();
            } catch (IllegalArgumentException e) {
                error.setText(e.getMessage());
            }
        }));
        root.addView(centred(box));
    }

    private LinearLayout box() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.WHITE);
        box.setPadding(dp(32), dp(28), dp(32), dp(28));
        return box;
    }

    private View centred(LinearLayout box) {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(INK);
        scroll.setFillViewport(true);
        FrameLayout middle = new FrameLayout(this);
        middle.setPadding(dp(16), dp(16), dp(16), dp(16));
        int width = Math.min(dp(520), getResources().getDisplayMetrics().widthPixels - dp(32));
        middle.addView(box, new FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        scroll.addView(middle);
        return scroll;
    }

    private TextView text(String s, int size, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(INK);
        t.setPadding(0, dp(6), 0, dp(6));
        if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD);
        return t;
    }

    private Button button(String label, Runnable action) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(20);
        b.setTextColor(INK);
        b.setBackgroundColor(GOLD);
        LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(60));
        size.topMargin = dp(16);
        b.setLayoutParams(size);
        b.setOnClickListener((v) -> action.run());
        return b;
    }

    private int dp(int n) {
        return Math.round(n * getResources().getDisplayMetrics().density);
    }

    // ---------- the window ----------

    private void goFullScreen() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            bars.hide(WindowInsets.Type.systemBars());
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) goFullScreen();
    }

    /** Back does nothing on a till. Five quick presses open the address, for whoever sets the tablet up. */
    @Override
    @SuppressLint("GestureBackNavigation") // Only before Android 13; see onCreate for later ones.
    public void onBackPressed() {
        backPressed();
    }

    private void backPressed() {
        long now = SystemClock.elapsedRealtime();
        backs = now - backSince < 3_000 ? backs + 1 : 1;
        if (backs == 1) backSince = now;
        if (backs < 5 || !saved.contains(PAGE)) return;
        backs = 0;
        new AlertDialog.Builder(this)
                .setTitle("Change what this tablet does?")
                .setMessage(use() == Setup.Use.TILL ? "First close the shift and wait until every sale is uploaded. A till keeps its sales under its own address." : "You can choose another till, or use this tablet for something else.")
                .setPositiveButton("Change", (d, w) -> showSetup())
                .setNegativeButton("Go back", null)
                .show();
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        printers.permissionAnswered(request);
    }

    @Override
    protected void onDestroy() {
        closePage();
        super.onDestroy();
    }
}
