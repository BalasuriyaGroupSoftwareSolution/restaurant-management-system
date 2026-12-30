/**
 * Staff can sign in with no internet only if the tablet can check a PIN by
 * itself, so it needs the PIN hashes. A short PIN is quick to guess from its
 * hash, so the hashes are sealed with a key this browser will use but never
 * hand out: a copy of the database or a backup is no use without the tablet.
 */
const PREFIX = 'sealed:';
const DB = 'dineflow-till-key';
let key: Promise<CryptoKey> | null = null;

function loadKey(): Promise<CryptoKey> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error ?? new Error('Could not open the tablet key'));
    open.onsuccess = () => {
      const db = open.result;
      void (async () => {
        const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        const tx = db.transaction('keys', 'readwrite');
        const keys = tx.objectStore('keys');
        const found = keys.get('pins');
        let use = fresh;
        found.onsuccess = () => {
          if (found.result) use = found.result as CryptoKey;
          else keys.put(fresh, 'pins');
        };
        tx.oncomplete = () => {
          db.close();
          resolve(use);
        };
        tx.onerror = () => reject(tx.error ?? new Error('Could not save the tablet key'));
      })().catch(reject);
    };
  });
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function sealPin(hash: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await (key ??= loadKey()), new TextEncoder().encode(hash));
  return `${PREFIX}${b64(iv)}.${b64(new Uint8Array(sealed))}`;
}

export async function openPin(stored: string): Promise<string> {
  if (!stored.startsWith(PREFIX)) return stored;
  const [iv, sealed] = stored.slice(PREFIX.length).split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv!) }, await (key ??= loadKey()), unb64(sealed!));
  return new TextDecoder().decode(plain);
}
