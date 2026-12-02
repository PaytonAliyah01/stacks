import { supabase } from './cloud';

/** Reporting a post, profile or club to whoever runs Stacks (supabase/15-reports.sql). */
export type ReportKind = 'post' | 'profile' | 'club';
export type ReportReason = 'spam' | 'hurtful' | 'inappropriate' | 'other';

export const REASONS: { v: ReportReason; label: string }[] = [
  { v: 'hurtful', label: 'Rude, hurtful or bullying' },
  { v: 'inappropriate', label: 'Inappropriate or offensive' },
  { v: 'spam', label: 'Spam or advertising' },
  { v: 'other', label: 'Something else' },
];
export const reasonLabel = (r: string) => REASONS.find((x) => x.v === r)?.label ?? r;

export async function reportItem(kind: ReportKind, id: string, reason: ReportReason, note: string) {
  const { error } = await supabase.rpc('report_item', { what: kind, thing: id, why: reason, details: note.trim() });
  if (!error) return;
  if (error.code === 'PGRST202' || /schema cache|does not exist/i.test(error.message)) throw new Error('Reporting isn’t set up yet. Try again later.');
  throw new Error(error.message);
}
