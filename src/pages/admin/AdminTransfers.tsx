import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { resolveMediaUrl } from '@/lib/media';
import {
  assetOption, STATUS_COPY, METHOD_HELP, domainChallenge, deadlineText, type TransferRow,
} from '@/lib/transfer';
import {
  Loader2, ShieldAlert, ShieldCheck, MessageCircle, Inbox, CheckCircle2, RotateCcw, Link2, FileImage,
} from 'lucide-react';

interface DealRow {
  id: string;
  title: string | null;
  amount: number;
  status: string;
  conversation_id: string | null;
  buyer_id: string;
  seller_id: string;
  created_at: string | null;
}

type Decision = 'verify_ownership' | 'verify_transfer' | 'reject_transfer' | 'release' | 'refund';

interface Row extends TransferRow {
  deal: DealRow | null;
}

const NEEDS_REVIEW = ['held', 'transfer_pending', 'ownership_pending', 'disputed', 'release_due'];

export default function AdminTransfers() {
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [proofUrl, setProofUrl] = useState<Record<string, string | null>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>('verify_transfer');
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: transferRows, error } = await supabase
      .from('transfer_offers')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) { push(error.message, 'error'); setLoading(false); return; }

    const list = (transferRows as TransferRow[]) ?? [];
    if (list.length === 0) { setRows([]); setLoading(false); return; }

    const { data: dealRows } = await supabase
      .from('deals')
      .select('id,title,amount,status,conversation_id,buyer_id,seller_id,created_at')
      .in('id', list.map((t) => t.deal_id));
    const deals = new Map(((dealRows as DealRow[]) ?? []).map((d) => [d.id, d]));

    setRows(list.map((t) => ({ ...t, deal: deals.get(t.deal_id) ?? null })));

    // Screenshot proofs are stored as R2 keys; sign the ones that need it.
    const signed: Record<string, string | null> = {};
    await Promise.all(list.map(async (t) => {
      if (t.proof_url) signed[t.id] = await resolveMediaUrl(t.proof_url);
    }));
    setProofUrl(signed);

    setLoading(false);
  }, [push]);

  useEffect(() => { load(); }, [load]);

  const resolve = async (row: Row) => {
    if (!row.deal) { push('The deal is missing', 'error'); return; }
    const trimmed = note.trim();
    if (trimmed.length < 5) { push('Add a short note with the decision', 'error'); return; }
    if (!window.confirm(`Transfer: ${row.asset_ref}\nDecision: ${decision}\n\nThis is recorded in the audit log. Continue?`)) return;

    setBusyId(row.id);
    const { data, error } = await supabase.rpc('admin_resolve_transfer', {
      p_deal: row.deal.id,
      p_decision: decision,
      p_note: trimmed,
    });
    setBusyId(null);
    if (error) { push(error.message, 'error'); return; }
    const res = data as { error?: string; message?: string } | null;
    if (res?.error) { push(res.error, 'error'); return; }
    push(res?.message || 'Saved', 'success');
    setOpenId(null);
    setNote('');
    await load();
  };

  if (loading) {
    return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-accent" size={28} /></div>;
  }

  if (rows.length === 0) {
    return (
      <div className="bg-surface rounded-2xl p-10 text-center ring-1 ring-hairline/10">
        <Inbox size={44} className="mx-auto text-faint mb-3" />
        <h3 className="text-[16px] font-bold text-fg">No verified transfers yet</h3>
        <p className="text-[13px] text-muted mt-1">Offers sent as verified transfers appear here.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <ShieldCheck size={16} className="text-accent" />
        <h2 className="text-[15px] font-bold text-fg">Verified transfers</h2>
        <span className="ml-auto text-[11px] font-bold text-muted">
          {rows.filter((r) => NEEDS_REVIEW.includes(r.status)).length} need a look
        </span>
      </div>

      {rows.map((row) => {
        const asset = assetOption(row.asset_type);
        const isOpen = openId === row.id;
        const busy = busyId === row.id;
        const wait =
          row.status === 'review_window' ? row.review_deadline
            : row.status === 'release_due' ? row.release_due_at
              : row.status === 'transfer_pending' ? row.transfer_deadline
                : row.ownership_verified_at ? null : row.ownership_deadline;

        return (
          <div key={row.id} className="bg-surface rounded-2xl ring-1 ring-hairline/10 overflow-hidden">
            <div className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-fg truncate">
                    {row.asset_type === 'other' ? (row.asset_label || 'Custom asset') : asset.label}
                  </p>
                  <p className="text-[11px] text-muted truncate">{row.asset_ref}</p>
                  <p className="text-[11px] text-muted mt-0.5">
                    {row.deal?.title || 'Deal'} · {row.deal ? birr(Number(row.deal.amount)) : '—'}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[11px] font-bold text-accent">{STATUS_COPY[row.status] ?? row.status}</p>
                  {row.risk === 'high' && (
                    <p className="text-[9.5px] font-extrabold uppercase text-danger mt-1 flex items-center justify-end gap-1">
                      <ShieldAlert size={10} /> High risk
                    </p>
                  )}
                  {wait && <p className="text-[10px] text-muted mt-1">{deadlineText(wait)}</p>}
                </div>
              </div>

              <p className="mt-2 text-[10.5px] text-muted leading-relaxed">{METHOD_HELP[row.method]}</p>

              <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                <div className="bg-surface2 rounded-xl p-2">
                  <p className="text-[9.5px] font-bold uppercase text-muted">Ownership</p>
                  <p className="font-semibold text-fg">{row.ownership_verified_at ? 'Proven' : 'Not proven'}</p>
                </div>
                <div className="bg-surface2 rounded-xl p-2">
                  <p className="text-[9.5px] font-bold uppercase text-muted">Hand-over check</p>
                  <p className="font-semibold text-fg">{row.transfer_verified_at ? 'Passed' : 'Not yet'}</p>
                </div>
              </div>

              {row.proof_note && (
                <div className="mt-2 bg-surface2 rounded-xl p-2.5">
                  <p className="text-[9.5px] font-bold uppercase text-muted">Seller's proof</p>
                  <p className="text-[11.5px] text-fg whitespace-pre-wrap break-words">{row.proof_note}</p>
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {row.proof_url && (
                  proofUrl[row.id]
                    ? <a href={proofUrl[row.id]!} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-accent flex items-center gap-1">
                        <FileImage size={12} /> Proof screenshot
                      </a>
                    : <span className="text-[11px] text-muted flex items-center gap-1"><FileImage size={12} /> Proof file</span>
                )}
                {row.method === 'domain' && (
                  <span className="text-[10px] text-muted flex items-center gap-1">
                    <Link2 size={11} /> TXT: {domainChallenge(row.deal_id)}
                  </span>
                )}
                {row.deal?.conversation_id && (
                  <Link to={`/chat/${row.deal.conversation_id}`} className="text-[11px] font-bold text-accent flex items-center gap-1">
                    <MessageCircle size={12} /> Chat
                  </Link>
                )}
              </div>

              {row.last_check?.reason && (
                <p className="mt-2 text-[11px] text-muted leading-relaxed">Last check: {row.last_check.reason}</p>
              )}
              {row.admin_note && (
                <p className="mt-1 text-[11px] text-fg leading-relaxed">Admin note: {row.admin_note}</p>
              )}
            </div>

            {isOpen ? (
              <div className="border-t border-hairline/10 p-4 space-y-3 bg-surface2/50">
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ['verify_ownership', 'Confirm ownership'],
                    ['verify_transfer', 'Confirm transfer'],
                    ['reject_transfer', 'Not verified'],
                    ['release', 'Pay seller'],
                    ['refund', 'Refund buyer'],
                  ] as Array<[Decision, string]>).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDecision(key)}
                      className={`h-10 rounded-xl text-[11.5px] font-bold border transition ${
                        decision === key ? 'bg-surface border-accent text-accent' : 'bg-surface/60 border-hairline/10 text-muted'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-[10.5px] text-muted leading-relaxed">
                  Only a person can pay an unverified transfer. The decision, your account and the note go into the audit log.
                </p>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  placeholder="Why did you decide this?"
                  className="w-full p-2.5 rounded-xl bg-surface border border-hairline/10 outline-none focus:border-accent text-[13px] resize-none"
                />
                <div className="flex gap-2">
                  <button onClick={() => setOpenId(null)} disabled={busy} className="flex-1 h-10 rounded-xl text-[12.5px] font-bold bg-surface text-muted border border-hairline/10">
                    Cancel
                  </button>
                  <button
                    onClick={() => resolve(row)}
                    disabled={busy}
                    className="flex-1 h-10 rounded-xl text-[12.5px] font-bold bg-solid text-onbrand flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={14} className="animate-spin" /> : decision === 'refund' ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}
                    Apply
                  </button>
                </div>
              </div>
            ) : (
              <div className="border-t border-hairline/10 p-3">
                <button
                  onClick={() => { setOpenId(row.id); setNote(''); }}
                  className="w-full h-10 rounded-xl bg-accent/12 text-accent text-[12.5px] font-bold"
                >
                  Review
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
