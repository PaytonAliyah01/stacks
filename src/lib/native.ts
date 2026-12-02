import { Capacitor, CapacitorHttp } from '@capacitor/core';

/** True inside the Android app; false on the website. */
export const isApp = Capacitor.isNativePlatform();

/**
 * Where the Android app can be downloaded (the newest APK on GitHub). Open it in a new
 * tab: a home-screen web app or the app itself can't download files in its own window.
 */
export const APK_URL = 'https://github.com/PaytonAliyah01/stacks/releases/latest/download/Stacks.apk';

/**
 * Google Books in the app: the shared key only accepts requests that come from the
 * Stacks website, and the app's pages don't, so ask from the phone itself and say so.
 */
export async function appGetJson(url: string, referer: string, timeout: number): Promise<{ status: number; data: unknown }> {
  const res = await CapacitorHttp.get({ url, headers: { Referer: referer }, connectTimeout: timeout, readTimeout: timeout, responseType: 'json' });
  let data: unknown = res.data;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      /* not JSON */
    }
  }
  return { status: res.status, data };
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === 'string' ? r.result.replace(/^data:[^,]*,/, '') : '');
    r.onerror = () => reject(r.error ?? new Error('Could not read the file'));
    r.readAsDataURL(blob);
  });
}

/**
 * The app can't "download" like a browser, so it hands the file to Android's share
 * sheet instead: save it to Files or Drive, or send it to someone.
 */
export async function shareFileFromApp(name: string, blob: Blob): Promise<void> {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const { uri } = await Filesystem.writeFile({ path: name, data: await toBase64(blob), directory: Directory.Cache });
  await Share.share({ title: name, files: [uri], dialogTitle: 'Save or send' });
}
