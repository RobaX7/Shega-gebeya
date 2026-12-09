import { AwsClient } from "https://esm.sh/aws4fetch@1.0.19";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function sanitizeName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const name = input.trim().replace(/^\/+/, '');
  if (!name || name.length > 400) return null;
  if (name.includes('..') || name.includes('\\') || name.includes('\0')) return null;
  if (!/^[A-Za-z0-9 ._%/@+()-]+$/.test(name)) return null;
  return name;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader) return json({ error: 'unauthenticated' }, 401);

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const supaUser = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userErr } = await supaUser.auth.getUser();
    if (userErr || !userData.user) return json({ error: 'unauthenticated' }, 401);
    const uid = userData.user.id;

    const { fileName, contentType, size, kind, fileBase64 } = await req.json();
    const name = sanitizeName(fileName);
    if (!name) return json({ error: 'invalid fileName' }, 400);

    // Image uploads are validated on the server too, so a client that skips the
    // crop screen (or a crop that failed) still cannot store a non-image or a
    // 40 MB photo.
    if (kind === 'image') {
      if (typeof contentType !== 'string' || !contentType.startsWith('image/')) {
        return json({ error: 'That file is not an image. Use JPG, PNG or WebP.' }, 400);
      }
      if (typeof size === 'number' && size > MAX_IMAGE_BYTES) {
        return json({ error: 'That image is larger than 10 MB. Choose a smaller one.' }, 413);
      }
    }

    // Every object must live inside the caller's own folder.
    const fileKey = name.startsWith(`${uid}/`)
      ? name
      : `${uid}/${name.split('/').pop()}`;

    const accountId = Deno.env.get('R2_ACCOUNT_ID')!;
    const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID')!;
    const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY')!;
    const bucketName = Deno.env.get('R2_BUCKET_NAME')!;
    const publicBase = (Deno.env.get('R2_PUBLIC_BASE_URL') ?? Deno.env.get('R2_PUBLIC_URL') ?? '')
      .trim()
      .replace(/\/+$/, '');
    const publicUrlFor = (key: string) =>
      publicBase
        ? `${publicBase}/${key.split('/').map((part) => encodeURIComponent(part)).join('/')}`
        : null;

    const r2 = new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: "s3",
      region: "auto",
    });

    const endpoint = `https://${accountId}.r2.cloudflarestorage.com/${bucketName}/${fileKey}`;

    // ---- Preferred path: the browser posts the bytes here and the function
    // writes them to R2. No bucket CORS rule is involved, so an upload can
    // never fail with the browser's bare "Failed to fetch" again.
    if (typeof fileBase64 === 'string' && fileBase64.length > 0) {
      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(atob(fileBase64), (c) => c.charCodeAt(0));
      } catch {
        return json({ error: 'That file could not be read.' }, 400);
      }
      if (kind === 'image' && bytes.byteLength > MAX_IMAGE_BYTES) {
        return json({ error: 'That image is larger than 10 MB. Choose a smaller one.' }, 413);
      }

      const put = await r2.fetch(
        new Request(endpoint, {
          method: 'PUT',
          body: bytes,
          headers: { 'Content-Type': typeof contentType === 'string' ? contentType : 'application/octet-stream' },
        })
      );

      if (!put.ok) {
        const detail = await put.text().catch(() => '');
        return json({ error: `storage ${put.status}${detail ? `: ${detail.slice(0, 200)}` : ''}` }, 502);
      }

      // Only images get a public address. A paid product file must never get
      // one: the bucket's public domain serves every key to anyone who knows it.
      const publicUrl = kind === 'image' ? publicUrlFor(fileKey) : null;

      // Prefer the permanent public URL. A signed storage-endpoint GET is only
      // for projects that have not configured R2_PUBLIC_BASE_URL yet; it must
      // never be persisted as an avatar URL.
      if (publicUrl) return json({ fileKey, publicUrl, downloadUrl: publicUrl }, 200);

      const getUrl = new URL(endpoint);
      getUrl.searchParams.set('X-Amz-Expires', '900');
      const signedGet = await r2.sign(new Request(getUrl, { method: 'GET' }), {
        aws: { signQuery: true },
      });

      return json({ fileKey, downloadUrl: signedGet.url }, 200);
    }

    // ---- Legacy path: hand back a pre-signed PUT (used by older clients that
    // upload straight to R2).
    const url = new URL(endpoint);
    url.searchParams.set('X-Amz-Expires', '900');
    const signed = await r2.sign(new Request(url, { method: 'PUT' }), {
      aws: { signQuery: true },
    });

    return json({ uploadUrl: signed.url, fileKey }, 200);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'internal' }, 400);
  }
});
