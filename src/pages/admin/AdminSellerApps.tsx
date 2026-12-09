import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { Store, CheckCircle2, XCircle, Loader2, Phone, Send, FileText, Package, Wallet, Ban, ChevronDown, ChevronUp, Eye, RotateCcw } from 'lucide-react';
import { birr } from '@/lib/utils';
import { normalizeFileKey } from '@/lib/media';

interface Application {
  id: string;
  user_id: string;
  full_name: string;
  phone: string;
  telegram: string;
  product_plan: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export default function AdminSellerApps() {
  const [apps, setApps] = useState<Application[]>([]);
  const [pendingProducts, setPendingProducts] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewBusyId, setPreviewBusyId] = useState<string | null>(null);
  const [expandedWithdrawal, setExpandedWithdrawal] = useState<string | null>(null);

  // The tab lives in the URL so the admin folders can link straight to it
  // (/admin/sellers?tab=withdrawals) and a refresh keeps you in place.
  type Tab = 'applications' | 'products' | 'withdrawals' | 'refunds';
  const TABS: Tab[] = ['applications', 'products', 'withdrawals', 'refunds'];
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') as Tab | null;
  const activeTab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : 'applications';
  const setActiveTab = (tab: Tab) =>
    setSearchParams(tab === 'applications' ? {} : { tab }, { replace: true });
  
  const { push } = useToast();

  const load = async () => {
    setLoading(true);
    
    const [appsRes, prodsRes, wdRes, refRes] = await Promise.all([
      supabase.from('seller_applications').select('*').order('created_at', { ascending: false }),
      supabase.from('products').select('*').eq('is_seller_product', true).eq('approval_status', 'pending').order('created_at', { ascending: false }),
      supabase.from('withdrawals').select('*').eq('status', 'pending').order('created_at', { ascending: false }),
      supabase.from('refund_requests').select('*, order_items(product_name, unit_price, quantity)').eq('status', 'pending').order('created_at', { ascending: false })
    ]);
    
    if (!appsRes.error && appsRes.data) setApps(appsRes.data);
    
    if (!prodsRes.error && prodsRes.data) {
      const enrichedProds = await Promise.all(prodsRes.data.map(async (p: any) => {
        let thumbUrl = p.thumbnail;
        if (p.thumbnail && !p.thumbnail.startsWith('http')) {
          const { data } = await supabase.functions.invoke('r2-download', { body: { fileKey: p.thumbnail } });
          if (data?.downloadUrl) thumbUrl = data.downloadUrl;
        }
        const fileExt = p.file_url ? p.file_url.split('.').pop()?.toUpperCase() : 'FILE';
        return { ...p, thumbUrl, fileExt };
      }));
      setPendingProducts(enrichedProds);
    }

    if (!wdRes.error && wdRes.data && wdRes.data.length > 0) {
      const sellerIds = wdRes.data.map(w => w.seller_id);
      const { data: profiles } = await supabase.from('profiles').select('id, full_name, phone').in('id', sellerIds);
      const enriched = await Promise.all(wdRes.data.map(async (req) => {
        const profile = profiles?.find(p => p.id === req.seller_id);
        const { data: products } = await supabase.from('products').select('id').eq('seller_id', req.seller_id);
        const pIds = products?.map(p => p.id) || [];
        let totalSales = 0; let soldProducts: any[] = [];
        if (pIds.length > 0) {
          const { data: items } = await supabase.from('order_items').select('product_name, quantity, unit_price').in('product_id', pIds);
          if (items) { totalSales = items.reduce((sum, item) => sum + (Number(item.quantity) * Number(item.unit_price)), 0); soldProducts = items; }
        }
        return { ...req, profile, totalSales, soldProducts };
      }));
      setWithdrawals(enriched);
    } else { setWithdrawals([]); }

    // Buyers are fetched separately: the embedded profile join depends on a
    // foreign-key name that only exists on some deployments.
    if (!refRes.error && refRes.data) {
      const list = refRes.data as any[];
      const buyerIds = Array.from(new Set(list.map((r) => r.user_id).filter(Boolean)));
      if (buyerIds.length > 0) {
        const { data: buyers } = await supabase.from('profiles').select('id, full_name, email').in('id', buyerIds);
        const byId = new Map<string, any>((buyers ?? []).map((p: any) => [p.id, p] as [string, any]));
        list.forEach((r) => { r._buyer = byId.get(r.user_id) ?? null; });
      }
      setRefunds(list);
    } else if (refRes.error) {
      push('Refunds: ' + refRes.error.message, 'error');
      setRefunds([]);
    }
    
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleViewFile = async (fileUrl: string) => {
    const fileKey = normalizeFileKey(fileUrl);
    if (!fileKey) return push('No file attached to this product', 'error');
    setPreviewBusyId(fileUrl);
    try {
      if (/^https?:\/\//i.test(fileKey)) {
        window.open(fileKey, '_blank');
        setPreviewBusyId(null);
        return;
      }
      const { data, error } = await supabase.functions.invoke('r2-download', { body: { fileKey } });
      if (error) throw error;
      if (data?.downloadUrl) {
        window.open(data.downloadUrl, '_blank');
      } else {
        throw new Error('Could not generate file link');
      }
    } catch (err: any) {
      push(err.message || 'Failed to load file', 'error');
    }
    setPreviewBusyId(null);
  };

  const updateAppStatus = async (id: string, status: 'approved' | 'rejected') => {
    setBusyId(id);
    const { error } = await supabase.from('seller_applications').update({ status }).eq('id', id);
    if (error) push(error.message, 'error');
    else { push(`Application ${status}`, 'success'); load(); }
    setBusyId(null);
  };

  const updateProductStatus = async (id: string, status: 'approved' | 'rejected') => {
    setBusyId(id);
    const updates = status === 'approved' ? { approval_status: status, is_active: true } : { approval_status: status, is_active: false };
    const { error } = await supabase.from('products').update(updates).eq('id', id);
    if (error) push(error.message, 'error');
    else { push(`Product ${status}`, 'success'); load(); }
    setBusyId(null);
  };

  const banProduct = async (id: string) => {
    if(!window.confirm("Are you sure you want to ban this product? It will be hidden from the store immediately.")) return;
    setBusyId(id);
    const { error } = await supabase.from('products').update({ is_banned: true, is_active: false, approval_status: 'rejected' }).eq('id', id);
    if (error) push(error.message, 'error');
    else { push('Product banned successfully', 'success'); load(); }
    setBusyId(null);
  };

  const banSeller = async (userId: string, appId: string) => {
    if(!window.confirm("Are you sure you want to ban this seller? This will hide ALL their products.")) return;
    setBusyId(appId);
    const { error } = await supabase.from('profiles').update({ is_banned: true }).eq('id', userId);
    if (error) { push(error.message, 'error'); setBusyId(null); return; }
    await supabase.from('seller_applications').update({ status: 'rejected' }).eq('id', appId);
    await supabase.from('products').update({ is_active: false, is_banned: true }).eq('seller_id', userId);
    push('Seller banned and products hidden', 'success');
    load();
    setBusyId(null);
  };

  const handleWithdrawalAction = async (id: string, status: 'approved' | 'rejected') => {
    setBusyId(id);
    const { error } = await supabase.from('withdrawals').update({ status }).eq('id', id);
    if (error) push(error.message, 'error');
    else { push(`Withdrawal ${status}!`, 'success'); load(); }
    setBusyId(null);
  };

  const handleRefundAction = async (refund: any, status: 'approved' | 'rejected') => {
    setBusyId(refund.id);

    // Approving pays the buyer back. That has to go through the refund RPC so
    // the wallet is credited and the item is marked refunded in one step —
    // flipping the request row alone used to leave the buyer unpaid.
    if (status === 'approved') {
      const { error: refundError } = await supabase.rpc('admin_refund_item', {
        p_item: refund.order_item_id,
        p_note: refund.reason ?? null
      });
      if (refundError) {
        setBusyId(null);
        return push('Refund failed: ' + refundError.message, 'error');
      }
    }

    const { error } = await supabase.from('refund_requests').update({ status }).eq('id', refund.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(status === 'approved' ? 'Refund approved — buyer wallet credited' : 'Refund rejected', 'success');
    load();
  };

  return (
    <div className="space-y-6">
      
      {/* TABS NAVIGATION */}
      <div className="flex bg-white rounded-2xl p-1.5 shadow-sm border border-ink-900/[0.06] overflow-x-auto">
        {[
          { id: 'applications', label: 'Applications', count: apps.filter(a=>a.status==='pending').length },
          { id: 'products', label: 'Products', count: pendingProducts.length },
          { id: 'withdrawals', label: 'Withdrawals', count: withdrawals.length },
          { id: 'refunds', label: 'Refunds', count: refunds.length }
        ].map(tab => (
          <button 
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)} 
            className={`flex-1 py-3 px-2 text-[13px] font-bold rounded-xl transition whitespace-nowrap ${activeTab === tab.id ? 'bg-brand-600 text-white shadow-md' : 'text-ink-600 hover:bg-ink-900/5'}`}
          >
            {tab.label} <span className="opacity-70 text-[11px]">({tab.count})</span>
          </button>
        ))}
      </div>

      {/* TAB 1: APPLICATIONS */}
      {activeTab === 'applications' && (
        <div className="animate-in fade-in duration-200">
          {loading ? <div className="flex justify-center py-6"><Loader2 className="animate-spin text-brand-600" size={24} /></div> : apps.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 text-center border border-ink-900/[0.06]"><Store size={32} className="mx-auto text-ink-300 mb-3" /><p className="font-bold text-ink-700">No applications yet</p></div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {apps.map((app) => (
                <div key={app.id} className="bg-white rounded-2xl p-5 border border-ink-900/[0.06] shadow-sm flex flex-col">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center font-bold text-lg">{(app.full_name || '?').charAt(0).toUpperCase()}</div>
                      <div><p className="font-bold text-ink-900">{app.full_name || 'No name'}</p><p className="text-[11px] text-ink-500">{new Date(app.created_at).toLocaleDateString()}</p></div>
                    </div>
                    <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${app.status === 'pending' ? 'bg-amber-100 text-amber-700' : app.status === 'approved' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{app.status}</span>
                  </div>
                  <div className="space-y-2 mb-4 flex-1">
                    <div className="flex items-center gap-2 text-[13px] text-ink-600"><Phone size={14} className="text-ink-400" /> {app.phone}</div>
                    {app.telegram && <div className="flex items-center gap-2 text-[13px] text-ink-600"><Send size={14} className="text-ink-400" /> {app.telegram}</div>}
                    <div className="bg-ink-50 p-3 rounded-lg mt-2"><p className="text-[11px] font-semibold text-ink-500 mb-1 flex items-center gap-1"><FileText size={12} /> What they want to sell:</p><p className="text-[13px] text-ink-800">{app.product_plan}</p></div>
                  </div>
                  {app.status === 'pending' && (
                    <div className="flex gap-2 mt-2">
                      <button onClick={() => banSeller(app.user_id, app.id)} disabled={busyId === app.id} className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center hover:bg-orange-100 transition" title="Ban Seller"><Ban size={16} /></button>
                      <button onClick={() => updateAppStatus(app.id, 'rejected')} disabled={busyId === app.id} className="flex-1 h-10 rounded-xl bg-red-50 text-red-600 font-semibold text-[13px] flex items-center justify-center gap-1.5 hover:bg-red-100 transition"><XCircle size={16} /> Reject</button>
                      <button onClick={() => updateAppStatus(app.id, 'approved')} disabled={busyId === app.id} className="flex-1 h-10 rounded-xl bg-green-600 text-white font-semibold text-[13px] flex items-center justify-center gap-1.5 hover:bg-green-700 transition">{busyId === app.id ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />} Approve</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PRODUCTS */}
      {activeTab === 'products' && (
        <div className="animate-in fade-in duration-200">
          {loading ? <div className="flex justify-center py-6"><Loader2 className="animate-spin text-purple-600" size={24} /></div> : pendingProducts.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 text-center border border-ink-900/[0.06]"><Package size={32} className="mx-auto text-ink-300 mb-3" /><p className="font-bold text-ink-700">No pending products</p></div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {pendingProducts.map((p) => (
                <div key={p.id} className="bg-white rounded-2xl p-4 border border-ink-900/[0.06] shadow-sm flex flex-col">
                  <div className="flex gap-3 mb-3">
                    <div className="w-16 h-16 rounded-xl bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center border border-gray-200">
                      {p.thumbUrl ? <img src={p.thumbUrl} alt="" className="w-full h-full object-cover" /> : <Package size={20} className="text-gray-400"/>}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-ink-900 line-clamp-2">{p.name}</p>
                      <p className="text-sm font-bold text-brand-600 mt-0.5">{birr(p.price)}</p>
                      <div className="flex items-center gap-2 mt-1">
                        {p.disable_sharing && <span className="inline-block text-[9px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">Sharing Disabled</span>}
                        <span className="inline-block text-[9px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">{p.fileExt}</span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="bg-gray-50 p-2.5 rounded-lg mb-3 flex-1">
                    <p className="text-[11px] text-ink-600 line-clamp-3">{p.description || 'No description provided.'}</p>
                  </div>

                  <button 
                    onClick={() => handleViewFile(p.file_url)} 
                    disabled={previewBusyId === p.file_url}
                    className="w-full h-9 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs flex items-center justify-center gap-2 hover:bg-blue-100 transition mb-3 border border-blue-100"
                  >
                    {previewBusyId === p.file_url ? <Loader2 className="animate-spin" size={14} /> : <Eye size={14} />} View {p.fileExt} File
                  </button>

                  <div className="flex gap-2 mt-auto">
                    <button onClick={() => banProduct(p.id)} disabled={busyId === p.id} className="w-10 h-9 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center hover:bg-orange-100 transition" title="Ban Product"><Ban size={14} /></button>
                    <button onClick={() => updateProductStatus(p.id, 'rejected')} disabled={busyId === p.id} className="flex-1 h-9 rounded-lg bg-red-50 text-red-600 font-semibold text-xs hover:bg-red-100 transition flex items-center justify-center gap-1"><XCircle size={14} /> Reject</button>
                    <button onClick={() => updateProductStatus(p.id, 'approved')} disabled={busyId === p.id} className="flex-1 h-9 rounded-lg bg-green-600 text-white font-semibold text-xs hover:bg-green-700 transition flex items-center justify-center gap-1">{busyId === p.id ? <Loader2 className="animate-spin" size={14} /> : <CheckCircle2 size={14} />} Approve</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: WITHDRAWALS */}
      {activeTab === 'withdrawals' && (
        <div className="animate-in fade-in duration-200">
          {loading ? <div className="flex justify-center py-6"><Loader2 className="animate-spin text-amber-600" size={24} /></div> : withdrawals.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 text-center border border-ink-900/[0.06]"><Wallet size={32} className="mx-auto text-ink-300 mb-3" /><p className="font-bold text-ink-700">No pending withdrawals</p></div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {withdrawals.map((req) => (
                <div key={req.id} className="bg-white rounded-2xl p-5 border border-ink-900/[0.06] shadow-sm flex flex-col">
                  <div className="flex items-start justify-between mb-3">
                    <div><p className="font-bold text-ink-900">{req.profile?.full_name || 'Unknown Seller'}</p><p className="text-[11px] text-ink-500">{new Date(req.created_at).toLocaleString()}</p></div>
                    <div className="text-right"><p className="text-xl font-extrabold text-amber-600">{birr(req.amount)}</p></div>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-lg mb-3 flex justify-between">
                    <div><p className="text-[10px] font-bold text-gray-500 uppercase">Method</p><p className="text-sm font-semibold capitalize">{req.account_type}</p></div>
                    <div className="text-right"><p className="text-[10px] font-bold text-gray-500 uppercase">Account</p><p className="text-sm font-mono">{req.account_number}</p></div>
                  </div>
                  <button onClick={() => setExpandedWithdrawal(expandedWithdrawal === req.id ? null : req.id)} className="w-full py-2 text-[12px] font-bold text-blue-600 flex items-center justify-center gap-1 hover:bg-blue-50 rounded-lg transition mb-3">
                    {expandedWithdrawal === req.id ? <><ChevronUp size={14}/> Hide Stats</> : <><ChevronDown size={14}/> View Seller Stats & Sales</>}
                  </button>
                  {expandedWithdrawal === req.id && (
                    <div className="bg-blue-50/50 p-3 rounded-xl mb-3 border border-blue-100">
                      <div className="flex justify-between items-center mb-2 pb-2 border-b border-blue-100"><span className="text-[12px] font-bold text-gray-600">Total Sales Volume</span><span className="text-[14px] font-extrabold text-blue-900">{birr(req.totalSales)}</span></div>
                      <p className="text-[10px] font-bold text-gray-500 uppercase mb-1">Products Sold</p>
                      <div className="space-y-1 max-h-[100px] overflow-y-auto pr-1">
                        {req.soldProducts.length === 0 ? <p className="text-xs text-gray-400">No sales yet</p> : req.soldProducts.map((p: any, i: number) => (
                          <div key={i} className="flex justify-between text-[11px] bg-white p-1.5 rounded border border-gray-100"><span className="truncate pr-2">{p.product_name} (x{p.quantity})</span><span className="font-bold text-green-600">{birr(p.unit_price * p.quantity)}</span></div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2 mt-auto">
                    <button onClick={() => handleWithdrawalAction(req.id, 'rejected')} disabled={busyId === req.id} className="flex-1 h-9 rounded-lg bg-red-50 text-red-600 font-semibold text-xs hover:bg-red-100 transition flex items-center justify-center gap-1"><XCircle size={14} /> Reject</button>
                    <button onClick={() => handleWithdrawalAction(req.id, 'approved')} disabled={busyId === req.id} className="flex-1 h-9 rounded-lg bg-green-600 text-white font-semibold text-xs hover:bg-green-700 transition flex items-center justify-center gap-1 shadow-sm">{busyId === req.id ? <Loader2 className="animate-spin" size={14} /> : <CheckCircle2 size={14} />} Approve</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: REFUNDS */}
      {activeTab === 'refunds' && (
        <div className="animate-in fade-in duration-200">
          {loading ? <div className="flex justify-center py-6"><Loader2 className="animate-spin text-rose-600" size={24} /></div> : refunds.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 text-center border border-ink-900/[0.06]"><RotateCcw size={32} className="mx-auto text-ink-300 mb-3" /><p className="font-bold text-ink-700">No pending refunds</p></div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {refunds.map((refund) => (
                <div key={refund.id} className="bg-white rounded-2xl p-5 border border-ink-900/[0.06] shadow-sm flex flex-col">
                  <div className="flex justify-between items-start mb-3">
                    <div><p className="font-bold text-ink-900">{refund._buyer?.full_name || refund._buyer?.email || 'Buyer'}</p><p className="text-[11px] text-ink-500">{new Date(refund.created_at).toLocaleString()}</p></div>
                    <span className="text-xs font-bold bg-rose-100 text-rose-700 px-2 py-1 rounded-lg">{birr((refund.order_items?.unit_price || 0) * (refund.order_items?.quantity || 1))}</span>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-xl mb-3"><p className="text-[11px] font-bold text-gray-500 uppercase mb-1">Product</p><p className="text-sm font-semibold">{refund.order_items?.product_name}</p></div>
                  <div className="bg-rose-50 p-3 rounded-xl mb-3 border border-rose-100"><p className="text-[11px] font-bold text-rose-500 uppercase mb-1">Reason</p><p className="text-[13px] text-rose-900">{refund.reason}</p></div>
                  <div className="flex gap-2 mt-auto">
                    <button onClick={() => handleRefundAction(refund, 'rejected')} disabled={busyId === refund.id} className="flex-1 h-9 rounded-lg bg-red-50 text-red-600 font-semibold text-xs hover:bg-red-100 transition flex items-center justify-center gap-1"><XCircle size={14} /> Reject</button>
                    <button onClick={() => handleRefundAction(refund, 'approved')} disabled={busyId === refund.id} className="flex-1 h-9 rounded-lg bg-rose-600 text-white font-semibold text-xs hover:bg-rose-700 transition flex items-center justify-center gap-1 shadow-sm">{busyId === refund.id ? <Loader2 className="animate-spin" size={14} /> : <CheckCircle2 size={14} />} Approve Refund</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
