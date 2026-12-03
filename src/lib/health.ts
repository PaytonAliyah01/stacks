import { activeGoogleKey, getJson, hasBuiltInGoogleKey, jsonp, withGoogleKey } from './lookup';
import { adminDb } from './admin';

/**
 * Admin page Health tab: asks each service Stacks looks things up in for one
 * well-known item and reports whether it answered, how fast, and why not.
 */
export type HealthState = 'ok' | 'warn' | 'down';
export interface HealthResult {
  id: string;
  name: string;
  what: string;
  state: HealthState;
  ms: number;
  detail: string;
}

interface Check {
  id: string;
  name: string;
  what: string;
  run: () => Promise<{ state?: HealthState; detail: string }>;
}

const ISBN = '9780141439518'; // Pride and Prejudice, Penguin Classics
const UPC = '081227979645'; // Fleetwood Mac, Rumours

function explain(e: unknown): { state: HealthState; detail: string } {
  const err = e as Error & { detail?: string };
  const msg = `${err.message ?? ''} ${err.detail ?? ''}`.trim();
  if (/HTTP 429|quota|rate limit/i.test(msg)) return { state: 'warn', detail: `Hit its limit for now (${msg}). Lookups will work again later.` };
  if (/abort|timed out/i.test(msg)) return { state: 'down', detail: 'Didn’t answer in time.' };
  if (/HTTP 5\d\d/.test(msg)) return { state: 'down', detail: `The service is having problems (${msg}).` };
  if (/blocked|failed to fetch|network/i.test(msg)) return { state: 'down', detail: 'Couldn’t reach it. It may be down, or blocked on this network.' };
  return { state: 'down', detail: msg || 'Failed.' };
}

/** Calls one of Stacks' Edge Functions and turns "couldn't even reach it" into a clear reason. */
async function callFunction(name: string, body: Record<string, unknown>): Promise<{ data: unknown; missing?: string }> {
  const { data, error } = await adminDb().functions.invoke(name, { body });
  if (!error) return { data };
  const status = (error as { context?: { status?: number } }).context?.status;
  // A function that was never deployed gives no answer the browser may read, so supabase-js
  // reports "Failed to send a request"; a 404 means the same with an answer.
  if (status === 404 || error.name === 'FunctionsFetchError')
    return { data: null, missing: `The “${name}” Edge Function isn’t deployed in Supabase (or isn’t answering). Supabase → Edge Functions should list “${name}”.` };
  throw new Error(error.message);
}

export const CHECKS: Check[] = [
  {
    id: 'database',
    name: 'Stacks database',
    what: 'Accounts, sync, friends, feed',
    run: async () => {
      const { error } = await adminDb().rpc('is_admin');
      if (error) throw new Error(error.message);
      return { detail: 'Answering.' };
    },
  },
  {
    id: 'google',
    name: 'Google Books',
    what: 'Book details and covers when scanning',
    run: async () => {
      const data = (await getJson(withGoogleKey(`https://www.googleapis.com/books/v1/volumes?q=isbn:${ISBN}`))) as { totalItems?: number };
      let key = 'without a key (lower daily limit)';
      if (activeGoogleKey()) key = 'with the shared key';
      else if (hasBuiltInGoogleKey()) key = 'with its key refused here';
      if (!data?.totalItems) return { state: 'warn', detail: `Answered ${key}, but found nothing for a known book.` };
      return { detail: `Found a known book ${key}.` };
    },
  },
  {
    id: 'openlibrary',
    name: 'Open Library',
    what: 'Book details when Google has none; recommendations',
    run: async () => {
      const data = (await getJson(`https://openlibrary.org/search.json?isbn=${ISBN}&limit=1&fields=title`)) as { numFound?: number };
      return data?.numFound ? { detail: 'Found a known book.' } : { state: 'warn', detail: 'Answered, but found nothing for a known book.' };
    },
  },
  {
    id: 'musicbrainz',
    name: 'MusicBrainz',
    what: 'Record and CD details when scanning',
    run: async () => {
      const data = (await getJson(`https://musicbrainz.org/ws/2/release?query=barcode:${UPC}&fmt=json&limit=1`)) as { count?: number };
      return data?.count ? { detail: 'Found a known record.' } : { state: 'warn', detail: 'Answered, but found nothing for a known record.' };
    },
  },
  {
    id: 'deezer',
    name: 'Deezer',
    what: 'Record covers, new releases, music picks',
    run: async () => {
      const data = await jsonp('https://api.deezer.com/search/album?q=rumours%20fleetwood%20mac&limit=1&output=jsonp');
      if (data?.error) return { state: 'warn', detail: `Answered with an error: ${data.error.message ?? 'unknown'}.` };
      return data?.data?.length ? { detail: 'Found a known record.' } : { state: 'warn', detail: 'Answered, but found nothing for a known record.' };
    },
  },
  {
    id: 'itunes',
    name: 'Apple Music (iTunes)',
    what: 'Record details when the others have none',
    run: async () => {
      const data = await jsonp(`https://itunes.apple.com/search?term=rumours%20fleetwood%20mac&entity=album&limit=1`);
      return data?.resultCount ? { detail: 'Found a known record.' } : { state: 'warn', detail: 'Answered, but found nothing for a known record.' };
    },
  },
  {
    id: 'discogs',
    name: 'Discogs (through Stacks)',
    what: 'Pressings, prices, Discogs import',
    run: async () => {
      const { data, missing } = await callFunction('discogs', { ping: true });
      if (missing) return { state: 'down', detail: missing };
      return (data as { ready?: boolean })?.ready
        ? { detail: 'Running, with the site’s Discogs token.' }
        : { state: 'warn', detail: 'Running, but the Discogs token secret isn’t set in Supabase.' };
    },
  },
  {
    id: 'lastfm',
    name: 'Last.fm (through Stacks)',
    what: 'Scrobbling spins',
    run: async () => {
      const { data, missing } = await callFunction('lastfm', { action: 'status' });
      if (missing) return { state: 'down', detail: missing };
      return (data as { apiKey?: string })?.apiKey
        ? { detail: 'Running, with the Last.fm API key.' }
        : { state: 'warn', detail: 'Running, but the Last.fm API key secret isn’t set in Supabase.' };
    },
  },
];

export async function runCheck(c: Check): Promise<HealthResult> {
  const start = performance.now();
  let r: { state?: HealthState; detail: string };
  try {
    r = await c.run();
  } catch (e) {
    r = explain(e);
  }
  return { id: c.id, name: c.name, what: c.what, state: r.state ?? 'ok', ms: Math.round(performance.now() - start), detail: r.detail };
}

export const runAllChecks = () => Promise.all(CHECKS.map(runCheck));
