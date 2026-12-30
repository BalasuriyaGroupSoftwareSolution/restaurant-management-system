import { Buffer } from 'buffer';

// The till's code expects Node's Buffer to be there. Must be imported first.
globalThis.Buffer ??= Buffer as unknown as typeof globalThis.Buffer;
