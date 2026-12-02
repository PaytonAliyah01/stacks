import { useEffect, useState } from 'react';
import { currentAnnouncement, dismissAnnouncement, dismissedAnnouncement, type Announcement } from '../lib/admin';

const LABEL = { info: 'Note', new: 'New', warning: 'Heads up' } as const;

/** The message you set on the admin page, until each person closes it. */
export function AnnouncementView({ a, onClose }: Readonly<{ a: Pick<Announcement, 'message' | 'link' | 'tone'>; onClose?: () => void }>) {
  return (
    <aside className={`announcement ${a.tone}`} aria-label="Announcement">
      <span className="announcement-tag">{LABEL[a.tone]}</span>
      <span className="announcement-text">
        {a.message}
        {a.link && (
          <>
            {' '}
            <a href={a.link} target="_blank" rel="noopener noreferrer">Read more</a>
          </>
        )}
      </span>
      {onClose && (
        <button className="icon-btn announcement-close" onClick={onClose} aria-label="Close announcement">×</button>
      )}
    </aside>
  );
}

export function AnnouncementBanner() {
  const [a, setA] = useState<Announcement | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      void currentAnnouncement().then((x) => {
        if (live) setA(x && x.id !== dismissedAnnouncement() ? x : null);
      });
    load();
    const every = setInterval(load, 15 * 60_000);
    return () => {
      live = false;
      clearInterval(every);
    };
  }, []);
  if (!a) return null;
  return (
    <AnnouncementView
      a={a}
      onClose={() => {
        dismissAnnouncement(a.id);
        setA(null);
      }}
    />
  );
}
