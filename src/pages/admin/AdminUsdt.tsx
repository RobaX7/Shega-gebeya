import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { adminReport, reportToCsv } from '@/lib/usdt';

type ReportRow = Record<string, unknown>;

export default function AdminUsdt() {
  const { push } = useToast();
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [daily, setDaily] = useState('');
  const [timeoutHours, setTimeoutHours] = useState('');
  const [expiry, setExpiry] = useState('');
  const [enabled, setEnabled] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [r, s] = await Promise.all([
      adminReport(),
      supabase.from('p2p_usdt_settings').select('*').eq('id', 'main').maybeSingle(),
    ]);
    setRows(r);
    if (s.data) {
      setMin(String(s.data.min_usdt));
      setMax(String(s.data.max_usdt));
      setDaily(String(s.data.daily_limit_usdt));
      setTimeoutHours(String(s.data.verification_timeout_hours));
      setExpiry(String(s.data.offer_expiry_hours));
      setEnabled(!!s.data.enabled);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveSettings = async () => {
    const values = [min, max, daily, timeoutHours, expiry].map(Number);
    if (values.some((v) => !Number.isFinite(v) || v <= 0)) {
      return push('Every limit must be a number above 0', 'error');
    }
    setSaving(true);
    const { error } = await supabase.from('p2p_usdt_settings').update({
      min_usdt: values[0],
      max_usdt: values[1],
      daily_limit_usdt: values[2],
      verification_timeout_hours: Math.round(values[3]),
      offer_expiry_hours: Math.round(values[4]),
      enabled,
      updated_at: new Date().toISOString(),
    }).eq('id', 'main');
    setSaving(false);
    if (error) return push(error.message, 'error');
    push('USDT settings saved', 'success');
  };

  const downloadCsv = () => {
    const csv = reportToCsv(rows);
    if (!csv) return push('There is nothing to export yet', 'error');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `melaseek-usdt-nbe-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 size={20} className="animate-spin text-brand-600" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-bold">P2P USDT</h2>
          <p className="text-[11px] text-ink-500 mt-1">
            Limits, settlements and the NBE export. MelaSeek holds no funds.
          </p>
        </div>
        <button onClick={() => void load()} className="h-9 px-3 rounded-xl bg-white shadow-sm text-[11px] font-semibold flex items-center gap-1.5">
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="bg-white rounded-2xl p-4 shadow-card">
        <p className="text-[12px] font-bold uppercase tracking-wide text-ink-600">Limits and timeout</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10.5px] font-semibold text-ink-700">Min USDT per offer</span>
            <input value={min} onChange={(e) => setMin(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-ink-900/10 px-2 text-[12px]" />
          </label>
          <label className="block">
            <span className="text-[10.5px] font-semibold text-ink-700">Max USDT per offer</span>
            <input value={max} onChange={(e) => setMax(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-ink-900/10 px-2 text-[12px]" />
          </label>
          <label className="block">
            <span className="text-[10.5px] font-semibold text-ink-700">Daily limit per user (USDT)</span>
            <input value={daily} onChange={(e) => setDaily(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-ink-900/10 px-2 text-[12px]" />
          </label>
          <label className="block">
            <span className="text-[10.5px] font-semibold text-ink-700">Verification timeout (hours)</span>
            <input value={timeoutHours} onChange={(e) => setTimeoutHours(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-ink-900/10 px-2 text-[12px]" />
          </label>
          <label className="block">
            <span className="text-[10.5px] font-semibold text-ink-700">Offer expiry (hours)</span>
            <input value={expiry} onChange={(e) => setExpiry(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-ink-900/10 px-2 text-[12px]" />
          </label>
          <label className="flex items-center gap-2 mt-4">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span className="text-[11.5px] font-semibold text-ink-700">USDT trading is open</span>
          </label>
        </div>
        <button onClick={() => void saveSettings()} disabled={saving} className="mt-3 h-10 px-4 rounded-xl bg-brand-600 text-white text-[12px] font-semibold">
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>

      <div className="bg-white rounded-2xl p-4 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] font-bold uppercase tracking-wide text-ink-600">
            Settlements ({rows.length})
          </p>
          <button onClick={downloadCsv} className="h-9 px-3 rounded-xl bg-ink-900 text-white text-[11px] font-semibold flex items-center gap-1.5">
            <Download size={13} /> Export CSV
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="mt-2 text-[12px] text-ink-500">No settlement records yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1 pr-2">Created</th>
                  <th className="py-1 pr-2">Seller</th>
                  <th className="py-1 pr-2">Buyer</th>
                  <th className="py-1 pr-2">USDT</th>
                  <th className="py-1 pr-2">ETB</th>
                  <th className="py-1 pr-2">Network</th>
                  <th className="py-1 pr-2">Status</th>
                  <th className="py-1 pr-2">Txid</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 100).map((r, i) => (
                  <tr key={String(r.offer_id ?? i)} className="border-t border-ink-900/[0.06]">
                    <td className="py-1 pr-2 whitespace-nowrap">{new Date(String(r.created_at)).toLocaleDateString()}</td>
                    <td className="py-1 pr-2">{String(r.seller_name ?? '')}</td>
                    <td className="py-1 pr-2">{String(r.buyer_name ?? '')}</td>
                    <td className="py-1 pr-2">{String(r.usdt_amount ?? '')}</td>
                    <td className="py-1 pr-2">{String(r.etb_total ?? '')}</td>
                    <td className="py-1 pr-2">{String(r.network ?? '')}</td>
                    <td className="py-1 pr-2">{String(r.status ?? '')}</td>
                    <td className="py-1 pr-2 font-mono max-w-[140px] truncate">{String(r.txid ?? '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-[10.5px] text-ink-500">
          One row per offer with its settlement, the transaction and the last audit IP and device.
        </p>
      </div>
    </div>
  );
}
