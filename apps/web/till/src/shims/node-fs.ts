import { fileStore } from './sqlite';

/**
 * The few file calls the till makes, for its database and its backups.
 * Anything that is not a database (tests only) stays in memory.
 */
const memory = new Map<string, Uint8Array>();
const isDb = (path: string) => /\.db(-wal|-shm)?$/.test(path);
const abs = (path: string) => `/${path.replace(/\\/g, '/').replace(/^\/+/, '')}`;
const all = () => [...memory.keys(), ...fileStore().names()];

export function existsSync(path: string): boolean {
  // A folder exists while there is a file in it.
  return all().some((n) => n === abs(path) || n.startsWith(`${abs(path)}/`));
}
export function mkdirSync(): void {}
export function mkdtempSync(prefix: string): string {
  return `${prefix}${crypto.randomUUID().slice(0, 8)}`;
}
export function readFileSync(path: string): Buffer {
  const bytes = isDb(path) ? fileStore().read(path) : memory.get(abs(path));
  if (!bytes) throw new Error(`File not found: ${path}`);
  return Buffer.from(bytes);
}
export function writeFileSync(path: string, bytes: Uint8Array | string): void {
  // A plain array: SQLite does not take a Buffer.
  const data = new Uint8Array(typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes);
  if (isDb(path)) fileStore().write(path, data);
  else memory.set(abs(path), data);
}
export function renameSync(from: string, to: string): void {
  writeFileSync(to, readFileSync(from));
  rmSync(from);
}
export function copyFileSync(from: string, to: string): void {
  // Replace, never write into, a file that is already there.
  if (existsSync(to)) rmSync(to);
  writeFileSync(to, readFileSync(from));
}
export function rmSync(path: string, options?: { force?: boolean }): void {
  if (!existsSync(path)) {
    if (options?.force) return;
    throw new Error(`File not found: ${path}`);
  }
  if (!memory.delete(abs(path))) fileStore().remove(path);
}
export const unlinkSync = rmSync;
export function readdirSync(dir: string): string[] {
  const prefix = `${abs(dir).replace(/\/$/, '')}/`;
  return all()
    .filter((n) => n.startsWith(prefix) && !n.slice(prefix.length).includes('/'))
    .map((n) => n.slice(prefix.length));
}
export function statSync(path: string): { size: number } {
  return { size: readFileSync(path).length };
}
