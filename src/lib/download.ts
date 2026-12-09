import { supabase } from '@/lib/supabase';
import { fileKeyFrom } from '@/lib/media';

const FUNCTIONS_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/r2-download`;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

/**
 * Save a paid product file.
 *
 * The function sends the bytes with `Content-Disposition: attachment`, so the
 * browser saves the file at once. The storage address never reaches the page,
 * and nothing opens in a new tab.
 */
export async function downloadProductFile(stored: string | null, fileName?: string) {
  const fileKey = fileKeyFrom(stored);
  if (!fileKey) throw new Error('Failed to get file.');

  const { data: { session } } = await supabase.auth.getSession();

  const res = await fetch(FUNCTIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify({ fileKey, download: true }),
  });

  // The function must send the bytes. A JSON answer means the file was refused
  // or the function is an older version, so never save that as a file.
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || type.includes('application/json')) throw new Error('Failed to get file.');

  const blob = await res.blob();
  const base = (fileName || fileKey.split('/').pop() || 'file').trim();
  const name = fileName ? `${base}.${extensionOf(fileKey)}` : base;

  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

function extensionOf(key: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(key);
  return match ? match[1].toLowerCase() : 'bin';
}
