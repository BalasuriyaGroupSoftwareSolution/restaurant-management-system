# DineFlow till app for Android

The till for a restaurant with no Windows computer. It is the [website till](website-till.md) in an app, and adds what a browser cannot do:

| | In the app |
| --- | --- |
| Receipts | Print straight away, no print window |
| Cash drawer | Opens when cash is taken (plug it into the receipt printer) |
| Kitchen tickets | Print by themselves, each station (kitchen, bar) on its own printer. A ticket prints again by itself for 30 minutes if the printer was off |
| Sinhala and Tamil | Print properly, as a picture |
| Kitchen screens, customer display | Over the shop Wi-Fi, also with no internet |
| Second screen of the tablet | Shows the customer display |

Selling, screens and reports are the same as on the website till, and the till inside the app updates with the website.

## What to buy

- An Android tablet, Android 8 or later, 10 inches or more, with the Play Store (it keeps Android System WebView up to date).
- Thermal printers that understand **ESC/POS**: 80 mm for receipts, one for each kitchen station that wants paper. Network (LAN) printers are the
  safest choice. Bluetooth and USB printers work for one near the tablet.
- A cash drawer with an RJ11/RJ12 plug, connected to the receipt printer.
- A Wi-Fi router. Give each network printer a fixed address in the router, or it can change after a power cut.

## Set up a tablet

1. Copy `dineflow-till.apk` to the tablet and open it. Android asks to allow installing from this source.
2. Choose **Till** and type the address of your DineFlow website, for example `app.example.lk`.
3. In the dashboard open **Tills**, press **Add till**, and type the pairing code on the tablet.
4. Sign in as a manager and open **Till settings**.
5. **Printers**: press **Find printers**, choose one for receipts and one for each station, then **Print test**.
   Pair a Bluetooth printer in the tablet's own Bluetooth settings first. For a USB printer, tick "always" when Android asks.
6. **This tablet**: tick **Keep this tablet on the till** if staff should not open other apps.

Turn off battery saving for DineFlow Till. The app keeps the screen on; keep the tablet on its charger.

## Kitchen screen or customer display on another tablet

1. On the till: **Till settings > Screens on Wi-Fi**, turn it on, press **Show code**.
2. On the other tablet install the same app, choose **Kitchen screen** or **Customer display**, and type the till's address (shown there, for example `192.168.1.20`).
3. Type the code. Each code works once, for ten minutes.

Any tablet, phone or TV with a browser works too: open `http://<till address>:7420/kds` or `/customer`.
All must be on the same Wi-Fi. Guests must not use this Wi-Fi: give them a guest network. The till must be open and on.
This also works when the main till is a Windows till.

## Sold out

**Sold out**, beside the new orders, takes an item off every till, waiter phone, kiosk and the online shop of the branch at once, and puts it back the same way.
It needs the internet. The item's own price in the branch does not change.

## Waiters' orders

In the list of new orders a manager can tick **Send waiters' orders to the kitchen by themselves**. Then they print without anyone touching the till,
as long as someone is signed in on it. A waiter's next order for a table goes on that table's open bill.

## If something is wrong

- **Change the address or the use of a tablet:** press Back five times quickly. For a till, first close the shift and wait until nothing is waiting to upload.
- **Never remove the app or clear its data** while changes are waiting to upload. Those sales exist only on that tablet.
- **Printer does not answer:** same Wi-Fi? paper in? address changed? Press **Find printers** again.

## For developers

- `apps/till-android`: plain Java, one activity. `Bridge.java` is all the website may ask for; only the till's own address can reach it.
  `LanServer.java` carries requests from the shop Wi-Fi to the till, which answers with the same code as Windows (`apps/pos/src/main/hub/hub-desk.ts`).
- The website's side is `apps/web/till/src/device.ts` and `device-worker.ts`.
- Tests: `./gradlew testDebugUnitTest lintDebug` in `apps/till-android`, and `pnpm --filter @dineflow/web test:till:app` (the till with a stand-in for the app, real network printers and screens).
- A debug build also opens `http://` addresses, for a till on your own computer.

### Make a release

The APK must always be signed with the **same key**. With another key, Android refuses the update, and removing the app loses sales that are not uploaded.
Keep the key file and password in two safe places, never in git.

```sh
keytool -genkeypair -keystore dineflow-release.keystore -alias dineflow -keyalg RSA -keysize 4096 -validity 10000   # once
export DINEFLOW_KEYSTORE=/path/dineflow-release.keystore DINEFLOW_KEYSTORE_PASSWORD=...
cd apps/till-android && ./gradlew assembleRelease -PtillAddress=app.example.lk   # address is optional
```

Raise `appVersionCode` and `appVersionName` in `app/build.gradle` first. The GitHub workflow **Release Android till app** does the same with the
secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`.
