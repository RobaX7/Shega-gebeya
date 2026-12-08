import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, ArrowUp, ArrowDown, Eye, EyeOff, Loader2, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { PaymentMethod } from '@/lib/types';
import { useToast } from '@/context/ToastContext';

export default function AdminPaymentMethods() {
  const [rows, setRows] = useState<PaymentMethod[]>([]);
  const [editing, setEditing] = useState<Partial<PaymentMethod> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { push } = useToast();

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('payment_methods').select('*').order('position');
    setLoading(false);
    if (error) {
      setLoadError(error.message);
      setRows([]);
      return;
    }
    setLoadError(null);
    setRows((data as PaymentMethod[]) ?? []);
  };
  useEffect(() => { load(); }, []);

  const startNew = () => setEditing({
    name: '',
    account_number: '',
    account_holder: '',
    instructions: '',
    is_active: true,
    kind: 'telebirr',
    position: rows.reduce((max, r) => Math.max(max, r.position ?? 0), 0) + 1
  });

  const save = async () => {
    if (!editing) return;
    if (!editing.name?.trim() || !editing.account_number?.trim() || !editing.account_holder?.trim()) {
      push('Fill name, account number and holder', 'error');
      return;
    }
    // Only the editable columns: sending id/created_at back could fail on a
    // deployment whose table differs, which is what broke saving before.
    const payload = {
      name: editing.name.trim(),
      account_number: editing.account_number.trim(),
      account_holder: editing.account_holder.trim(),
      instructions: editing.instructions?.trim() || null,
      is_active: editing.is_active ?? true,
      kind: editing.kind ?? 'telebirr',
      position: Number(editing.position ?? 0)
    };
    setBusyId(editing.id ?? 'new');
    const { error } = editing.id
      ? await supabase.from('payment_methods').update(payload).eq('id', editing.id)
      : await supabase.from('payment_methods').insert(payload);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push('Saved', 'success');
    setEditing(null);
    load();
  };

  const toggle = async (r: PaymentMethod) => {
    setBusyId(r.id);
    const { error } = await supabase.from('payment_methods').update({ is_active: !r.is_active }).eq('id', r.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    load();
  };

  const move = async (r: PaymentMethod, dir: -1 | 1) => {
    // Swap with the neighbour in sorted order, not with "position + 1": stored
    // positions can have gaps, and then the old lookup did nothing at all.
    // Two writes to the swapped rows would collide if position is unique, so
    // the moved row parks on a temporary position in between.
    const siblings = [...rows].sort((a, b) => a.position - b.position);
    const idx = siblings.findIndex((x) => x.id === r.id);
    const target = siblings[idx + dir];
    if (!target) return;
    setBusyId(r.id);
    const park = -Date.now();
    const { error: e1 } = await supabase.from('payment_methods').update({ position: park }).eq('id', r.id);
    const { error: e2 } = e1 ? { error: e1 } : await supabase.from('payment_methods').update({ position: r.position }).eq('id', target.id);
    const { error: e3 } = e2 ? { error: e2 } : await supabase.from('payment_methods').update({ position: target.position }).eq('id', r.id);
    setBusyId(null);
    if (e1 || e2 || e3) return push((e1 || e2 || e3)!.message, 'error');
    load();
  };

  const del = async (r: PaymentMethod) => {
    if (!confirm(`Delete ${r.name}?`)) return;
    setBusyId(r.id);
    const { error } = await supabase.from('payment_methods').delete().eq('id', r.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push('Deleted', 'success');
    load();
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="font-bold">Payment methods</h2>
        <button
          onClick={startNew}
          className="h-9 px-3 rounded-full bg-brand-600 text-white text-xs font-semibold flex items-center gap-1"
        >
          <Plus size={14} /> New
        </button>
      </div>

      <p className="text-[11px] text-ink-500 mt-2">
        The account buyers are told to pay into for each channel (Telebirr or CBE).
        Only active rows are used; the first by position wins. Editing here changes
        what buyers see at checkout and in wallet top ups.
      </p>

      {loadError && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-red-700">
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          <div className="text-[11.5px] leading-relaxed">
            <p className="font-bold">Could not load payment methods</p>
            <p className="mt-0.5 break-all">{loadError}</p>
          </div>
        </div>
      )}

      {editing && (
        <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
          <p className="text-sm font-bold">{editing.id ? 'Edit' : 'New'} method</p>
          <L label="Name (e.g. Telebirr, CBE Birr)">
            <input className="inp" value={editing.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          </L>
          <L label="Channel (which buyer flow this pays for)">
            <select className="inp" value={editing.kind ?? 'telebirr'} onChange={(e) => setEditing({ ...editing, kind: e.target.value as 'telebirr' | 'cbe' })}>
              <option value="telebirr">Telebirr</option>
              <option value="cbe">CBE</option>
            </select>
          </L>
          <L label="Account number">
            <input className="inp font-mono" value={editing.account_number ?? ''} onChange={(e) => setEditing({ ...editing, account_number: e.target.value })} />
          </L>
          <L label="Account holder name">
            <input className="inp" value={editing.account_holder ?? ''} onChange={(e) => setEditing({ ...editing, account_holder: e.target.value })} />
          </L>
          <L label="Instructions (optional)">
            <textarea rows={2} className="inp" value={editing.instructions ?? ''} onChange={(e) => setEditing({ ...editing, instructions: e.target.value })} />
          </L>
          <div className="flex gap-2">
            <button
              onClick={save}
              disabled={busyId === (editing.id ?? 'new')}
              className="flex-1 h-10 rounded-xl bg-brand-600 text-white text-sm font-semibold flex items-center justify-center gap-1 disabled:opacity-60"
            >
              {busyId === (editing.id ?? 'new') ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
            </button>
            <button onClick={() => setEditing(null)} className="flex-1 h-10 rounded-xl bg-ink-900/5 text-ink-900 text-sm font-semibold">
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="mt-6 flex justify-center"><Loader2 className="animate-spin text-brand-600" size={20} /></div>
      ) : (
        <div className="mt-4 space-y-2">
          {rows.length === 0 && !loadError && (
            <div className="bg-white rounded-2xl p-8 text-center shadow-card">
              <p className="text-sm font-bold text-ink-700">No payment methods yet</p>
              <p className="text-[11px] text-ink-500 mt-1">Tap New to add the first account buyers pay into.</p>
            </div>
          )}
          {rows.map((r) => (
            <div key={r.id} className="bg-white rounded-2xl p-3 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{r.name} <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-ink-900/5 text-ink-600 font-bold uppercase">{r.kind}</span></p>
                  <p className="text-xs text-ink-500 font-mono truncate">{r.account_number}</p>
                  <p className="text-[11px] text-ink-500 truncate">{r.account_holder}</p>
                  <span className={`inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded-full font-bold ${r.is_active ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-700'}`}>
                    {r.is_active ? 'active' : 'disabled'}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button disabled={busyId === r.id} onClick={() => move(r, -1)} className="p-1.5 rounded-lg bg-ink-900/5"><ArrowUp size={12} /></button>
                  <button disabled={busyId === r.id} onClick={() => move(r, 1)} className="p-1.5 rounded-lg bg-ink-900/5"><ArrowDown size={12} /></button>
                  <button disabled={busyId === r.id} onClick={() => toggle(r)} className="p-1.5 rounded-lg bg-ink-900/5">{r.is_active ? <EyeOff size={12} /> : <Eye size={12} />}</button>
                  <button onClick={() => setEditing(r)} className="p-1.5 rounded-lg bg-ink-900/5 text-xs font-bold">Edit</button>
                  <button disabled={busyId === r.id} onClick={() => del(r)} className="p-1.5 rounded-lg bg-red-50 text-red-600"><Trash2 size={12} /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-ink-700 mb-1 block">{label}</span>
      {children}
    </label>
  );
}
