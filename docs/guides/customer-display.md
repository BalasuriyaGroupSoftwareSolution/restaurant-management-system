# Customer display (Windows POS)

A second monitor on the till that faces the customer. It needs no internet and no extra software.

| Moment | What the customer sees |
| --- | --- |
| No order on the till | Welcome, the restaurant and branch name |
| Items being added | Each item with its price, discount, service charge and the total |
| Cashier presses **Pay** | "To pay" and the amount still due |
| Paid | "Thank you", the cash received and the change, until the cashier presses **Next order** |

## Set it up (manager, once per till)

1. Connect the second monitor to the PC (HDMI, DisplayPort or USB-C).
2. Press **Windows key + P** and choose **Extend**.
3. In DineFlow POS sign in as a manager and open **Till settings > Customer display**.
4. Tick **Use a customer display**. It opens on the other monitor by itself, now and at every start.
5. With three or more monitors (for example one for the kitchen), choose the right one under **Monitor**.

With one monitor, **Preview in a window** shows the same screen in an ordinary window.

## Good to know

- It never covers the monitor the till is on, and never takes the keyboard or barcode scanner from the till.
- Unplugged, it closes; plugged in again, it comes back. Closing the till closes it too.
- The customer's name, phone, address, staff notes and voided items are never sent to it, and an old
  sale opened for a reprint or refund is not shown.
- Gift voucher sales (Shift screen) are not shown on it.

## For developers

- `src/main/pos/customer-view.ts` decides what the customer may see and which monitor to use (tested, no Electron).
- `src/main/customer-display.ts` is the window. Its own preload (`customer-preload.ts`) can only read the view.
- `CustomerDisplay` in `src/renderer/screens/CustomerScreen.tsx` only draws a `CustomerView`, so other apps can reuse it.
- `OrderScreen` tells the main process which order is on screen through `customerDisplay.show(orderId, stage)`.
