import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// TEMP DEBUG — remove after fixing
console.log('[Shega] SUPABASE URL:', url);
console.log('[Shega] SUPABASE KEY:', anon ? anon.slice(0, 20) + '...' : 'MISSING');

if (!url || !anon) {
  console.error('[Shega] Missing Supabase env vars!');
}

export const supabase = createClient(url || '', anon || '', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  global: {
    fetch: (input, init) => {
      console.log('[SB fetch]', typeof input === 'string' ? input : (input as any).url);
      return fetch(input, init).catch((e) => {
        console.error('[SB fetch FAILED]', input, e);
        throw e;
      });
    }
  }
});
