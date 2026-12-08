import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!url || !anon) {
  console.error('[Shega] Missing Supabase env vars!');
}

export const supabase = createClient(url || '', anon || '', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // The Google button sends the browser to Google and back to this app with
    // the session in the URL (#access_token=...). If this is false the client
    // never reads that return URL, so the user comes back signed out.
    detectSessionInUrl: true,
    flowType: 'implicit'
  },
  global: {
    fetch: (input, init) => fetch(input, init)
  }
});
