import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { Ban, BadgeCheck, MessageSquare, Loader2 } from 'lucide-react';

type AdminProfile = Profile & { is_banned?: boolean | null };

export default function AdminUsers() {
  const [rows, setRows] = useState<AdminProfile[]>([]);
  const [q, setQ] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  /** null = not checked yet, false = the verified_at column is missing. */
  const [canVerify, setCanVerify] = useState<boolean | null>(null);
  const { push } = useToast();
  const nav = useNavigate();

  const load = async () => {
    const { data, error } = await supabase
      .from('profiles').select('*')
      .order('created_at', { ascending: false }).limit(200);
    if (error) return push(error.message, 'error');
    setRows((data as AdminProfile[]) ?? []);
  };

  /** Verification needs profiles.verified_at, so check once instead of letting
   *  the button fail with a raw PostgREST error on every press. */
  const checkVerifySupport = async () => {
    const { error } = await supabase
      .from('profiles').select('id').not('verified_at', 'is', null).limit(1);
    setCanVerify(!error);
  };

  useEffect(() => { load(); checkVerifySupport(); }, []);

  /** + or − any amount, through the RPC so the wallet ledger stays correct. */
  const adjust = async (p: AdminProfile, sign: 1 | -1) => {
    const raw = (amounts[p.id] ?? '').trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value <= 0) {
      return push('Enter an amount first', 'error');
    }
    const reason = prompt(
      `${sign > 0 ? 'Add' : 'Remove'} ${birr(value)} ${sign > 0 ? 'to' : 'from'} ${p.email} — reason?`,
      sign > 0 ? 'Admin credit' : 'Admin debit'
    );
    if (reason === null) return;
    setBusyId(p.id);
    const { error } = await supabase.rpc('admin_adjust_balance', {
      p_user: p.id,
      p_amount: sign * value,
      p_reason: reason.trim() || (sign > 0 ? 'Admin credit' : 'Admin debit')
    });
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(`${sign > 0 ? 'Added' : 'Removed'} ${birr(value)}`, 'success');
    setAmounts((a) => ({ ...a, [p.id]: '' }));
    load();
  };

  /** Ban hides the account and everything they sell; unban restores both. */
  const toggleBan = async (p: AdminProfile) => {
    const banning = !p.is_banned;
    if (banning && !confirm(`Ban ${p.email}? Their products will be hidden and the account disabled.`)) return;
    setBusyId(p.id);
    const { error } = await supabase
      .from('profiles')
      .update({ is_banned: banning, is_disabled: banning })
      .eq('id', p.id);
    if (error) { setBusyId(null); return push(error.message, 'error'); }
    if (banning) {
      await supabase.from('products').update({ is_active: false, is_banned: true }).eq('seller_id', p.id);
    }
    setBusyId(null);
    push(banning ? 'User banned' : 'User unbanned', 'success');
    load();
  };

  const toggleVerified = async (p: AdminProfile) => {
    if (canVerify === false) {
      return push('Verified badges are off until the verified_at column is added (see supabase/migrations/20261208010000_profiles_verified_at.sql)', 'error');
    }
    const verifying = !p.verified_at;
    setBusyId(p.id);
    const { error } = await supabase
      .from('profiles')
      .update({ verified_at: verifying ? new Date().toISOString() : null })
      .eq('id', p.id);
    setBusyId(null);
    if (error) {
      setCanVerify(false);
      return push('Verification needs the profiles.verified_at column. Run supabase/migrations/20261208010000_profiles_verified_at.sql, then try again.', 'error');
    }
    push(verifying ? 'Verified badge on' : 'Verified badge off', 'success');
    load();
  };

  /** Opens (or reuses) a direct chat with the user and jumps into it. */
  const sendDm = async (p: AdminProfile) => {
    setBusyId(p.id);
    const { data, error } = await supabase.rpc('get_or_create_conversation', { p_seller: p.id });
    setBusyId(null);
    const res = data as { conversation_id?: string; error?: string } | null;
    if (error || res?.error) return push(error?.message || res?.error || 'Could not open the chat', 'error');
    if (res?.conversation_id) nav(`/chat/${res.conversation_id}`);
  };

  const toggleDisabled = async (p: AdminProfile) => {
    setBusyId(p.id);
    const { error } = await supabase.from('profiles').update({ is_disabled: !p.is_disabled }).eq('id', p.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(p.is_disabled ? 'Account enabled' : 'Account disabled', 'success');
    load();
  };

  const changeRole = async (p: AdminProfile) => {
    const newRole = p.role === 'admin' ? 'user' : 'admin';
    if (!confirm(`Change ${p.email} to ${newRole}?`)) return;
    setBusyId(p.id);
    const { error } = await supabase.from('profiles').update({ role: newRole }).eq('id', p.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(`Role: ${newRole}`, 'success');
    load();
  };

  const filtered = rows.filter((r) =>
    !q ||
    r.email.toLowerCase().includes(q.toLowerCase()) ||
    (r.full_name ?? '').toLowerCase().includes(q.toLowerCase())
  );

  return (
    <div>
      <h2 className="font-bold">Users</h2>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search email or name"
        className="mt-3 w-full h-10 px-3 rounded-xl border border-ink-900/10 text-sm"
      />

      {canVerify === false && (
        <p className="mt-3 text-[11px] text-amber-700 bg-amber-50 rounded-xl px-3 py-2">
          Verify is off because the database has no <code>profiles.verified_at</code> column yet. Run{' '}
          <code>supabase/migrations/20261208010000_profiles_verified_at.sql</code> in the Supabase SQL editor, then reload this page.
        </p>
      )}

      <div className="mt-4 space-y-2">
        {filtered.map((p) => {
          const busy = busyId === p.id;
          return (
            <div key={p.id} className="bg-white rounded-2xl p-3 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm truncate flex items-center gap-1">
                    {p.full_name || p.email}
                    {p.verified_at && <BadgeCheck size={13} className="text-brand-600 shrink-0" />}
                  </p>
                  <p className="text-[11px] text-ink-500 truncate">{p.email}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${p.role === 'admin' ? 'bg-brand-600 text-white' : 'bg-ink-900/10'}`}>{p.role}</span>
                    {p.is_disabled && <span className="px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">disabled</span>}
                    {p.is_banned && <span className="px-1.5 py-0.5 rounded-full bg-red-700 text-white text-[10px] font-bold">banned</span>}
                    {p.verified_at && <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">verified</span>}
                  </div>
                </div>
                <p className="font-bold text-sm shrink-0">{birr(p.balance)}</p>
              </div>

              {/* Any amount, added or taken away. */}
              <div className="mt-2 flex items-center gap-1.5">
                <input
                  inputMode="decimal"
                  value={amounts[p.id] ?? ''}
                  onChange={(e) => setAmounts((a) => ({ ...a, [p.id]: e.target.value }))}
                  placeholder="Amount (ETB)"
                  className="flex-1 h-8 px-2 rounded-lg border border-ink-900/10 text-xs"
                />
                <button
                  disabled={busy}
                  onClick={() => adjust(p, 1)}
                  className="h-8 px-2.5 rounded-lg bg-brand-600 text-white text-[11px] font-semibold disabled:opacity-60"
                >
                  Add
                </button>
                <button
                  disabled={busy}
                  onClick={() => adjust(p, -1)}
                  className="h-8 px-2.5 rounded-lg bg-red-100 text-red-700 text-[11px] font-semibold disabled:opacity-60"
                >
                  Subtract
                </button>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  disabled={busy || canVerify === false}
                  title={canVerify === false ? 'Needs the profiles.verified_at column (run the 20261208010000 migration)' : undefined}
                  onClick={() => toggleVerified(p)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 disabled:opacity-60 ${p.verified_at ? 'bg-emerald-100 text-emerald-700' : 'bg-ink-900/5'}`}
                >
                  <BadgeCheck size={11} /> {p.verified_at ? 'Unverify' : 'Verify'}
                </button>
                <button
                  disabled={busy}
                  onClick={() => sendDm(p)}
                  className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-60"
                >
                  <MessageSquare size={11} /> Message
                </button>
                <button
                  disabled={busy}
                  onClick={() => toggleBan(p)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 disabled:opacity-60 ${p.is_banned ? 'bg-red-700 text-white' : 'bg-orange-50 text-orange-700'}`}
                >
                  {busy ? <Loader2 size={11} className="animate-spin" /> : <Ban size={11} />} {p.is_banned ? 'Unban' : 'Ban'}
                </button>
                <button onClick={() => toggleDisabled(p)} disabled={busy} className="px-2 py-1 rounded-lg bg-ink-900/5 text-[11px] font-semibold disabled:opacity-60">
                  {p.is_disabled ? 'Enable' : 'Disable'}
                </button>
                <button onClick={() => changeRole(p)} disabled={busy} className="px-2 py-1 rounded-lg bg-ink-900/5 text-[11px] font-semibold disabled:opacity-60">
                  Role → {p.role === 'admin' ? 'user' : 'admin'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
