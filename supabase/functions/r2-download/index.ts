import { AwsClient } from "https://esm.sh/aws4fetch@1.0.19";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * Bucket keys are `<user-id>/<something>` or `products/...`.
 * Reject traversal and anything that is not a plain object key.
 */
function sanitizeKey(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const key = input.trim().replace(/^\/+/, '');
  if (!key || key.length > 512) return null;
  if (key.includes('..') || key.includes('\\') || key.includes('\0')) return null;
  if (!/^[A-Za-z0-9 ._%/@+()-]+$/.test(key)) return null;
  return key;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => null);
    const key = sanitizeKey(body?.fileKey);
    if (!key) return json({ error: 'invalid fileKey' }, 400);

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    // Public catalogue imagery: any visitor may see product covers. These are
    // the only keys that may get a permanent public address.
    const { data: publicThumb } = await admin
      .from('products')
      .select('id')
      .eq('thumbnail', key)
      .limit(1)
      .maybeSingle();

    let isPublicImage = !!publicThumb;
    if (!isPublicImage) {
      const { data: publicImage } = await admin
        .from('products')
        .select('id')
        .eq('image_url', key)
        .limit(1)
        .maybeSingle();
      isPublicImage = !!publicImage;
    }

    let allowed = isPublicImage;

    // Identify the caller (optional for public assets).
    let uid: string | null = null;
    const authHeader = req.headers.get('Authorization') ?? '';
    if (authHeader) {
      const supaUser = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false },
      });
      const { data } = await supaUser.auth.getUser();
      uid = data.user?.id ?? null;
    }

    if (!allowed) {
      if (!uid) return json({ error: 'unauthenticated' }, 401);

      const { data: me } = await admin.from('profiles').select('role').eq('id', uid).maybeSingle();
      allowed = me?.role === 'admin';

      if (!allowed) {
        // Avatars are shown to other signed-in users (chat, reviews, deals).
        const { data: avatarOwner } = await admin
          .from('profiles')
          .select('id')
          .eq('avatar_url', key)
          .limit(1)
          .maybeSingle();
        allowed = !!avatarOwner;
      }

      if (!allowed) {
        // Digital product files: owner/seller or a buyer with a paid order only.
        const { data: fileProduct } = await admin
          .from('products')
          .select('id, seller_id')
          .eq('file_url', key)
          .limit(1)
          .maybeSingle();

        if (fileProduct) {
          allowed = fileProduct.seller_id === uid;
          if (!allowed) {
            const { data: purchased } = await admin
              .from('order_items')
              .select('id, orders!inner(user_id, status)')
              .eq('product_id', fileProduct.id)
              .eq('orders.user_id', uid)
              .in('orders.status', ['paid', 'processing', 'completed'])
              .limit(1);
            allowed = !!purchased?.length;
          }
        }
      }

      if (!allowed) {
        // Anything else: only the uploader's own folder.
        allowed = key.startsWith(`${uid}/`);
      }
    }

    if (!allowed) return json({ error: 'forbidden' }, 403);

    const accountId = Deno.env.get('R2_ACCOUNT_ID')!;
    const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID')!;
    const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY')!;
    const bucketName = Deno.env.get('R2_BUCKET_NAME')!;
    const publicBase = (Deno.env.get('R2_PUBLIC_BASE_URL') ?? Deno.env.get('R2_PUBLIC_URL') ?? '')
      .trim()
      .replace(/\/+$/, '');

    const r2 = new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: "s3",
      region: "auto",
    });

    const endpoint = `https://${accountId}.r2.cloudflarestorage.com/${bucketName}/${key}`;

    /** A short-lived signed address. It is the only way to a paid file. */
    const signGet = async (seconds: number) => {
      const url = new URL(endpoint);
      url.searchParams.set('X-Amz-Expires', String(seconds));
      const signed = await r2.sign(new Request(url, { method: 'GET' }), {
        aws: { signQuery: true },
      });
      return signed.url;
    };

    // A download request gets the bytes themselves with a save-me filename, so
    // the browser saves the file and no storage address ever reaches the page.
    if (body?.download === true) {
      const file = await fetch(await signGet(300));
      if (!file.ok) return json({ error: `storage ${file.status}` }, 502);
      const fileName = (key.split('/').pop() || 'file').replace(/["\\]/g, '');
      return new Response(file.body, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': file.headers.get('Content-Type') ?? 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    // Covers keep the permanent public address, so cards can cache them.
    if (isPublicImage && publicBase) {
      const publicUrl = `${publicBase}/${key.split('/').map((part) => encodeURIComponent(part)).join('/')}`;
      return json({ downloadUrl: publicUrl }, 200);
    }

    return json({ downloadUrl: await signGet(600) }, 200);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'internal' }, 400);
  }
});
