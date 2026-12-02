import { useEffect, useRef, useState } from 'react';
import { applyUpdate, checkForUpdate, keepThisVersion, type UpdateCheck } from '../lib/liveUpdate';
import { APK_URL, isApp } from '../lib/native';

const EVERY_MS = 30 * 60_000;

/** In the Android app: fetches new versions of Stacks and offers to switch to them. */
export function UpdateBanner() {
  const [state, setState] = useState<UpdateCheck>({ kind: 'none' });
  const [closed, setClosed] = useState(false);
  const lastCheck = useRef(0);

  useEffect(() => {
    if (!isApp) return;
    void keepThisVersion().catch(() => undefined);
    let first = true;
    const check = () => {
      if (Date.now() - lastCheck.current < EVERY_MS && !first) return;
      lastCheck.current = Date.now();
      const opening = first;
      first = false;
      checkForUpdate()
        .then((s) => {
          // Downloaded last time and you've just opened the app: switch before you start.
          if (s.kind === 'ready' && s.earlier && opening) void applyUpdate(s.path);
          else setState(s);
        })
        .catch(() => undefined); // offline or the website is down: try again later
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  if (closed || state.kind === 'none') return null;
  return (
    <aside className="announcement" aria-label="Update">
      <span className="announcement-tag">Update</span>
      <span className="announcement-text">
        {state.kind === 'ready' ? 'A new version of Stacks is ready.' : 'A new version of the Stacks app is out. It needs a fresh install, and your library stays.'}
      </span>
      {state.kind === 'ready' ? (
        <button className="btn primary small-btn" onClick={() => void applyUpdate(state.path)}>Update now</button>
      ) : (
        <a className="btn primary small-btn" href={APK_URL} target="_blank" rel="noopener noreferrer">Download</a>
      )}
      <button className="icon-btn announcement-close" onClick={() => setClosed(true)} aria-label="Not now">×</button>
    </aside>
  );
}
