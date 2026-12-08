import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, ArrowUp, ArrowDown, Eye, EyeOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { PaymentMethod } from '@/lib/types';
import { useToast } from '@/context/ToastContext';

export default function AdminPaymentMethods() {
  const [rows, setRows] = useState<PaymentMethod[]>([]);
  const [editing, setEditing] = useState<Partial<PaymentMethod> | null>(null);
  const { push } = useToast();

  const load = () =>
    supabase.from('payment_methods').select('*').order('position').then(({ data }) => setRows(data ?? []));
  useEffect(() => { load(); }, []);

  const startNew = () => setEditing({
    name: 'Telebirr',
    account_number: '',
    account_holder: '',
    instructions: '',
    is_active: true,
    position: rows.length
  });

  const save = async () => {
    if (!editing) return;
    if (!editing.name || !editing.account_number || !editing.account_holder) {
      push('Fill name, account number and holder', 'error');
      return;
    }
    if (editing.id) {
      const { error } = await supabase.from('payment_methods').update(editing).eq('id', editing.id);
      if (error) return push(error.message, 'error');
    } else {
      const { error } = await supabase.from('payment_methods').insert(editing);
      if (error) return push(error.message, 'error');
    }
    push('Saved', 'success');
    setEditing(null);
    load();
  };

  const toggle = async (r: PaymentMethod) => {
    await supabase.from('payment_methods').update({ is_active: !r.is_active }).eq('id', r.id);
    load();
  };

  const move = async (r: PaymentMethod, dir: -1 | 1) => {
    // Swap with the neighbour in sorted order, not with "position + 1": stored
    // positions can have gaps, and then the old lookup did nothing at all.
    const siblings = [...rows].sort((a, b) => a.position - b.position);
    const idx = siblings.findIndex((x) => x.id === r.id);
    const target = siblings[idx + dir];
    if (!target) return;
    await supabase.from('payment_methods').update({ position: target.position }).eq('id', r.id);
    await supabase.from('payment_methods').update({ position: r.position }).eq('id', target.id);
    load();
  };

  const del = async (r: PaymentMethod) => {
    if (!confirm(`Delete ${r.name}?`)) return;
    await supabase.from('payment_methods').delete().eq('id', r.id);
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
        Shown to buyers on the payment page. Only active methods appear at checkout.
      </p>

      {editing && (
        <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
          <p className="text-sm font-bold">{editing.id ? 'Edit' : 'New'} method</p>
          <L label="Name (e.g. Telebirr, CBE Birr)">
            <input className="inp" value={editing.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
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
            <button onClick={save} className="flex-1 h-10 rounded-xl bg-brand-600 text-white text-sm font-semibold flex items-center justify-center gap-1">
              <Save size={14} /> Save
            </button>
            <button onClick={() => setEditing(null)} className="flex-1 h-10 rounded-xl bg-ink-900/5 text-ink-900 text-sm font-semibold">
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="bg-white rounded-2xl p-3 shadow-card">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <p className="font-semibold text-sm">{r.name}</p>
                <p className="text-xs text-ink-500 font-mono truncate">{r.account_number}</p>
                <p className="text-[11px] text-ink-500 truncate">{r.account_holder}</p>
                <span className={`inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded-full font-bold ${r.is_active ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-700'}`}>
                  {r.is_active ? 'active' : 'disabled'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => move(r, -1)} className="p-1.5 rounded-lg bg-ink-900/5"><ArrowUp size={12} /></button>
                <button onClick={() => move(r, 1)} className="p-1.5 rounded-lg bg-ink-900/5"><ArrowDown size={12} /></button>
                <button onClick={() => toggle(r)} className="p-1.5 rounded-lg bg-ink-900/5">{r.is_active ? <EyeOff size={12} /> : <Eye size={12} />}</button>
                <button onClick={() => setEditing(r)} className="p-1.5 rounded-lg bg-ink-900/5 text-xs font-bold">Edit</button>
                <button onClick={() => del(r)} className="p-1.5 rounded-lg bg-red-50 text-red-600"><Trash2 size={12} /></button>
              </div>
            </div>
          </div>
        ))}
      </div>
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
