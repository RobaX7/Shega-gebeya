// Automatic push notifications for app events: chat messages, new stock,
// discounts, sales and every other in-app notification.
// Called by database triggers with the shared key in the x-push-key header.
// The Firebase service account comes from the FCM_SERVICE_ACCOUNT_JSON secret.
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.19';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-push-key, authorization, apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const CHANNEL_ID = 'shega-default';
const ICON = 'ic_notification';
const COLOR = '#2FBF71';
const MAX_TOKENS = 2000;

type Input = {
  user_id?: string | null;
  broadcast?: boolean;
  title?: string;
  body?: string;
  image_url?: string | null;
  data?: Record<string, unknown>;
};

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const expected = Deno.env.get('PUSH_EVENT_SECRET');
  if (!expected || req.headers.get('x-push-key') !== expected) {
    return json({ error: 'forbidden' }, 401);
  }

  const input = (await req.json().catch(() => ({}))) as Input;
  const title = (input.title ?? '').trim().slice(0, 120);
  const body = (input.body ?? '').trim().slice(0, 500);
  if (!title) return json({ error: 'invalid_input', message: 'Missing title' }, 400);

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.data ?? {})) data[k] = String(v);

  // The phone draws the card itself, so the photo address travels in the data.
  const userId = input.user_id ?? null;
  const broadcast = !userId;
  const image = await photoUrl(input.image_url ?? null);

  let query = admin.from('push_tokens').select('token');
  if (userId) query = query.eq('user_id', userId);
  const { data: rows } = await query.limit(MAX_TOKENS);
  const tokens = ((rows ?? []) as { token: string }[]).map((r) => r.token);

  // Nothing to do for a user without a device. Do not log that.
  if (tokens.length === 0) return json({ ok: true, skipped: 'no_tokens', success_count: 0 });

  let sa: ServiceAccount;
  try {
    sa = serviceAccount();
  } catch {
    return json({ error: 'not_configured' }, 503);
  }

  let success = 0;
  let failure = 0;
  const invalid: string[] = [];

  try {
    const access = await getAccessToken(sa);
    for (let i = 0; i < tokens.length; i += 10) {
      const batch = tokens.slice(i, i + 10);
      const results = await Promise.all(
        batch.map((token) =>
          sendOne(sa, access, buildMessage(token, { title, body, image, data }))
        )
      );
      results.forEach((r, k) => {
        if (r.ok) success += 1;
        else {
          failure += 1;
          if (r.invalid) invalid.push(batch[k]);
        }
      });
    }
    if (invalid.length) await admin.from('push_tokens').delete().in('token', invalid);

    // Only real sends go in the admin history.
    if (success > 0 || failure > 0) {
      await admin.from('push_notification_log').insert({
        title,
        body,
        image_url: image,
        data,
        target: userId ? 'users' : 'all',
        topic: userId ? null : 'all',
        user_ids: userId ? [userId] : null,
        token_count: tokens.length,
        success_count: success,
        failure_count: failure,
        status: success > 0 ? 'sent' : 'failed',
        sent_by: null
      });
    }

    return json({ ok: true, success_count: success, failure_count: failure });
  } catch (e) {
    return json({ error: 'server_error', message: shortError(e) }, 500);
  }
});

function buildMessage(
  token: string,
  msg: { title: string; body: string; image: string | null; data: Record<string, string> }
) {
  // Data-only, so the app's own service draws the card: round sender photo,
  // sender name, message, time. Without the photo it is the app icon.
  return {
    message: {
      token,
      data: {
        title: msg.title,
        body: msg.body,
        ...(msg.image ? { image: msg.image } : {}),
        ...msg.data
      },
      // No "notification" object at all. If it is here, the Firebase SDK
      // draws its own card (app name only) and hides the app's card.
      android: {
        priority: 'HIGH',
        ttl: '3600s'
      }
    }
  };
}

/**
 * Turns an avatar value (full address or storage key) into an address the
 * phone can download now. Keys get a 15 minute signed address from R2.
 * Any problem returns null and the card simply uses the app icon.
 */
async function photoUrl(raw: string | null): Promise<string | null> {
  const value = (raw ?? '').trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;

  const accountId = Deno.env.get('R2_ACCOUNT_ID');
  const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID');
  const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY');
  const bucket = Deno.env.get('R2_BUCKET_NAME');
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;

  try {
    const key = value.replace(/^\/+/, '');
    const r2 = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
    const url = new URL(
      `https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key}`
    );
    url.searchParams.set('X-Amz-Expires', '900');
    const signed = await r2.sign(new Request(url, { method: 'GET' }), {
      aws: { signQuery: true }
    });
    return signed.url;
  } catch {
    return null;
  }
}

async function sendOne(
  sa: ServiceAccount,
  access: string,
  payload: unknown
): Promise<{ ok: boolean; error?: string; invalid?: boolean }> {
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }
  );
  if (res.ok) return { ok: true };
  const text = await res.text();
  const code = /"errorCode"\s*:\s*"([A-Z_]+)"/.exec(text)?.[1];
  const invalid = code === 'UNREGISTERED' || code === 'NOT_FOUND' || code === 'INVALID_ARGUMENT';
  return { ok: false, error: code ?? text.slice(0, 300), invalid };
}

function serviceAccount(): ServiceAccount {
  const raw = Deno.env.get('FCM_SERVICE_ACCOUNT_JSON');
  if (!raw) throw new Error('missing secret');
  const sa = JSON.parse(raw) as ServiceAccount;
  if (!sa.project_id || !sa.client_email || !sa.private_key) throw new Error('bad secret');
  return sa;
}

let cached: { token: string; expires: number } | null = null;

async function getAccessToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;

  const enc = new TextEncoder();
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = b64url(
    enc.encode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600
      })
    )
  );
  const unsigned = `${header}.${claims}`;
  const der = Uint8Array.from(
    atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')),
    (c) => c.charCodeAt(0)
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));
  const jwt = `${unsigned}.${b64url(new Uint8Array(sig))}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`token_request_failed: ${data?.error ?? res.status}`);
  cached = { token: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cached.token;
}

function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function shortError(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 300);
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
}
