import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';

export default function AdminUsers() {
  const [rows, setRows] = useState<Profile[]>([]);
  const [q, setQ] = useState('');
  const { push } = useToast();
  const load = async () => { const { data } = await supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(200); setRows(data ?? []); };
  useEffect(() => { load(); }, []);

  const adjust = async (p: Profile, delta: number) => {
    const reason = prompt(`Adjust ${p.email} by ${delta > 0 ? '+' : ''}${delta} ETB — reason?`);
    if (!reason) return;
    const { error } = await supabase.rpc('admin_adjust_balance', { p_user: p.id, p_amount: delta, p_reason: reason });
    if (error) return push(error.message, 'error');
    push('Balance adjusted', 'success'); load();
  };
  const toggleDisabled = async (p: Profile) => {
    const { error } = await supabase.from('profiles').update({ is_disabled: !p.is_disabled }).eq('id', p.id);
    if (error) return push(error.message, 'error');
    push(p.is_disabled ? 'Account enabled' : 'Account disabled', 'success');
    load();
  };
  const changeRole = async (p: Profile) => {
    const newRole = p.role === 'admin' ? 'user' : 'admin';
    if (!confirm(`Change ${p.email} to ${newRole}?`)) return;
    const { error } = await supabase.from('profiles').update({ role: newRole }).eq('id', p.id);
    if (error) return push(error.message, 'error');
    push(`Role: ${newRole}`, 'success');
    load();
  };

  const filtered = rows.filter((r) => !q || r.email.toLowerCase().includes(q.toLowerCase()) || (r.full_name ?? '').toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <h2 className="font-bold">Users</h2>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email or name" className="mt-3 w-full h-10 px-3 rounded-xl border border-ink-900/10 text-sm" />
      <div className="mt-4 space-y-2">
        {filtered.map((p) => (
          <div key={p.id} className="bg-white rounded-2xl p-3 shadow-card">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <p className="font-semibold text-sm truncate">{p.full_name || p.email}</p>
                <p className="text-[11px] text-ink-500 truncate">{p.email}</p>
                <p className="text-[11px] mt-0.5">
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${p.role === 'admin' ? 'bg-brand-600 text-white' : 'bg-ink-900/10'}`}>{p.role}</span>
                  {p.is_disabled && <span className="ml-2 px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">disabled</span>}
                </p>
              </div>
              <p className="font-bold text-sm">{birr(p.balance)}</p>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button onClick={() => adjust(p, 50)} className="px-2 py-1 rounded-lg bg-brand-600 text-white text-[11px] font-semibold">+50</button>
              <button onClick={() => adjust(p, 100)} className="px-2 py-1 rounded-lg bg-brand-600 text-white text-[11px] font-semibold">+100</button>
              <button onClick={() => adjust(p, -50)} className="px-2 py-1 rounded-lg bg-red-100 text-red-700 text-[11px] font-semibold">-50</button>
              <button onClick={() => toggleDisabled(p)} className="px-2 py-1 rounded-lg bg-ink-900/5 text-[11px] font-semibold">{p.is_disabled ? 'Enable' : 'Disable'}</button>
              <button onClick={() => changeRole(p)} className="px-2 py-1 rounded-lg bg-ink-900/5 text-[11px] font-semibold">Role → {p.role === 'admin' ? 'user' : 'admin'}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
