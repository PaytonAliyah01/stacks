import { useCallback, useEffect, useMemo, useState } from 'react';
import { Avatar } from './ProfileEditor';
import { AnnouncementView } from './AnnouncementBanner';
import { reasonLabel } from '../lib/reports';
import { SITE_URL } from '../lib/cloud';
import { CHECKS, runCheck, type HealthResult } from '../lib/health';
import {
  AdminNotReady,
  NotAdmin,
  adminClubs,
  adminDb,
  adminSignIn,
  adminSignOut,
  adminLog,
  adminOverview,
  adminPosts,
  adminReports,
  adminSignups,
  createInvite,
  disableInvite,
  inviteUsable,
  setSignupMode,
  closeReports,
  adminUsers,
  announce,
  clearAnnouncement,
  currentAnnouncement,
  ago,
  deleteUser,
  isSuspended,
  matchesUser,
  removeClub,
  removePost,
  resetProfile,
  suspendUser,
  type AdminClub,
  type AdminLogEntry,
  type AdminOverview,
  type AdminPost,
  type AdminUser,
  type Announcement,
  type ReportedThing,
  type SignupSettings,
  type AnnouncementTone,
} from '../lib/admin';

type Tab = 'overview' | 'reports' | 'users' | 'posts' | 'clubs' | 'signups' | 'announce' | 'email' | 'health' | 'log';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'reports', label: 'Reports' },
  { id: 'users', label: 'Users' },
  { id: 'posts', label: 'Feed posts' },
  { id: 'clubs', label: 'Clubs' },
  { id: 'signups', label: 'Sign-ups' },
  { id: 'announce', label: 'Announcement' },
  { id: 'email', label: 'Email users' },
  { id: 'health', label: 'Health' },
  { id: 'log', label: 'Log' },
];

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const POST_WORDS: Record<string, string> = { started: 'started', finished: 'finished', dnf: 'stopped reading', rated: 'rated', spin: 'played', added: 'added' };

function Frame({ children, onSignOut }: Readonly<{ children: React.ReactNode; onSignOut?: () => void }>) {
  const home = location.pathname;
  return (
    <div className="shared-page admin-page">
      <header className="shared-top">
        <a className="brand" href={home} aria-label="Stacks">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
          <span className="brand-name">Stacks admin</span>
        </a>
        <span className="admin-top-actions">
          {onSignOut && <button className="btn ghost" onClick={onSignOut}>Sign out</button>}
          <a className="btn ghost" href={home}>Back to Stacks</a>
        </span>
      </header>
      <main className="shared-main">{children}</main>
    </div>
  );
}

/** A button that asks "Sure?" in place before doing something. */
function Confirm({ label, sure, onYes, danger }: Readonly<{ label: string; sure: string; onYes: () => Promise<void>; danger?: boolean }>) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) return <button className="btn ghost small-btn" onClick={() => setAsking(true)}>{label}</button>;
  return (
    <span className="admin-confirm">
      <span>{sure}</span>
      <button
        className={`btn small-btn ${danger ? 'danger' : 'primary'}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onYes();
          } finally {
            setBusy(false);
            setAsking(false);
          }
        }}
      >
        {busy ? 'Working…' : 'Yes'}
      </button>
      <button className="btn ghost small-btn" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
}

function Tile({ n, label, sub }: Readonly<{ n: number; label: string; sub?: string }>) {
  return (
    <div className="admin-tile">
      <span className="admin-tile-n">{n.toLocaleString()}</span>
      <span className="admin-tile-label">{label}</span>
      {sub && <span className="admin-tile-sub muted">{sub}</span>}
    </div>
  );
}

function OverviewTab({ o }: Readonly<{ o: AdminOverview }>) {
  const max = Math.max(1, ...o.signups.map((s) => s.n));
  return (
    <>
      <div className="admin-tiles">
        <Tile n={o.users} label="Accounts" sub={`${o.profiles.toLocaleString()} with a profile`} />
        <Tile n={o.new_7d} label="New this week" sub={`${o.new_30d.toLocaleString()} in 30 days`} />
        <Tile n={o.active_7d} label="Signed in this week" sub={`${o.active_sync_7d.toLocaleString()} changed their library`} />
        <Tile n={o.books} label="Books" />
        <Tile n={o.music} label="Records and CDs" />
        <Tile n={o.readings} label="Reading logs" />
        <Tile n={o.posts} label="Feed posts" />
        <Tile n={o.friendships} label="Friendships" />
        <Tile n={o.clubs} label="Book clubs" />
      </div>
      <section className="panel admin-signups">
        <h2>Sign-ups, last 30 days</h2>
        <div className="admin-spark" role="img" aria-label={`${o.new_30d} sign-ups in the last 30 days`}>
          {o.signups.map((s) => (
            <span key={s.day} title={`${date(s.day)}: ${s.n}`} style={{ height: `${Math.max(4, (s.n / max) * 100)}%` }} className={s.n ? '' : 'zero'} />
          ))}
        </div>
        <div className="admin-spark-axis muted"><span>{date(o.signups[0]?.day ?? new Date().toISOString())}</span><span>Today</span></div>
      </section>
    </>
  );
}

function UserRow({ u, me, act }: Readonly<{ u: AdminUser; me?: string; act: (f: () => Promise<void>) => Promise<void> }>) {
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const name = u.username ?? u.email ?? u.id.slice(0, 8);
  const suspended = isSuspended(u);
  const self = u.id === me;
  return (
    <li className={`admin-user ${suspended ? 'suspended' : ''}`}>
      <Avatar p={{ avatar_url: u.avatar_url, avatar_color: u.avatar_color ?? '#8a948e', display_name: u.display_name ?? '', username: name }} size={40} />
      <div className="admin-user-main">
        <div className="admin-user-name">
          <strong>{u.display_name || name}</strong>
          {u.username && <a href={`${location.pathname}#@${u.username}`} className="muted">@{u.username}</a>}
          {u.is_admin && <span className="admin-badge">Admin</span>}
          {suspended && <span className="admin-badge bad">Suspended until {date(u.banned_until!)}</span>}
          {!u.username && <span className="admin-badge quiet">No profile</span>}
        </div>
        <div className="muted small">{u.email}</div>
        <div className="muted small">
          Joined {date(u.created_at)} · Last sign-in {ago(u.last_sign_in_at)} · {u.books.toLocaleString()} books · {u.music.toLocaleString()} records
          {u.visibility ? ` · Profile: ${u.visibility}` : ''}
        </div>
        {u.bio && <p className="admin-bio">{u.bio}</p>}
        {!self && !u.is_admin && (
          <div className="admin-actions">
            {(u.bio || u.display_name || u.avatar_url) && (
              <Confirm label="Clear name, bio and picture" sure="Clear what they show on their profile?" onYes={() => act(() => resetProfile(u.id))} />
            )}
            {suspended ? (
              <Confirm label="Lift suspension" sure="Let them sign in again?" onYes={() => act(() => suspendUser(u.id, 0))} />
            ) : (
              <>
                <Confirm label="Suspend 7 days" sure="Sign them out and block sign-in for 7 days?" onYes={() => act(() => suspendUser(u.id, 7))} />
                <Confirm label="Suspend" sure="Block sign-in until you lift it?" onYes={() => act(() => suspendUser(u.id, 36500))} />
              </>
            )}
            {!u.is_admin && !deleting && <button className="btn ghost small-btn danger-text" onClick={() => setDeleting(true)}>Delete account…</button>}
          </div>
        )}
        {deleting && (
          <div className="admin-delete">
            <p>This deletes {name}’s account and their whole library, friends, posts and clubs. It can’t be undone. Type <strong>{name}</strong> to confirm.</p>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type the name to confirm" />
            <div className="admin-actions">
              <button className="btn danger small-btn" disabled={typed.trim() !== name} onClick={() => act(() => deleteUser(u.id))}>Delete forever</button>
              <button className="btn ghost small-btn" onClick={() => { setDeleting(false); setTyped(''); }}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

function UsersTab({ users, me, act }: Readonly<{ users: AdminUser[]; me?: string; act: (f: () => Promise<void>) => Promise<void> }>) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'new' | 'active' | 'library'>('new');
  const shown = useMemo(() => {
    const hits = users.filter((u) => matchesUser(u, q));
    const t = (s: string | null) => (s ? new Date(s).getTime() : 0);
    if (sort === 'active') hits.sort((a, b) => t(b.last_sign_in_at) - t(a.last_sign_in_at));
    if (sort === 'library') hits.sort((a, b) => b.books + b.music - (a.books + a.music));
    return hits;
  }, [users, q, sort]);
  return (
    <>
      <div className="admin-toolbar">
        <input type="search" placeholder="Search by name, username or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        <fieldset className="seg" aria-label="Sort">
          {(['new', 'active', 'library'] as const).map((s) => (
            <button key={s} className={sort === s ? 'active' : ''} onClick={() => setSort(s)}>
              {{ new: 'Newest', active: 'Last signed in', library: 'Biggest library' }[s]}
            </button>
          ))}
        </fieldset>
      </div>
      <p className="muted small">{shown.length === users.length ? `${users.length} accounts` : `${shown.length} of ${users.length} accounts`}</p>
      <ul className="admin-list">
        {shown.map((u) => <UserRow key={u.id} u={u} me={me} act={act} />)}
      </ul>
    </>
  );
}

function PostsTab({ posts, act }: Readonly<{ posts: AdminPost[]; act: (f: () => Promise<void>) => Promise<void> }>) {
  if (!posts.length) return <p className="muted">No feed posts yet.</p>;
  return (
    <ul className="admin-list">
      {posts.map((p) => {
        const titles = (p.items ?? []).map((x) => x.title).filter(Boolean);
        return (
          <li key={p.id} className="admin-row">
            <div>
              <strong>@{p.username ?? 'unknown'}</strong> {POST_WORDS[p.kind] ?? p.kind} {titles.slice(0, 3).join(', ')}
              {titles.length > 3 ? ` and ${titles.length - 3} more` : ''}
              <div className="muted small">{date(p.created_at)}</div>
            </div>
            <Confirm label="Remove" sure="Remove this post?" danger onYes={() => act(() => removePost(p.id))} />
          </li>
        );
      })}
    </ul>
  );
}

function ClubsTab({ clubs, act }: Readonly<{ clubs: AdminClub[]; act: (f: () => Promise<void>) => Promise<void> }>) {
  if (!clubs.length) return <p className="muted">No book clubs yet.</p>;
  return (
    <ul className="admin-list">
      {clubs.map((c) => (
        <li key={c.id} className="admin-row">
          <div>
            <strong>{c.name}</strong> <span className="muted">by @{c.username ?? 'unknown'} · {c.members} {c.members === 1 ? 'member' : 'members'} · {date(c.created_at)}</span>
            {c.about && <p className="admin-bio">{c.about}</p>}
          </div>
          <Confirm label="Remove club" sure="Remove the club for everyone?" danger onYes={() => act(() => removeClub(c.id))} />
        </li>
      ))}
    </ul>
  );
}

function AnnounceTab({ current, act }: Readonly<{ current: Announcement | null; act: (f: () => Promise<void>) => Promise<void> }>) {
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [tone, setTone] = useState<AnnouncementTone>('new');
  const linkOk = !link.trim() || /^https?:\/\/\S+$/.test(link.trim());
  const ok = message.trim().length > 0 && message.length <= 280 && linkOk;
  return (
    <div className="admin-announce">
      <section className="panel">
        <h2>Showing now</h2>
        {current ? (
          <>
            <AnnouncementView a={current} />
            <p className="muted small">Posted {date(current.created_at)}. People who closed it won’t see it again; a new announcement shows to everyone.</p>
            <div><Confirm label="Take it down" sure="Stop showing this to everyone?" onYes={() => act(clearAnnouncement)} /></div>
          </>
        ) : (
          <p className="muted">No announcement is showing.</p>
        )}
      </section>
      <section className="panel">
        <h2>{current ? 'Replace it with' : 'New announcement'}</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!ok) return;
            void act(async () => {
              await announce(message.trim(), link.trim(), tone);
              setMessage('');
              setLink('');
            });
          }}
        >
          <label>
            <span>Message <span className="muted admin-counter">{message.length}/280</span></span>
            <textarea rows={3} maxLength={280} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="New: book clubs! Start one from Reading → Together." />
          </label>
          <label>
            <span>Link (optional)</span>
            <input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" />
            {!linkOk && <span className="danger-text small">Links need to start with https://</span>}
          </label>
          <fieldset className="seg" aria-label="Kind">
            {(['new', 'info', 'warning'] as const).map((t) => (
              <button type="button" key={t} className={tone === t ? 'active' : ''} onClick={() => setTone(t)}>
                {{ new: 'New feature', info: 'Note', warning: 'Heads up' }[t]}
              </button>
            ))}
          </fieldset>
          {message.trim() && <AnnouncementView a={{ message: message.trim(), link: linkOk && link.trim() ? link.trim() : null, tone }} />}
          <div><button className="btn primary" type="submit" disabled={!ok}>Show to everyone</button></div>
        </form>
      </section>
    </div>
  );
}

const KIND_WORD = { post: 'Feed post', profile: 'Profile', club: 'Club' } as const;

function ReportCard({ r, act }: Readonly<{ r: ReportedThing; act: (f: () => Promise<void>) => Promise<void> }>) {
  const open = r.reports.some((x) => x.status === 'open');
  const owner = r.owner_username ? `@${r.owner_username}` : 'someone';
  const done = (f?: () => Promise<void>) => act(async () => {
    if (f) await f();
    await closeReports(r.kind, r.target, f ? 'resolved' : 'dismissed');
  });
  return (
    <li className={`admin-report ${open ? 'open' : ''}`}>
      <div className="admin-report-head">
        <span className="admin-badge">{KIND_WORD[r.kind]}</span>
        <strong>{r.summary || '(gone)'}</strong>
        <span className="muted small">
          by {r.owner_username ? <a href={`${location.pathname}#@${r.owner_username}`}>{owner}</a> : owner}
        </span>
        {r.reports.length > 1 && <span className="admin-badge bad">{r.reports.length} reports</span>}
        {!r.still_there && <span className="admin-badge quiet">Already removed</span>}
      </div>
      {r.detail && <p className="admin-bio">{r.detail}</p>}
      <ul className="admin-report-list">
        {r.reports.map((x) => (
          <li key={x.id}>
            <strong>{reasonLabel(x.reason)}</strong>
            <span className="muted small"> · @{x.by ?? 'deleted account'} · {date(x.at)}{x.status === 'open' ? '' : ` · ${x.status}`}</span>
            {x.note && <div className="small">“{x.note}”</div>}
          </li>
        ))}
      </ul>
      {open && (
        <div className="admin-actions">
          {r.still_there && r.kind === 'post' && <Confirm label="Remove post" sure="Remove the post and close these reports?" danger onYes={() => done(() => removePost(r.target))} />}
          {r.still_there && r.kind === 'club' && <Confirm label="Remove club" sure="Remove the club for everyone and close these reports?" danger onYes={() => done(() => removeClub(r.target))} />}
          {r.still_there && r.kind === 'profile' && <Confirm label="Clear name, bio and picture" sure="Clear their profile and close these reports?" onYes={() => done(() => resetProfile(r.target))} />}
          {r.owner_id && <Confirm label={`Suspend ${owner} 7 days`} sure="Suspend them for 7 days and close these reports?" danger onYes={() => done(() => suspendUser(r.owner_id!, 7))} />}
          {!r.still_there && <Confirm label="Mark as handled" sure="Close these reports?" onYes={() => done(async () => undefined)} />}
          <Confirm label="Nothing wrong, dismiss" sure="Dismiss these reports?" onYes={() => done()} />
        </div>
      )}
    </li>
  );
}

function ReportsTab({ reports, act }: Readonly<{ reports: ReportedThing[] | null; act: (f: () => Promise<void>) => Promise<void> }>) {
  const [all, setAll] = useState<ReportedThing[] | null>();
  if (reports === null)
    return <p className="muted">Reports aren’t set up yet. Run <code>supabase/15-reports.sql</code> in the Supabase SQL Editor.</p>;
  const shown = all ?? reports;
  let summary = 'Nothing waiting. People can report posts, profiles and clubs from the app.';
  if (all) summary = 'Every report, newest first.';
  else if (reports.length === 1) summary = '1 thing waiting for you.';
  else if (reports.length) summary = `${reports.length} things waiting for you.`;
  return (
    <>
      <div className="admin-toolbar">
        <p className="muted small">{summary}</p>
        <button className="link small" onClick={async () => setAll(all ? undefined : await adminReports('all'))}>{all ? 'Show only open' : 'Show handled ones too'}</button>
      </div>
      <ul className="admin-list">
        {shown.map((r) => <ReportCard key={`${r.kind}:${r.target}`} r={r} act={async (f) => { await act(f); if (all) setAll(await adminReports('all')); }} />)}
      </ul>
    </>
  );
}

const MODES = [
  { v: 'open', label: 'Open', help: 'Anyone can make an account.' },
  { v: 'invite', label: 'Invite only', help: 'New people need an invite code. Existing accounts are not affected.' },
  { v: 'closed', label: 'Closed', help: 'Nobody can make a new account. Everyone else carries on as normal.' },
] as const;

function SignupsTab({ s, act }: Readonly<{ s: SignupSettings | null; act: (f: () => Promise<void>) => Promise<void> }>) {
  const [note, setNote] = useState('');
  const [maxUses, setMaxUses] = useState('1');
  const [days, setDays] = useState('30');
  const [made, setMade] = useState('');
  const [copied, setCopied] = useState('');
  if (s === null)
    return <p className="muted">Sign-up control isn’t set up yet. Run <code>supabase/16-signups.sql</code> in the Supabase SQL Editor.</p>;
  const link = (code: string) => `${SITE_URL}?invite=${code}`;
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(`Join me on Stacks: ${link(code)} (invite code ${code})`);
      setCopied(code);
    } catch {
      setCopied('');
    }
  };
  const live = s.codes.filter((c) => inviteUsable(c));
  const old = s.codes.filter((c) => !inviteUsable(c));
  return (
    <div className="admin-announce">
      <section className="panel">
        <h2>Who can make an account</h2>
        <fieldset className="admin-modes">
          <legend className="sr-only">Sign-ups</legend>
          {MODES.map((m) => (
            <label key={m.v} className={`admin-mode ${s.mode === m.v ? 'on' : ''}`}>
              <input type="radio" name="signup-mode" aria-label={`${m.label}: ${m.help}`} checked={s.mode === m.v} onChange={() => void act(() => setSignupMode(m.v))} />
              <span><strong>{m.label}</strong><span className="muted small">{m.help}</span></span>
            </label>
          ))}
        </fieldset>
        {s.mode !== 'open' && <p className="muted small">Adding someone by hand in the Supabase dashboard only works while this is Open.</p>}
      </section>
      <section className="panel">
        <h2>Invite codes</h2>
        <form
          className="admin-invite-form"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const code = await createInvite(note.trim(), Number(maxUses) || null, Number(days) || null);
              setMade(code);
              setNote('');
            });
          }}
        >
          <label><span>For (optional)</span><input value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Sam’s book club" /></label>
          <label>
            <span>Can be used</span>
            <select value={maxUses} onChange={(e) => setMaxUses(e.target.value)}>
              <option value="1">once</option>
              <option value="5">5 times</option>
              <option value="20">20 times</option>
              <option value="0">any number of times</option>
            </select>
          </label>
          <label>
            <span>Stops working after</span>
            <select value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="7">a week</option>
              <option value="30">a month</option>
              <option value="0">never</option>
            </select>
          </label>
          <div><button className="btn primary" type="submit">Make a code</button></div>
        </form>
        {made && (
          <div className="admin-made">
            New code <code className="admin-code">{made}</code>
            <button className="btn ghost small-btn" onClick={() => void copy(made)}>{copied === made ? 'Copied' : 'Copy invite message'}</button>
          </div>
        )}
        {live.length ? (
          <ul className="admin-list">
            {live.map((c) => (
              <li key={c.code} className="admin-row">
                <div>
                  <code className="admin-code">{c.code}</code> {c.note && <span>{c.note}</span>}
                  <div className="muted small">
                    Used {c.uses}{c.max_uses ? ` of ${c.max_uses}` : ''} {c.uses === 1 ? 'time' : 'times'}
                    {c.expires_at ? ` · works until ${date(c.expires_at)}` : ' · never expires'}
                  </div>
                </div>
                <span className="admin-actions">
                  <button className="btn ghost small-btn" onClick={() => void copy(c.code)}>{copied === c.code ? 'Copied' : 'Copy invite message'}</button>
                  <Confirm label="Turn off" sure="Stop this code working?" onYes={() => act(() => disableInvite(c.code))} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No codes in use.</p>
        )}
        {old.length > 0 && (
          <details>
            <summary className="muted small">{old.length} used up, expired or turned off</summary>
            <ul className="admin-list admin-old-codes">
              {old.map((c) => (
                <li key={c.code} className="muted small"><code>{c.code}</code> {c.note} · used {c.uses}</li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}

const HEALTH_WORD = { ok: 'Working', warn: 'Check', down: 'Not working' } as const;

function HealthTab() {
  const [results, setResults] = useState<Record<string, HealthResult>>({});
  const [running, setRunning] = useState(false);
  const [at, setAt] = useState<Date>();
  const run = useCallback(async () => {
    setRunning(true);
    setResults({});
    await Promise.all(CHECKS.map(async (c) => {
      const r = await runCheck(c);
      setResults((x) => ({ ...x, [r.id]: r }));
    }));
    setAt(new Date());
    setRunning(false);
  }, []);
  useEffect(() => {
    void run();
  }, [run]);
  const list = Object.values(results);
  const bad = list.filter((r) => r.state !== 'ok').length;
  let summary = 'Checking…';
  if (!running) summary = bad ? `${bad} of ${CHECKS.length} need a look.` : `All ${CHECKS.length} working.`;
  return (
    <>
      <div className="admin-toolbar">
        <p className="muted small">{summary}{at && !running ? ` Checked at ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : ''}</p>
        <button className="btn ghost small-btn" disabled={running} onClick={() => void run()}>{running ? 'Checking…' : 'Check again'}</button>
      </div>
      <ul className="admin-list">
        {CHECKS.map((c) => {
          const r = results[c.id];
          return (
            <li key={c.id} className={`admin-row admin-health ${r?.state ?? 'pending'}`}>
              <div>
                <strong>{c.name}</strong> <span className="muted small">· {c.what}</span>
                <div className="small">{r ? r.detail : 'Checking…'}</div>
              </div>
              <span className="admin-health-state">
                {r ? <><span className={`admin-dot ${r.state}`} aria-hidden="true" />{HEALTH_WORD[r.state]}<span className="muted small"> · {r.ms} ms</span></> : <span className="muted small">…</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="muted small">These run from your browser, so a “Couldn’t reach it” here can also mean your own network blocks that site. Google Books’ shared key only works on the Stacks website itself.</p>
    </>
  );
}

function EmailTab({ users }: Readonly<{ users: AdminUser[] }>) {
  const [who, setWho] = useState<'all' | 'active' | 'new'>('all');
  const [copied, setCopied] = useState(false);
  const now = Date.now();
  const day = 86_400_000;
  const people = users.filter((u) => {
    if (!u.email || u.is_admin || isSuspended(u, now) || u.email.endsWith('.example')) return false;
    if (who === 'active') return !!u.last_sign_in_at && now - new Date(u.last_sign_in_at).getTime() < 30 * day;
    if (who === 'new') return now - new Date(u.created_at).getTime() < 30 * day;
    return true;
  });
  const emails = people.map((u) => u.email!);
  const mailto = `mailto:?bcc=${emails.map(encodeURIComponent).join(',')}&subject=${encodeURIComponent('News from Stacks')}`;
  return (
    <div className="admin-announce">
      <section className="panel">
        <h2>Email your users</h2>
        <p className="muted small">
          Stacks doesn’t send email itself. Copy the addresses into your own email and put them in <strong>Bcc</strong>, so nobody sees anyone else’s address.
          For a quick note everyone sees in the app, use an announcement instead.
        </p>
        <fieldset className="seg" aria-label="Who to email">
          {(['all', 'active', 'new'] as const).map((w) => (
            <button type="button" key={w} className={who === w ? 'active' : ''} onClick={() => { setWho(w); setCopied(false); }}>
              {{ all: 'Everyone', active: 'Signed in last 30 days', new: 'Joined last 30 days' }[w]}
            </button>
          ))}
        </fieldset>
        <p><strong>{emails.length}</strong> {emails.length === 1 ? 'person' : 'people'} (not counting admin or suspended accounts)</p>
        <div className="admin-actions">
          <button
            className="btn primary"
            disabled={!emails.length}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(emails.join(', '));
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? 'Copied' : 'Copy addresses'}
          </button>
          {emails.length > 0 && emails.length <= 50 && <a className="btn ghost" href={mailto}>Open in my email app</a>}
        </div>
        {emails.length > 0 && <textarea className="admin-emails" readOnly rows={4} value={emails.join(', ')} aria-label="Email addresses" />}
      </section>
    </div>
  );
}

function LogTab({ log }: Readonly<{ log: AdminLogEntry[] }>) {
  if (!log.length) return <p className="muted">Nothing changed yet. Everything you do here is listed.</p>;
  return (
    <ul className="admin-list">
      {log.map((l) => (
        <li key={l.id} className="admin-row">
          <div>
            <strong>{l.action}</strong> {l.detail && <span>{l.detail}</span>}
            <div className="muted small">{new Date(l.created_at).toLocaleString()} by @{l.admin_name ?? 'admin'}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function AdminLogin({ onDone }: Readonly<{ onDone: () => void }>) {
  const [name, setName] = useState('admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="panel admin-login">
      <h1>Admin sign-in</h1>
      <p className="muted small">This is separate from your Stacks account, which stays signed in as it is.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await adminSignIn(name, password);
            onDone();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          <span>Username</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} />
        </label>
        <label>
          <span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="danger-text small">{error}</p>}
        <div><button className="btn primary" type="submit" disabled={busy || !name.trim() || !password}>{busy ? 'Signing in…' : 'Sign in'}</button></div>
      </form>
    </section>
  );
}

type State =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'not-admin' }
  | { kind: 'not-ready' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; overview: AdminOverview; users: AdminUser[]; posts: AdminPost[]; clubs: AdminClub[]; log: AdminLogEntry[]; announcement: Announcement | null; reports: ReportedThing[] | null; signups: SignupSettings | null };

export function AdminView() {
  const [tab, setTab] = useState<Tab>('overview');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [me, setMe] = useState<string>();
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const { data } = await adminDb().auth.getSession();
    if (!data.session) return setState({ kind: 'signed-out' });
    setMe(data.session.user.id);
    try {
      const [overview, users, posts, clubs, log, announcement, reports, signups] = await Promise.all([adminOverview(), adminUsers(), adminPosts(), adminClubs(), adminLog(), currentAnnouncement(), adminReports(), adminSignups()]);
      setState({ kind: 'ready', overview, users, posts, clubs, log, announcement, reports, signups });
    } catch (e) {
      if (e instanceof NotAdmin) setState({ kind: 'not-admin' });
      else if (e instanceof AdminNotReady) setState({ kind: 'not-ready' });
      else setState({ kind: 'error', message: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = useCallback(
    async (f: () => Promise<void>) => {
      setNote('');
      try {
        await f();
        setNote('Done.');
      } catch (e) {
        setNote(`Couldn’t do that: ${(e as Error).message}`);
      }
      await load();
    },
    [load],
  );

  if (state.kind === 'loading') return <Frame><p className="muted">Loading…</p></Frame>;
  const signOut = async () => {
    await adminSignOut();
    setState({ kind: 'signed-out' });
  };
  if (state.kind === 'signed-out')
    return <Frame><AdminLogin onDone={() => { setState({ kind: 'loading' }); void load(); }} /></Frame>;
  if (state.kind === 'not-admin')
    return <Frame onSignOut={signOut}><section className="panel"><h1>Admins only</h1><p className="muted">This page is only for the people who run Stacks.</p></section></Frame>;
  if (state.kind === 'not-ready')
    return <Frame onSignOut={signOut}><section className="panel"><h1>Not set up yet</h1><p>Run <code>supabase/13-admin.sql</code> in the Supabase SQL Editor and follow the steps at the top of that file.</p></section></Frame>;
  if (state.kind === 'error')
    return <Frame onSignOut={signOut}><section className="panel"><h1>Something went wrong</h1><p className="muted">{state.message}</p><button className="btn" onClick={() => void load()}>Try again</button></section></Frame>;

  return (
    <Frame onSignOut={signOut}>
      <div className="admin-head">
        <h1>Admin</h1>
        <button className="btn ghost small-btn" onClick={() => void load()}>Refresh</button>
      </div>
      <nav className="seg admin-tabs" aria-label="Admin sections">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'reports' && !!state.reports?.length && <span className="tab-badge">{state.reports.length}</span>}
          </button>
        ))}
      </nav>
      {note && <output className="admin-note">{note}</output>}
      {tab === 'overview' && <OverviewTab o={state.overview} />}
      {tab === 'reports' && <ReportsTab reports={state.reports} act={act} />}
      {tab === 'users' && <UsersTab users={state.users} me={me} act={act} />}
      {tab === 'posts' && <PostsTab posts={state.posts} act={act} />}
      {tab === 'clubs' && <ClubsTab clubs={state.clubs} act={act} />}
      {tab === 'signups' && <SignupsTab s={state.signups} act={act} />}
      {tab === 'announce' && <AnnounceTab current={state.announcement} act={act} />}
      {tab === 'email' && <EmailTab users={state.users} />}
      {tab === 'health' && <HealthTab />}
      {tab === 'log' && <LogTab log={state.log} />}
    </Frame>
  );
}
