import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL, supabase } from './cloud';

/**
 * Admin page (#admin). Every call here goes through a database function that
 * checks you are listed in public.admins (supabase/13-admin.sql), so the page
 * being reachable by URL doesn't let anyone else see or change anything.
 *
 * The admin page signs in on its own, with a separate admin account, and keeps
 * that sign-in apart from the app's (its own storage key), so using it never
 * signs you out of your normal Stacks account or the other way round.
 */

/** Typing just "admin" signs in as this address; the account is made in the Supabase dashboard. */
export const ADMIN_EMAIL_DOMAIN = 'stacks-admin.example';
export const adminEmail = (name: string) => {
  const n = name.trim().toLowerCase();
  return n.includes('@') ? n : `${n}@${ADMIN_EMAIL_DOMAIN}`;
};

let client: SupabaseClient | undefined;
export function adminDb(): SupabaseClient {
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'stacks.admin.auth' },
  });
  return client;
}

export async function adminSignIn(name: string, password: string) {
  const { error } = await adminDb().auth.signInWithPassword({ email: adminEmail(name), password });
  if (error) throw new Error(/invalid login/i.test(error.message) ? 'That username and password don’t match.' : error.message);
}
export const adminSignOut = async () => {
  await adminDb().auth.signOut();
};

export interface AdminOverview {
  users: number;
  new_7d: number;
  new_30d: number;
  active_7d: number;
  active_sync_7d: number;
  profiles: number;
  books: number;
  music: number;
  readings: number;
  posts: number;
  friendships: number;
  clubs: number;
  signups: { day: string; n: number }[];
}

export interface AdminUser {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  banned_until: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  avatar_color: string | null;
  bio: string | null;
  visibility: string | null;
  books: number;
  music: number;
  last_sync: string | null;
  is_admin: boolean;
}

export interface AdminPost {
  id: string;
  user_id: string;
  username: string | null;
  kind: string;
  items: { title?: string; by?: string }[];
  created_at: string;
}

export interface AdminClub {
  id: string;
  owner: string;
  username: string | null;
  name: string;
  about: string;
  members: number;
  created_at: string;
}

export interface AdminLogEntry {
  id: number;
  admin_name: string | null;
  action: string;
  target: string | null;
  detail: string;
  created_at: string;
}

export class AdminNotReady extends Error {
  constructor() {
    super('The admin tools aren’t set up on the server yet (run supabase/13-admin.sql).');
  }
}
export class NotAdmin extends Error {
  constructor() {
    super('This account isn’t an admin.');
  }
}

type PgError = { code?: string; message: string } | null;
function check(error: PgError) {
  if (!error) return;
  if (error.code === 'PGRST202' || error.code === '42883' || /schema cache|does not exist/i.test(error.message)) throw new AdminNotReady();
  if (error.code === '42501' || /not allowed/i.test(error.message)) throw new NotAdmin();
  throw new Error(error.message);
}

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await adminDb().rpc(fn, args);
  check(error);
  return data as T;
}

export const adminOverview = () => call<AdminOverview>('admin_overview');
export const adminUsers = async () => (await call<AdminUser[]>('admin_users')) ?? [];
export const adminPosts = async (max = 50) => (await call<AdminPost[]>('admin_posts', { max_rows: max })) ?? [];
export const adminClubs = async () => (await call<AdminClub[]>('admin_clubs')) ?? [];
export const adminLog = async () => (await call<AdminLogEntry[]>('admin_log_recent')) ?? [];

export const removePost = (id: string) => call<void>('admin_remove_post', { post: id });
export const removeClub = (id: string) => call<void>('admin_remove_club', { club: id });
export const resetProfile = (id: string) => call<void>('admin_reset_profile', { who: id });
export const suspendUser = (id: string, days: number) => call<void>('admin_suspend', { who: id, days });
export const deleteUser = (id: string) => call<void>('admin_delete_user', { who: id });

export const isSuspended = (u: Pick<AdminUser, 'banned_until'>, now = Date.now()) =>
  !!u.banned_until && new Date(u.banned_until).getTime() > now;

/** "3 days ago", "today", "never". */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 24) return `${months} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

export function matchesUser(u: AdminUser, q: string): boolean {
  const s = q.trim().toLowerCase().replace(/^@/, '');
  if (!s) return true;
  return [u.username, u.display_name, u.email].some((x) => x?.toLowerCase().includes(s));
}

export type AnnouncementTone = 'info' | 'new' | 'warning';
export interface Announcement {
  id: string;
  message: string;
  link: string | null;
  tone: AnnouncementTone;
  created_at: string;
}

/** The banner everyone sees, if there is one. Quietly none when not set up. */
export async function currentAnnouncement(): Promise<Announcement | null> {
  const { data, error } = await supabase
    .from('announcements')
    .select('id, message, link, tone, created_at')
    .eq('active', true)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  return data[0] as Announcement;
}

export const announce = (message: string, link: string, tone: AnnouncementTone) =>
  call<string>('admin_announce', { msg: message, url: link, kind: tone });
export const clearAnnouncement = () => call<void>('admin_clear_announcement');

const DISMISSED_KEY = 'stacks.announcement.dismissed';
export function dismissedAnnouncement(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}
export function dismissAnnouncement(id: string) {
  try {
    localStorage.setItem(DISMISSED_KEY, id);
  } catch {
    /* storage blocked */
  }
}

export interface ReportEntry {
  id: string;
  reason: string;
  note: string;
  by: string | null;
  at: string;
  status: 'open' | 'resolved' | 'dismissed';
}
export interface ReportedThing {
  kind: 'post' | 'profile' | 'club';
  target: string;
  owner_id: string | null;
  owner_username: string | null;
  summary: string | null;
  detail: string | null;
  still_there: boolean;
  reports: ReportEntry[];
  latest: string;
}

/** Reported posts, profiles and clubs; null when supabase/15-reports.sql hasn't been run. */
export async function adminReports(which: 'open' | 'all' = 'open'): Promise<ReportedThing[] | null> {
  try {
    return (await call<ReportedThing[]>('admin_reports', { which })) ?? [];
  } catch (e) {
    if (e instanceof AdminNotReady) return null;
    throw e;
  }
}
export const closeReports = (kind: ReportedThing['kind'], id: string, outcome: 'resolved' | 'dismissed') =>
  call<void>('admin_close_reports', { what: kind, thing: id, outcome });

export interface InviteCode {
  code: string;
  note: string;
  max_uses: number | null;
  uses: number;
  expires_at: string | null;
  active: boolean;
  created_at: string;
}
export interface SignupSettings {
  mode: 'open' | 'invite' | 'closed';
  codes: InviteCode[];
}

/** Sign-up settings; null when supabase/16-signups.sql hasn't been run. */
export async function adminSignups(): Promise<SignupSettings | null> {
  try {
    return await call<SignupSettings>('admin_signups');
  } catch (e) {
    if (e instanceof AdminNotReady) return null;
    throw e;
  }
}
export const setSignupMode = (m: SignupSettings['mode']) => call<void>('admin_set_signup_mode', { m });
export const createInvite = (note: string, maxUses: number | null, days: number | null) =>
  call<string>('admin_create_invite', { note, max_uses: maxUses, days });
export const disableInvite = (code: string) => call<void>('admin_disable_invite', { c: code });

export const inviteUsable = (c: InviteCode, now = Date.now()) =>
  c.active && (c.max_uses === null || c.uses < c.max_uses) && (!c.expires_at || new Date(c.expires_at).getTime() > now);
