// Send a real push notification with the Firebase Cloud Messaging HTTP v1 API.
// Admin only. The service account comes from the function secret
// FCM_SERVICE_ACCOUNT_JSON and is never written to the database or the response.
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const CHANNEL_ID = 'shega-default';
const ICON = 'ic_notification';
const COLOR = '#2FBF71';
const MAX_TOKENS = 500;
const RATE_LIMIT_PER_MINUTE = 20;

type Target = 'all' | 'topic' | 'users';

type Input = {
  title?: string;
  body?: string;
  image_url?: string | null;
  data?: Record<string, unknown>;
  target?: Target;
  topic?: string;
  user_ids?: string[];
};

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'unauthenticated' }, 401);

  const supaUser = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: auth } } }
  );
  const { data: userData } = await supaUser.auth.getUser();
  const user = userData?.user;
  if (!user) return json({ error: 'unauthenticated' }, 401);

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const { data: profile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();
  if (profile?.role !== 'admin') return json({ error: 'forbidden' }, 403);

  // Per-admin rate limit: count the sends of the last minute.
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await admin
    .from('push_notification_log')
    .select('id', { count: 'exact', head: true })
    .eq('sent_by', user.id)
    .gte('sent_at', since);
  if ((count ?? 0) >= RATE_LIMIT_PER_MINUTE) {
    return json({ error: 'rate_limited', message: 'Too many sends. Wait a minute.' }, 429);
  }

  const input = (await req.json().catch(() => ({}))) as Input;
  const problem = validate(input);
  if (problem) return json({ error: 'invalid_input', message: problem }, 400);

  const title = input.title!.trim();
  const body = (input.body ?? '').trim();
  const imageUrl = input.image_url?.trim() || null;
  const target: Target = input.target ?? 'all';
  const topic = target === 'topic' ? (input.topic ?? 'all').trim() : target === 'all' ? 'all' : null;
  const userIds = target === 'users' ? [...new Set(input.user_ids ?? [])] : [];
  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.data ?? {})) data[k] = String(v);

  let sa: ServiceAccount;
  try {
    sa = serviceAccount();
  } catch {
    return json(
      { error: 'not_configured', message: 'Set the FCM_SERVICE_ACCOUNT_JSON secret first.' },
      503
    );
  }

  // "All users" goes to every stored device token, not only to the topic, so
  // the phones that did not join the topic still get the message.
  let tokens: string[] = [];
  let topicOnly: string | null = null;
  if (target === 'users') {
    const { data: rows } = await admin
      .from('push_tokens')
      .select('token, user_id')
      .in('user_id', userIds);
    tokens = ((rows ?? []) as { token: string }[]).map((r) => r.token).slice(0, MAX_TOKENS);
  } else if (target === 'all') {
    const { data: rows } = await admin
      .from('push_tokens')
      .select('token')
      .order('last_seen_at', { ascending: false })
      .limit(MAX_TOKENS);
    tokens = ((rows ?? []) as { token: string }[]).map((r) => r.token);
  } else {
    topicOnly = topic;
  }

  const logBase = {
    title,
    body,
    image_url: imageUrl,
    data,
    target,
    topic,
    user_ids: userIds.length ? userIds : null,
    sent_by: user.id
  };

  let success = 0;
  let failure = 0;
  let invalidRemoved = 0;
  const invalidTokens: string[] = [];

  try {
    const access = await getAccessToken(sa);

    if (topicOnly) {
      const result = await sendOne(sa, access, buildMessage({ topic: topicOnly }, { title, body, imageUrl, data }));
      if (result.ok) success = 1;
      else failure = 1;
      if (!result.ok) {
        await log(admin, { ...logBase, token_count: 0, success_count: 0, failure_count: 1, status: 'failed', error: result.error });
        return json({ error: 'send_failed', message: result.error }, 502);
      }
    } else {
      if (tokens.length === 0) {
        await log(admin, { ...logBase, token_count: 0, success_count: 0, failure_count: 0, status: 'no_tokens' });
        return json(
          {
            error: 'no_tokens',
            message:
              target === 'all'
                ? 'No phone is registered for push yet. Open the app on a phone first.'
                : 'No device tokens for this user.'
          },
          400
        );
      }
      for (let i = 0; i < tokens.length; i += 10) {
        const batch = tokens.slice(i, i + 10);
        const results = await Promise.all(
          batch.map((token) =>
            sendOne(sa, access, buildMessage({ token }, { title, body, imageUrl, data }))
          )
        );
        results.forEach((r, k) => {
          if (r.ok) success += 1;
          else {
            failure += 1;
            if (r.invalid) invalidTokens.push(batch[k]);
          }
        });
      }
      if (invalidTokens.length) {
        await admin.from('push_tokens').delete().in('token', invalidTokens);
        invalidRemoved = invalidTokens.length;
      }
    }

    const id = await log(admin, {
      ...logBase,
      token_count: tokens.length,
      success_count: success,
      failure_count: failure,
      status: failure && !success ? 'failed' : 'sent'
    });

    return json({ ok: true, id, target, topic, success_count: success, failure_count: failure, tokens: tokens.length, invalid_removed: invalidRemoved });
  } catch (e) {
    await log(admin, {
      ...logBase,
      token_count: tokens.length,
      success_count: success,
      failure_count: failure || 1,
      status: 'failed',
      error: shortError(e)
    });
    return json({ error: 'server_error', message: shortError(e) }, 500);
  }
});

function validate(input: Input): string | null {
  const title = (input.title ?? '').trim();
  if (title.length < 1) return 'Add a title.';
  if (title.length > 120) return 'Title is longer than 120 characters.';
  if ((input.body ?? '').length > 500) return 'Message is longer than 500 characters.';
  if (input.image_url && input.image_url.trim() && !/^https?:\/\//i.test(input.image_url.trim())) {
    return 'Image URL must start with http:// or https://';
  }
  const target = input.target ?? 'all';
  if (!['all', 'topic', 'users'].includes(target)) return 'Pick a valid target.';
  if (target === 'topic') {
    const topic = (input.topic ?? '').trim();
    if (!/^[a-zA-Z0-9-_.~%]+$/.test(topic)) return 'Topic may only contain letters, numbers, - _ . ~ %';
  }
  if (target === 'users') {
    const ids = input.user_ids ?? [];
    if (ids.length === 0) return 'Add at least one user id.';
    if (ids.length > 200) return 'Too many user ids in one send.';
    if (ids.some((id) => !/^[0-9a-fA-F-]{36}$/.test(id))) return 'A user id is not a valid uuid.';
  }
  const entries = Object.entries(input.data ?? {});
  if (entries.length > 20) return 'Too many data keys. The limit is 20.';
  for (const [k, v] of entries) {
    if (!k || k.length > 64) return 'A data key is empty or longer than 64 characters.';
    if (String(v).length > 500) return 'A data value is longer than 500 characters.';
  }
  return null;
}

function buildMessage(
  addr: { token?: string; topic?: string },
  msg: { title: string; body: string; imageUrl: string | null; data: Record<string, string> }
) {
  return {
    message: {
      ...(addr.token ? { token: addr.token } : { topic: addr.topic }),
      notification: {
        title: msg.title,
        body: msg.body,
        ...(msg.imageUrl ? { image: msg.imageUrl } : {})
      },
      data: msg.data,
      android: {
        priority: 'HIGH',
        notification: {
          channel_id: CHANNEL_ID,
          icon: ICON,
          color: COLOR,
          sound: 'default',
          default_sound: true,
          default_vibrate_timings: true,
          notification_priority: 'PRIORITY_HIGH',
          visibility: 'PUBLIC'
        }
      }
    }
  };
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
  return { ok: false, error: code ? `${code}` : text.slice(0, 300), invalid };
}

function serviceAccount(): ServiceAccount {
  const raw = Deno.env.get('FCM_SERVICE_ACCOUNT_JSON');
  if (!raw) throw new Error('missing secret');
  const sa = JSON.parse(raw) as ServiceAccount;
  if (!sa.project_id || !sa.client_email || !sa.private_key) throw new Error('bad secret');
  return sa;
}

let cached: { token: string; expires: number } | null = null;

/** OAuth2 access token for FCM, signed with the service account key. */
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
  if (!res.ok || !data.access_token) {
    throw new Error(`token_request_failed: ${data?.error ?? res.status}`);
  }
  cached = { token: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cached.token;
}

function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function log(admin: ReturnType<typeof createClient>, row: Record<string, unknown>) {
  const { data } = await admin.from('push_notification_log').insert(row).select('id').maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

function shortError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  // Never echo the key: the JSON is never put in an error path.
  return msg.slice(0, 300);
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
}
