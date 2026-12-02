import { supabase } from './cloud';

/** Who can make an account (supabase/16-signups.sql). Open when that isn't set up. */
export type SignupMode = 'open' | 'invite' | 'closed';

export async function signupMode(): Promise<SignupMode> {
  const { data, error } = await supabase.rpc('signup_mode');
  if (error || (data !== 'invite' && data !== 'closed')) return 'open';
  return data;
}

export async function inviteWorks(code: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('check_invite', { c: code.trim() });
  if (error) throw new Error('Couldn’t check the invite code. Try again.');
  return data === true;
}

/** A code from a link like …/stacks/?invite=ABCD2345 */
export function inviteFromUrl(): string {
  try {
    return new URLSearchParams(location.search).get('invite')?.toUpperCase() ?? '';
  } catch {
    return '';
  }
}
