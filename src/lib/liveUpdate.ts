import { CapacitorHttp, WebView } from '@capacitor/core';
import { SITE_URL } from './cloud';
import { isApp } from './native';
import nativeLevel from '../native-level.json';

/**
 * The Android app updates itself from the website. Every website build writes
 * version.json; when it names a different build, the app downloads that build's
 * page (Stacks is one file), keeps it on the phone and switches to it. So the app
 * stays offline-friendly and gets every change without a new APK.
 *
 * Only changes to the native part (new permissions or plugins) need a new APK.
 * Those bump src/native-level.json, and then the app offers the APK instead.
 */
export const BUILD_ID = import.meta.env.VITE_STACKS_BUILD;
const NATIVE_LEVEL = nativeLevel.level;
const DIR = 'web-updates';

export type UpdateCheck =
  | { kind: 'none' }
  /** Downloaded and ready. `earlier` when it was already on the phone from a previous check. */
  | { kind: 'ready'; path: string; earlier: boolean }
  /** The new version needs a new APK. */
  | { kind: 'reinstall' };

interface Remote {
  build: string;
  nativeLevel: number;
}

async function remoteVersion(): Promise<Remote | null> {
  const res = await CapacitorHttp.get({ url: `${SITE_URL}version.json?t=${Date.now()}`, responseType: 'json', connectTimeout: 10000, readTimeout: 10000 });
  let data: unknown = res.data;
  if (typeof data === 'string') data = JSON.parse(data);
  const r = data as Partial<Remote> | null;
  if (res.status !== 200 || typeof r?.build !== 'string' || typeof r.nativeLevel !== 'number') return null;
  return { build: r.build, nativeLevel: r.nativeLevel };
}

/** A real Stacks page for that build, not an error page or a half download. */
const looksRight = (html: unknown, build: string): html is string =>
  typeof html === 'string' && html.length > 200_000 && html.includes(build) && html.includes('id="root"');

export async function checkForUpdate(): Promise<UpdateCheck> {
  if (!isApp || BUILD_ID === 'dev') return { kind: 'none' };
  const remote = await remoteVersion();
  if (!remote || remote.build === BUILD_ID || !/^[0-9a-f]{7,64}$/i.test(remote.build)) return { kind: 'none' };
  if (remote.nativeLevel > NATIVE_LEVEL) return { kind: 'reinstall' };

  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const folder = `${DIR}/${remote.build}`;
  await tidy(remote.build);
  let earlier = true;
  try {
    await Filesystem.stat({ path: `${folder}/index.html`, directory: Directory.Data });
  } catch {
    earlier = false;
    const res = await CapacitorHttp.get({ url: `${SITE_URL}index.html?t=${Date.now()}`, responseType: 'text', connectTimeout: 15000, readTimeout: 60000 });
    if (res.status !== 200 || !looksRight(res.data, remote.build)) return { kind: 'none' };
    await Filesystem.writeFile({ path: `${folder}/index.html.part`, data: res.data, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
    await Filesystem.rename({ from: `${folder}/index.html.part`, to: `${folder}/index.html`, directory: Directory.Data });
  }
  const { uri } = await Filesystem.getUri({ path: folder, directory: Directory.Data });
  return { kind: 'ready', path: decodeURIComponent(uri.replace(/^file:\/\//, '')), earlier };
}

/** Switches to the downloaded version now (the page reloads). */
export const applyUpdate = (path: string) => WebView.setServerBasePath({ path });

/** Keep running a downloaded version after the app is closed and opened again. */
export async function keepThisVersion(): Promise<void> {
  if (!isApp) return;
  const { path } = await WebView.getServerBasePath();
  if (path?.includes(`/${DIR}/`)) await WebView.persistServerBasePath();
}

/** Remove downloads other than the one running now and the newest one. */
async function tidy(newest: string) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  let names: string[] = [];
  try {
    names = (await Filesystem.readdir({ path: DIR, directory: Directory.Data })).files.map((f) => f.name);
  } catch {
    return; // nothing downloaded yet
  }
  const old = names.filter((name) => name !== newest && name !== BUILD_ID);
  await Promise.all(old.map((name) => Filesystem.rmdir({ path: `${DIR}/${name}`, directory: Directory.Data, recursive: true }).catch(() => undefined)));
}
