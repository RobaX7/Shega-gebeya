import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Package, ExternalLink, Copy, Check, Calendar, Clock,
  Shield, LifeBuoy, ChevronRight, Loader2, Eye, X, Gamepad2, XCircle
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import Header from '@/components/Header';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';

export default function MyProducts() {
  const { user } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailsModal, setDetailsModal] = useState<any | null>(null);
  const [unlockedId, setUnlockedId] = useState<string | null>(null);
  const [pinPrompt, setPinPrompt] = useState<any | null>(null);
  const [pin, setPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  // Pass silent=true to fetch in background without showing the loading screen
  const load = useCallback(async (silent = false) => {
    if (!user) return;
    if (!silent) setLoading(true);
    
    const { data, error } = await supabase
      .from('my_products')
      .select('*')
      .order('order_created_at', { ascending: false });
      
    if (!error && data) setRows(data);
    if (!silent) setLoading(false);
  }, [user]);

  // Initial load
  useEffect(() => {
    load();
  }, [load]);

  // Realtime listener
  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel('my-products-live')
      // Listen to order_items changes (e.g. Nexus webhook updating status)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'order_items' },
        () => load(true) // Silent refresh
      )
      // Listen to orders changes (e.g. order marked as completed)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `user_id=eq.${user.id}` },
        () => load(true) // Silent refresh
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, load]);

  const handleSeeDetails = (r: any) => {
    if (unlockedId === r.id) {
      setDetailsModal(r);
      return;
    }
    setPinPrompt(r);
    setPin('');
  };

  const verifyPin = async () => {
    if (!pin) return;
    setPinBusy(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: user?.email || '',
      password: pin
    });
    setPinBusy(false);
    if (error) return push('Incorrect password', 'error');
    
    setUnlockedId(pinPrompt.id);
    setDetailsModal(pinPrompt);
    setPinPrompt(null);
    setPin('');
    push('Unlocked', 'success');
  };

  const support = async (r: any) => {
    const template = `Hi Shega Gebeya support,\n\nOrder ID: #${r.order_id.slice(0, 8)}\nProduct: ${r.product_name}\n\nIssue: `;
    try {
      await navigator.clipboard.writeText(template);
      push('Order info copied', 'success');
    } catch {}
    setTimeout(() => window.open('https://t.me/Shegagebeyasupport', '_blank'), 300);
  };

  return (
    <>
      <Header />
      <div className="px-4 pb-24 lg:max-w-5xl lg:mx-auto">
        <h1 className="text-xl font-bold pt-2 lg:text-[28px]">My products</h1>

        {!loading && rows.length > 0 && (
          <div className="hidden lg:grid grid-cols-4 gap-4 mt-4">
            {[
              { label: 'Purchases', value: String(rows.length), tint: 'bg-white border-ink-900/[0.06] text-ink-900' },
              { label: 'Total spent', value: birr(rows.reduce((a, r) => a + Number(r.amount_paid) * r.quantity, 0)), tint: 'bg-white border-ink-900/[0.06] text-ink-900' },
              { label: 'Processing', value: String(rows.filter((r) => r.item_status === 'pending' || r.nexus_status === 'pending').length), tint: 'bg-white border-ink-900/[0.06] text-ink-900' },
              { label: 'Refunded', value: String(rows.filter((r) => r.item_status === 'refunded').length), tint: 'bg-white border-ink-900/[0.06] text-ink-900' }
            ].map((t) => (
              <div key={t.label} className={`rounded-2xl border p-5 ${t.tint}`}>
                <p className="text-[12px] font-semibold text-ink-400">{t.label}</p>
                <p className="text-[24px] font-bold tracking-tight mt-1 tabular-nums">{t.value}</p>
              </div>
            ))}
          </div>
        )}

        {loading ? (
          <p className="mt-6 text-sm text-ink-500">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto">
              <Package size={26} className="text-ink-500" />
            </div>
            <p className="mt-4 font-semibold">Nothing here yet</p>
            <p className="text-xs text-ink-500 mt-1">Purchases appear here after payment is confirmed.</p>
          </div>
        ) : (
          <div className="mt-4 space-y-3 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0 lg:items-stretch">
            {rows.map((r) => {
              const isTvr = !!r.toolverio_order_code;
              const isNexus = !!r.nexus_order_id;
              
              let isPending = false;
              if (isTvr) isPending = !r.toolverio_order_code;
              else if (isNexus) isPending = r.nexus_status === 'pending';
              else isPending = r.item_status === 'pending';

              const isFailed = r.item_status === 'refunded';

              const nexusCdKeys = r.nexus_delivery_data?.cdKeys;
              const hasNexusKeys = isNexus && Array.isArray(nexusCdKeys) && nexusCdKeys.length > 0;

              return (
                <div key={r.id} className="bg-white rounded-2xl shadow-card overflow-hidden lg:flex lg:flex-col lg:border lg:border-ink-900/[0.06] lg:hover:shadow-apple-lg transition">
                  <div className="p-4 flex items-start gap-3">
                    <div className="w-14 h-14 lg:w-16 lg:h-16 rounded-xl bg-ink-900/5 overflow-hidden shrink-0">
                      {r.product_thumbnail ? <img src={r.product_thumbnail} alt="" className="w-full h-full object-cover" /> : <Package size={20} className="text-ink-300 m-auto mt-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-bold line-clamp-2 ${isFailed ? 'text-ink-400 line-through' : 'text-ink-900'}`}>{r.product_name}</p>
                      <div className="mt-1 flex items-center gap-3 text-[11px] text-ink-500">
                        <span className="flex items-center gap-1"><Calendar size={11} /> {formatDate(r.paid_at || r.order_created_at)}</span>
                        {r.quantity > 1 && <span>×{r.quantity}</span>}
                      </div>
                      <p className="mt-1 text-xs"><span className="text-ink-500">Paid: </span><span className="font-bold text-brand-700">{birr(Number(r.amount_paid) * r.quantity)}</span></p>
                    </div>
                  </div>

                  {isFailed ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-red-50 border border-red-200">
                      <XCircle size={14} className="text-red-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[11px] font-bold text-red-900">Failed & Refunded</p>
                        <p className="text-[11px] text-red-800 mt-0.5">The game rejected this order. Your money was refunded to your wallet.</p>
                      </div>
                    </div>
                  ) : isPending ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-blue-50 border border-blue-200">
                      <Loader2 size={14} className="text-blue-700 shrink-0 mt-0.5 animate-spin" />
                      <div>
                        <p className="text-[11px] font-bold text-blue-900">Processing</p>
                        <p className="text-[11px] text-blue-800 mt-0.5">Your order is being delivered to your game account.</p>
                      </div>
                    </div>
                  ) : hasNexusKeys ? (
                    <div className="mx-4 mb-3 flex flex-col gap-2">
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-brand-50 border border-brand-200">
                        <Gamepad2 size={14} className="text-brand-700 shrink-0" />
                        <div className="flex-1">
                          <p className="text-[11px] font-bold text-brand-900">Ready</p>
                          <p className="text-[11px] text-brand-800 mt-0.5">Your CD-Keys are ready.</p>
                        </div>
                        <button onClick={() => setDetailsModal(r)} className="h-8 px-3 rounded-lg bg-brand-600 lg:bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1 shadow-sm">
                          <Eye size={12} /> See details
                        </button>
                      </div>
                    </div>
                  ) : isNexus && r.nexus_status === 'completed' ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-brand-50 border border-brand-200">
                      <Check size={14} className="text-brand-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[11px] font-bold text-brand-900">Delivered</p>
                        <p className="text-[11px] text-brand-800 mt-0.5">Top-up successfully applied to your game account.</p>
                      </div>
                    </div>
                  ) : isTvr && r.toolverio_items ? (
                    <div className="mx-4 mb-3 flex flex-col gap-2">
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-brand-50 border border-brand-200">
                        <Check size={14} className="text-brand-700 shrink-0" />
                        <div className="flex-1">
                          <p className="text-[11px] font-bold text-brand-900">Ready</p>
                          <p className="text-[11px] text-brand-800 mt-0.5">Your credentials are securely stored.</p>
                        </div>
                        <button onClick={() => handleSeeDetails(r)} className="h-8 px-3 rounded-lg bg-brand-600 lg:bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1 shadow-sm">
                          <Eye size={12} /> See details
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-ink-900/[0.03]">
                      <Package size={14} className="text-ink-500 shrink-0 mt-0.5" />
                      <p className="text-[11px] text-ink-600">Check your email for access details.</p>
                    </div>
                  )}

                  <div className="px-4 pb-4 flex gap-2 lg:mt-auto">
                    <button onClick={() => nav(`/orders/${r.order_id}`)} className="flex-1 h-10 rounded-xl bg-ink-900/5 text-ink-900 text-xs font-semibold flex items-center justify-center gap-1">
                      Order <ChevronRight size={12} />
                    </button>
                    <button onClick={() => support(r)} className="flex-1 h-10 rounded-xl bg-brand-50 lg:bg-blue-50 text-brand-800 lg:text-blue-700 text-xs font-semibold flex items-center justify-center gap-1">
                      <LifeBuoy size={12} /> Support
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {detailsModal && (
        <DetailsModal r={detailsModal} onClose={() => setDetailsModal(null)} />
      )}

      {pinPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink-900/60 backdrop-blur-sm" onClick={() => setPinPrompt(null)} />
          <div className="relative w-full max-w-sm bg-white rounded-3xl shadow-2xl p-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-brand-50 flex items-center justify-center mx-auto mb-4">
              <Shield size={24} className="text-brand-600" />
            </div>
            <h3 className="text-lg font-bold">Secure View</h3>
            <p className="text-xs text-ink-500 mt-1 mb-4">Enter your account password to reveal sensitive credentials.</p>
            
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && verifyPin()}
              placeholder="Account password"
              className="w-full h-12 px-4 rounded-xl border border-ink-900/10 focus:border-brand-500 outline-none text-center"
              autoFocus
            />
            
            <div className="mt-4 flex gap-2">
              <button onClick={() => setPinPrompt(null)} className="flex-1 h-11 rounded-xl bg-ink-900/5 text-ink-900 text-sm font-semibold">Cancel</button>
              <button disabled={pinBusy || !pin} onClick={verifyPin} className="flex-1 h-11 rounded-xl bg-brand-600 text-white text-sm font-semibold disabled:opacity-50">
                {pinBusy ? 'Checking…' : 'Unlock'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function DetailsModal({ r, onClose }: { r: any; onClose: () => void }) {
  let displayItems = Array.isArray(r.toolverio_items) ? r.toolverio_items : [];
  
  if (r.nexus_delivery_data?.cdKeys) {
    displayItems = r.nexus_delivery_data.cdKeys.map((k: any) => ({
      Code: k.code,
      Expires: k.expireAt ? formatDate(k.expireAt) : 'Never'
    }));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink-900/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-ink-900/[0.06] flex items-center justify-between">
          <h3 className="font-bold text-[15px]">Product Details</h3>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-ink-900/5 flex items-center justify-center"><X size={14} /></button>
        </div>
        
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          <div>
            <p className="text-[11px] font-semibold text-ink-500 uppercase tracking-wide">Product</p>
            <p className="text-sm font-semibold">{r.product_name}</p>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-ink-500 uppercase tracking-wide mb-2">Your Credentials</p>
            <div className="space-y-2">
              {displayItems.map((item: any, idx: number) => (
                <div key={idx} className="bg-ink-900/5 rounded-xl p-3">
                  {typeof item === 'string' ? (
                    <code className="text-xs font-mono break-all">{item}</code>
                  ) : (
                    <div className="space-y-1.5">
                      {Object.entries(item).map(([key, val]) => (
                        <div key={key} className="flex flex-col gap-0.5">
                          <span className="text-[9px] font-bold text-ink-500 uppercase">{key}</span>
                          <div className="flex items-center justify-between gap-2">
                            <code className="text-xs font-mono break-all flex-1">{String(val)}</code>
                            <button onClick={() => { navigator.clipboard.writeText(String(val)); }} className="p-1.5 rounded bg-white"><Copy size={12} /></button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {r.toolverio_note && (
            <div>
              <p className="text-[11px] font-semibold text-ink-500 uppercase tracking-wide">Instructions</p>
              <p className="text-xs text-ink-700 mt-1 whitespace-pre-wrap">{r.toolverio_note}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function formatDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
