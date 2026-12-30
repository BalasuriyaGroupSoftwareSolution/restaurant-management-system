import { webcrypto } from 'node:crypto';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { setFileStore, type FileStore } from '../src/shims/sqlite';

/** The browser's SQLite, with files kept in memory instead of on a tablet. */
globalThis.crypto ??= webcrypto as Crypto;
const sqlite3 = await sqlite3InitModule();
const files = new Set<string>();
const clean = (name: string) => `/${name.replace(/^\/+/, '')}`;
const { capi } = sqlite3;

const store: FileStore = {
  sqlite3,
  open: (name) => {
    files.add(clean(name));
    return new sqlite3.oo1.DB(uri(name), 'c');
  },
  names: () => {
    // VACUUM INTO makes files itself.
    return [...files];
  },
  read: (name) => {
    const db = new sqlite3.oo1.DB(uri(name), 'r');
    try {
      return capi.sqlite3_js_db_export(db);
    } finally {
      db.close();
    }
  },
  write: (name, bytes) => {
    files.add(clean(name));
    const db = new sqlite3.oo1.DB(uri(name), 'c');
    try {
      const p = sqlite3.wasm.allocFromTypedArray(bytes);
      const temp = new sqlite3.oo1.DB(':memory:');
      const rc = capi.sqlite3_deserialize(temp.pointer!, 'main', p, bytes.length, bytes.length, capi.SQLITE_DESERIALIZE_FREEONCLOSE);
      temp.checkRc(rc);
      const b = capi.sqlite3_backup_init(db.pointer!, 'main', temp.pointer!, 'main');
      capi.sqlite3_backup_step(b, -1);
      capi.sqlite3_backup_finish(b);
      temp.close();
    } finally {
      db.close();
    }
  },
  remove: (name) => {
    files.delete(clean(name));
  },
  uri: (name) => {
    files.add(clean(name));
    return uri(name);
  },
};
function uri(name: string) {
  return `/${clean(name).slice(1).replaceAll('/', '~')}`; // memory has no folders
}
setFileStore(store);
