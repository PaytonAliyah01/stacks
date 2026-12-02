import { useState } from 'react';
import { APK_URL, isApp } from '../lib/native';

const KEY = 'stacks.getApp.dismissed';
const onAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

function dismissed(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** On the website in an Android phone's browser: offers the Stacks app, until closed. */
export function GetAppBanner() {
  const [hidden, setHidden] = useState(() => isApp || !onAndroid() || dismissed());
  if (hidden) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* blocked: just hide it for now */
    }
    setHidden(true);
  };
  return (
    <aside className="announcement" aria-label="Android app">
      <span className="announcement-tag">App</span>
      <span className="announcement-text">Stacks has an Android app. It updates itself and uses the same account.</span>
      {/* A new tab: a home-screen web app can't download files in its own window. */}
      <a className="btn primary small-btn" href={APK_URL} target="_blank" rel="noopener noreferrer">Get the app</a>
      <button className="icon-btn announcement-close" onClick={close} aria-label="Close">×</button>
    </aside>
  );
}
