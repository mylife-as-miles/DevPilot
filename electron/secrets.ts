import { app, safeStorage } from 'electron';
import type { SecretHost } from '../server/services/gateway/secrets';

/**
 * The system's own secure store for gateway keys (`server/services/gateway/secrets.ts`): Electron's
 * `safeStorage`, which is DPAPI on Windows, the Keychain on macOS and the Secret Service (libsecret) on
 * Linux. On Linux its plain-text fallback (`basic_text`, chosen when no keyring answers) is no secure
 * store, so it counts as none and keys stay in memory for the run, as in a bridge without the shell.
 * The same rule as the saved sign-ins' (`sign-in.ts`).
 */
export const secureStore: SecretHost = {
  available: () => app.isReady() && safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  encrypt: plain => safeStorage.encryptString(plain).toString('base64'),
  decrypt: cipher => safeStorage.decryptString(Buffer.from(cipher, 'base64')),
};
