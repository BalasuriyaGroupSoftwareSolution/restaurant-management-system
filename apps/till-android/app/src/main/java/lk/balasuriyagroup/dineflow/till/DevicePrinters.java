package lk.balasuriyagroup.dineflow.till;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PendingIntent;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** ESC/POS printers paired by Bluetooth or plugged in by USB. Ids: bt:AA:BB:CC:DD:EE:FF and usb:vendor:product:n. */
final class DevicePrinters {
    private static final UUID SERIAL_PORT = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final String USB_ANSWER = "lk.balasuriyagroup.dineflow.till.USB";
    private static final int ASK_BLUETOOTH = 1;

    private final Activity activity;
    private final UsbManager usb;
    private final BluetoothAdapter bluetooth;
    private CompletableFuture<Void> bluetoothAnswer;

    DevicePrinters(Activity activity) {
        this.activity = activity;
        usb = (UsbManager) activity.getSystemService(Context.USB_SERVICE);
        BluetoothManager manager = (BluetoothManager) activity.getSystemService(Context.BLUETOOTH_SERVICE);
        bluetooth = manager == null ? null : manager.getAdapter();
    }

    JSONArray list(boolean ask) throws Exception {
        if (ask) askForBluetooth();
        JSONArray out = new JSONArray();
        for (Map.Entry<String, UsbDevice> e : usbPrinters().entrySet()) {
            String name = e.getValue().getProductName();
            out.put(entry(e.getKey(), name == null || name.isEmpty() ? "USB printer" : name.trim()));
        }
        for (BluetoothDevice d : bluetoothPrinters()) out.put(entry("bt:" + d.getAddress(), nameOf(d)));
        return out;
    }

    private static JSONObject entry(String id, String name) throws JSONException {
        return new JSONObject().put("id", id).put("name", name);
    }

    void print(String id, byte[] data) throws Exception {
        if (id.startsWith("bt:")) printBluetooth(id.substring(3), data);
        else printUsb(id, data);
    }

    // ---------- Bluetooth ----------

    private boolean mayUseBluetooth() {
        return Build.VERSION.SDK_INT < 31 || activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
    }

    private void askForBluetooth() throws Exception {
        if (bluetooth == null || mayUseBluetooth()) return;
        CompletableFuture<Void> answer = new CompletableFuture<>();
        activity.runOnUiThread(() -> {
            bluetoothAnswer = answer;
            activity.requestPermissions(new String[] {Manifest.permission.BLUETOOTH_CONNECT}, ASK_BLUETOOTH);
        });
        answer.get(50, TimeUnit.SECONDS);
    }

    /** From the activity, whatever the person chose. */
    void permissionAnswered(int request) {
        if (request == ASK_BLUETOOTH && bluetoothAnswer != null) bluetoothAnswer.complete(null);
    }

    @SuppressLint("MissingPermission") // Checked by mayUseBluetooth.
    private List<BluetoothDevice> bluetoothPrinters() {
        List<BluetoothDevice> out = new ArrayList<>();
        if (bluetooth == null || !mayUseBluetooth() || !bluetooth.isEnabled()) return out;
        for (BluetoothDevice d : bluetooth.getBondedDevices()) {
            BluetoothClass c = d.getBluetoothClass();
            int kind = c == null ? BluetoothClass.Device.Major.UNCATEGORIZED : c.getMajorDeviceClass();
            // Cheap printers do not always say that they are printers, so only what is surely something else is left out.
            if (kind == BluetoothClass.Device.Major.PHONE || kind == BluetoothClass.Device.Major.COMPUTER || kind == BluetoothClass.Device.Major.AUDIO_VIDEO || kind == BluetoothClass.Device.Major.WEARABLE) continue;
            out.add(d);
        }
        return out;
    }

    @SuppressLint("MissingPermission")
    private static String nameOf(BluetoothDevice d) {
        String name = d.getName();
        return name == null || name.isEmpty() ? "Bluetooth printer" : name;
    }

    @SuppressLint("MissingPermission")
    private void printBluetooth(String address, byte[] data) throws Exception {
        if (bluetooth == null) throw new IOException("This tablet has no Bluetooth");
        if (!mayUseBluetooth()) throw new IOException("Bluetooth is not allowed. Press Find printers in Till settings");
        if (!bluetooth.isEnabled()) throw new IOException("Bluetooth is switched off on this tablet");
        BluetoothDevice device = bluetooth.getRemoteDevice(address);
        try (BluetoothSocket socket = connect(device)) {
            socket.getOutputStream().write(data);
            socket.getOutputStream().flush();
            // Closing at once throws away what is still on its way; a slow printer takes about 10 KB a second.
            Thread.sleep(500 + Math.min(10_000, data.length / 10));
        }
    }

    @SuppressLint("MissingPermission")
    private static BluetoothSocket connect(BluetoothDevice device) throws IOException {
        IOException problem = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            // The second try is for printers that refuse the encrypted kind.
            BluetoothSocket socket = attempt == 0 ? device.createRfcommSocketToServiceRecord(SERIAL_PORT) : device.createInsecureRfcommSocketToServiceRecord(SERIAL_PORT);
            try {
                socket.connect();
                return socket;
            } catch (IOException e) {
                problem = e;
                socket.close();
            }
        }
        throw new IOException("The printer " + nameOf(device) + " did not answer. Is it switched on and near?", problem);
    }

    // ---------- USB ----------

    private Map<String, UsbDevice> usbPrinters() {
        Map<String, UsbDevice> out = new LinkedHashMap<>();
        if (usb == null) return out;
        Map<String, Integer> same = new TreeMap<>();
        for (UsbDevice d : new TreeMap<>(usb.getDeviceList()).values()) {
            if (printerPart(d) == null) continue;
            String model = String.format(Locale.ROOT, "usb:%04x:%04x", d.getVendorId(), d.getProductId());
            int n = same.merge(model, 1, Integer::sum);
            out.put(model + ":" + n, d);
        }
        return out;
    }

    private static UsbInterface printerPart(UsbDevice d) {
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            UsbInterface part = d.getInterface(i);
            if (part.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER && output(part) != null) return part;
        }
        return null;
    }

    private static UsbEndpoint output(UsbInterface part) {
        for (int i = 0; i < part.getEndpointCount(); i++) {
            UsbEndpoint e = part.getEndpoint(i);
            if (e.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK && e.getDirection() == UsbConstants.USB_DIR_OUT) return e;
        }
        return null;
    }

    private void printUsb(String id, byte[] data) throws Exception {
        UsbDevice device = usbPrinters().get(id);
        if (device == null) throw new IOException("The USB printer is not plugged in");
        if (!usb.hasPermission(device) && !askForUsb(device)) throw new IOException("This tablet did not allow the USB printer");
        UsbInterface part = printerPart(device);
        UsbDeviceConnection line = usb.openDevice(device);
        if (line == null) throw new IOException("The USB printer could not be opened");
        try {
            if (!line.claimInterface(part, true)) throw new IOException("Another app is using the USB printer");
            UsbEndpoint out = output(part);
            for (int at = 0; at < data.length; ) {
                int sent = line.bulkTransfer(out, data, at, Math.min(4096, data.length - at), 5_000);
                if (sent <= 0) throw new IOException("The USB printer stopped. Check its paper and cover");
                at += sent;
            }
        } finally {
            line.releaseInterface(part);
            line.close();
        }
    }

    @SuppressLint("UnspecifiedRegisterReceiverFlag") // Older Android has no such flag.
    private boolean askForUsb(UsbDevice device) throws Exception {
        CompletableFuture<Boolean> answer = new CompletableFuture<>();
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                answer.complete(usb.hasPermission(device));
            }
        };
        IntentFilter filter = new IntentFilter(USB_ANSWER);
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        else activity.registerReceiver(receiver, filter);
        try {
            // The system fills in the answer, so this one must be changeable; it names this app only.
            int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
            usb.requestPermission(device, PendingIntent.getBroadcast(activity, 0, new Intent(USB_ANSWER).setPackage(activity.getPackageName()), flags));
            return answer.get(40, TimeUnit.SECONDS);
        } finally {
            activity.unregisterReceiver(receiver);
        }
    }
}
