/**
 * Where receipts go. Set per till by a manager.
 * - NETWORK: an ESC/POS thermal printer on the network (raw TCP, usually port 9100).
 * - SYSTEM: any printer installed in Windows, printed as a page. Use this for
 *   USB printers.
 * - DEVICE: an ESC/POS printer plugged into or paired with this till itself
 *   (USB or Bluetooth). Only the Android till app has these.
 * - NONE: no printer; receipts can be reprinted later.
 */
export type PrinterConfig =
  | { type: 'NONE' }
  | { type: 'NETWORK'; host: string; port: number; columns: 32 | 48 }
  | { type: 'DEVICE'; id: string; name: string; columns: 32 | 48 }
  | { type: 'SYSTEM'; deviceName: string; widthMm: 58 | 80 };
