import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeDurableSync } from '../../util/durable';

/**
 * The system's own secure store, as the desktop shell offers it (Electron's `safeStorage`: DPAPI on
 * Windows, the Keychain on macOS, the Secret Service on Linux; never its plain-text fallback). The bridge
 * only ever holds ciphertext on disk; `available` is asked at every use, since the shell's store opens
 * only once Electron is ready.
 */
export interface SecretHost {
  available(): boolean;
  /** Plain text to base64 ciphertext. */
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}

interface KeyFile {
  v: 1;
  keys: Record<string, string>;
}

/**
 * Gateway keys. With the system's store each key is written as its ciphertext to
 * `<home>/gateways/keys.json` (durably, owner-only), read back and decrypted when a request needs it.
 * Without one (a dev server, a build with no secure store) a key lives in memory until Devpilot closes
 * and nothing of it is written: `kind()` says which, so Settings can say so. A key is never written in
 * plain text, never logged, and never leaves the bridge (agents get a relay token, `relay.ts`).
 *
 * As with a browser's saved passwords, what the system's store protects for the person is readable by
 * programs that run as the person. The store keeps keys from other people on this computer and out of
 * plain files, not from the person's own programs.
 */
export class GatewaySecrets {
  private readonly file: string;
  /** Decrypted keys of this run, and keys kept in memory only. */
  private readonly plain = new Map<string, string>();

  constructor(dir: string, private host?: SecretHost) {
    this.file = path.join(dir, 'gateways', 'keys.json');
  }

  setHost(host: SecretHost | undefined) {
    this.host = host;
  }

  kind(): 'os' | 'memory' {
    return this.host?.available() ? 'os' : 'memory';
  }

  /** `max`: a key a person pastes is at most 4 KiB; a ChatGPT sign-in's record (three tokens) is larger. */
  put(id: string, secret: string, max = 4096) {
    const value = secret.trim();
    if (!value) throw new Error('The key is empty.');
    if (value.length > max) throw new Error('That key is too long.');
    this.plain.set(id, value);
    const keys = this.read();
    if (this.kind() === 'os') keys[id] = this.host!.encrypt(value);
    else delete keys[id];
    this.write(keys);
  }

  get(id: string): string | undefined {
    const known = this.plain.get(id);
    if (known !== undefined) return known;
    const cipher = this.read()[id];
    if (!cipher || !this.host?.available()) return undefined;
    try {
      const value = this.host.decrypt(cipher);
      this.plain.set(id, value);
      return value;
    } catch {
      return undefined;
    }
  }

  has(id: string): boolean {
    return this.plain.has(id) || !!this.read()[id];
  }

  remove(id: string) {
    this.plain.delete(id);
    const keys = this.read();
    if (!(id in keys)) return;
    delete keys[id];
    this.write(keys);
  }

  /** Keys saved on disk under ids nothing names any more (a gateway removed while Devpilot was not running). */
  prune(keep: ReadonlySet<string>) {
    const keys = this.read();
    let changed = false;
    for (const id of Object.keys(keys)) if (!keep.has(id)) { delete keys[id]; changed = true; }
    for (const id of [...this.plain.keys()]) if (!keep.has(id)) this.plain.delete(id);
    if (changed) this.write(keys);
  }

  private read(): Record<string, string> {
    if (!existsSync(this.file)) return {};
    try {
      const json = JSON.parse(readFileSync(this.file, 'utf8')) as KeyFile;
      return json && json.v === 1 && json.keys && typeof json.keys === 'object' ? { ...json.keys } : {};
    } catch {
      return {};
    }
  }

  private write(keys: Record<string, string>) {
    if (!Object.keys(keys).length && !existsSync(this.file)) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    const body: KeyFile = { v: 1, keys };
    writeDurableSync(this.file, JSON.stringify(body), { mode: 0o600 });
  }
}
