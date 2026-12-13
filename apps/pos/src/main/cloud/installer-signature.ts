import { execFile } from 'node:child_process';

/**
 * Checks the Windows code signature (Authenticode) of a downloaded installer
 * before a till runs it.
 *
 * The SHA-512 checksum proves the file is the one DineFlow Cloud announced. The
 * signature also proves Balasuriya Group built it, so even someone who took over
 * the cloud could not push their own program to every till.
 *
 * Rule: if the running POS is signed, the update must be validly signed by the
 * same publisher. An unsigned POS (development builds, or before the code-signing
 * certificate is bought) accepts unsigned updates, and says so in the log.
 */

export interface SignatureInfo {
  /** Authenticode status, e.g. Valid, NotSigned, HashMismatch, UnknownError. */
  status: string;
  /** Certificate subject, e.g. "CN=Balasuriya Group Software Solutions, O=..., C=LK". */
  subject: string | null;
}

export type ReadSignature = (filePath: string) => Promise<SignatureInfo>;

/** Reads a file's signature with PowerShell's Get-AuthenticodeSignature (Windows only). */
export const readAuthenticode: ReadSignature = (filePath) =>
  new Promise((resolve, reject) => {
    // The path goes in an environment variable, never into the command text.
    const script =
      "$s = Get-AuthenticodeSignature -LiteralPath $env:DF_SIGNED_FILE; " +
      "@{ status = [string]$s.Status; subject = if ($s.SignerCertificate) { $s.SignerCertificate.Subject } else { $null } } | ConvertTo-Json -Compress";
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { env: { ...process.env, DF_SIGNED_FILE: filePath }, timeout: 60_000, windowsHide: true },
      (error, stdout) => {
        if (error) return reject(error);
        try {
          const parsed = JSON.parse(stdout.trim()) as { status?: string; subject?: string | null };
          resolve({ status: parsed.status ?? 'UnknownError', subject: parsed.subject ?? null });
        } catch {
          reject(new Error('Could not read the installer signature'));
        }
      },
    );
  });

/** The organisation part (O=...) or common name (CN=...) of a certificate subject. */
function publisherOf(subject: string | null): string | null {
  if (!subject) return null;
  const cn = /(?:^|,\s*)CN=("?)([^,"]+)\1/.exec(subject)?.[2]?.trim();
  return cn ?? subject.trim();
}

/**
 * Returns null when the installer may run, or the reason it may not.
 * `currentExe` is the running POS (process.execPath).
 */
export async function checkInstallerPublisher(
  installerPath: string,
  currentExe: string,
  read: ReadSignature = readAuthenticode,
  log: (message: string) => void = () => {},
): Promise<string | null> {
  let current: SignatureInfo;
  try {
    current = await read(currentExe);
  } catch {
    current = { status: 'UnknownError', subject: null };
  }
  if (current.status !== 'Valid') {
    log(`This POS is not signed (${current.status}); the update's signature is not checked.`);
    return null;
  }
  let update: SignatureInfo;
  try {
    update = await read(installerPath);
  } catch {
    return 'Could not check the update signature';
  }
  if (update.status !== 'Valid') return `The update is not validly signed (${update.status})`;
  if (publisherOf(update.subject) !== publisherOf(current.subject)) {
    return `The update is signed by "${publisherOf(update.subject)}", not by "${publisherOf(current.subject)}"`;
  }
  return null;
}
