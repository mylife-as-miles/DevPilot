/**
 * What to download. The page is built with the release it ships beside (below), and asks GitHub
 * for the newest release when it opens, so a release after the build still gets its own links.
 * Elements opt in by attribute: `data-dl="win|zip|linux|mac|page"` (href), `data-version`
 * (text), `data-size="win|zip|linux"` (text), `data-os-label` / `data-os-icon` (the visitor's system).
 */

export const REPO = 'mylife-as-miles/DevPilot';
export const REPO_URL = `https://github.com/${REPO}`;

export interface Release {
  version: string;
  tag: string;
  name: string;
  published: string;
  page: string;
  win?: { url: string; size: number };
  zip?: { url: string; size: number };
  linux?: { url: string; size: number };
  mac?: { url: string; size: number };
}

const dl = (tag: string, file: string) => `${REPO_URL}/releases/download/${tag}/${file}`;

/** The release this page was built with (README, Download DevPilot 0.2.72 Preview 1). */
export const BUILT_WITH: Release = {
  version: '0.2.72',
  tag: 'v0.2.72-preview.1',
  name: 'Preview 1',
  published: '2026-12-09T17:54:44Z',
  page: `${REPO_URL}/releases/tag/v0.2.72-preview.1`,
  win: { url: dl('v0.2.72-preview.1', 'Devpilot-Setup-0.2.72.exe'), size: 264097074 },
  zip: { url: dl('v0.2.72-preview.1', 'DevPilot-0.2.72-windows-x64-portable.zip'), size: 364258382 },
  linux: { url: dl('v0.2.72-preview.1', 'DevPilot-0.2.72-linux-x64.AppImage'), size: 309744728 },
};

export type OS = 'win' | 'mac' | 'linux';

function clientPlatform() {
  return (navigator as Navigator & { userAgentData?: { mobile?: boolean; platform?: string } }).userAgentData;
}

export function isMobileBrowser() {
  const hints = clientPlatform();
  // Desktop site mode on Android and iPad can report Linux or macOS instead.
  return hints?.mobile === true || /android|ios/i.test(hints?.platform ?? '') ||
    /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 0 && matchMedia('(hover: none) and (pointer: coarse)').matches);
}

export function detectOS(): OS {
  if (isMobileBrowser()) return 'win';
  const ua = navigator.userAgent;
  const platform = clientPlatform()?.platform || navigator.platform || '';
  if (/mac/i.test(platform) || /Macintosh|Mac OS X/.test(ua)) return 'mac';
  if (/linux|x11/i.test(platform) || /X11.*Linux/i.test(ua)) return 'linux';
  return 'win';
}

export const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;

export function ago(iso: string, now = Date.now()) {
  const d = Math.max(0, now - Date.parse(iso));
  const day = 86400000;
  if (d < day) return 'Today';
  if (d < 2 * day) return 'Yesterday';
  if (d < 14 * day) return `${Math.floor(d / day)} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

interface GhAsset {
  name: string;
  size: number;
  browser_download_url: string;
}
interface GhRelease {
  tag_name: string;
  name: string;
  draft: boolean;
  published_at: string;
  html_url: string;
  assets: GhAsset[];
}

export function fromGitHub(r: GhRelease): Release | null {
  const pick = (re: RegExp) => {
    const a = r.assets.find((x) => re.test(x.name));
    return a ? { url: a.browser_download_url, size: a.size } : undefined;
  };
  const version = (r.tag_name.match(/\d+\.\d+\.\d+/) ?? [])[0];
  if (!version) return null;
  const preview = (r.tag_name.match(/preview\.(\d+)/) ?? [])[1];
  return {
    version,
    tag: r.tag_name,
    name: preview ? `Preview ${preview}` : 'Release',
    published: r.published_at,
    page: r.html_url,
    win: pick(/setup.*\.exe$/i),
    zip: pick(/portable.*\.zip$/i),
    linux: pick(/\.appimage$/i),
    mac: pick(/mac.*arm64.*\.dmg$/i) ?? pick(/\.dmg$/i),
  };
}

/** Writes a release into every element that asks for part of it. */
export function applyRelease(r: Release, os: OS, root: ParentNode = document) {
  const links: Record<string, string | undefined> = { win: r.win?.url, zip: r.zip?.url, linux: r.linux?.url, mac: r.mac?.url, page: r.page };
  root.querySelectorAll<HTMLAnchorElement>('[data-dl]').forEach((a) => {
    const k = a.dataset.dl!;
    const href = k === 'auto' ? primaryHref(r, os) : links[k] ?? r.page;
    a.href = href;
  });
  root.querySelectorAll<HTMLElement>('[data-version]').forEach((el) => {
    el.textContent = el.dataset.version === 'full' ? `${r.version} ${r.name}` : r.version;
  });
  root.querySelectorAll<HTMLElement>('[data-size]').forEach((el) => {
    const a = (r as unknown as Record<string, { size: number } | undefined>)[el.dataset.size!];
    if (a) el.textContent = mb(a.size);
  });
  root.querySelectorAll<HTMLElement>('[data-published]').forEach((el) => (el.textContent = ago(r.published)));
}

export function primaryHref(r: Release, os: OS) {
  if (os === 'linux') return r.linux?.url ?? r.page;
  if (os === 'mac') return r.mac?.url ?? '#download';
  return r.win?.url ?? r.page;
}

export const OS_LABEL: Record<OS, string> = { win: 'Windows', mac: 'macOS', linux: 'Linux' };
export const OS_ICON: Record<OS, string> = { win: 'windows', mac: 'apple', linux: 'linux' };

/** Asks GitHub for the newest release; resolves null when it cannot (offline, rate limit). */
export async function latestRelease(timeoutMs = 4000): Promise<Release | null> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=5`, { signal: ctl.signal, headers: { Accept: 'application/vnd.github+json' } });
    clearTimeout(timer);
    if (!res.ok) return null;
    const list = (await res.json()) as GhRelease[];
    const r = list.find((x) => !x.draft);
    return r ? fromGitHub(r) : null;
  } catch {
    return null;
  }
}
