import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { Store, CheckCircle2, XCircle, Loader2, Phone, Send, FileText, Package, ExternalLink } from 'lucide-react';
import { birr } from '@/lib/utils';
import type { Product } from '@/lib/types';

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
  const [pendingProducts, setPendingProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { push } = useToast();

  const load = async () => {
    setLoading(true);
    const [appsRes, prodsRes] = await Promise.all([
      supabase.from('seller_applications').select('*').order('created_at', { ascending: false }),
      supabase.from('products').select('*').eq('is_seller_product', true).eq('approval_status', 'pending').order('created_at', { ascending: false })
    ]);
      
    if (!appsRes.error && appsRes.data) setApps(appsRes.data);
    if (!prodsRes.error && prodsRes.data) setPendingProducts(prodsRes.data);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  // Handle Application Approve/Reject
  const updateAppStatus = async (id: string, status: 'approved' | 'rejected') => {
    setBusyId(id);
    const { error } = await supabase.from('seller_applications').update({ status }).eq('id', id);
    if (error) push(error.message, 'error');
    else {
      push(`Application ${status}`, 'success');
      load();
    }
    setBusyId(null);
  };

  // Handle Product Approve/Reject
  const updateProductStatus = async (id: string, status: 'approved' | 'rejected') => {
    setBusyId(id);
    // If approved, make it active on the store. If rejected, keep it inactive.
    const updates = status === 'approved' 
      ? { approval_status: status, is_active: true } 
      : { approval_status: status, is_active: false };

    const { error } = await supabase.from('products').update(updates).eq('id', id);
    
    if (error) push(error.message, 'error');
    else {
      push(`Product ${status}`, 'success');
      load();
    }
    setBusyId(null);
  };

  return (
    <div className="space-y-8">
      
      {/* 🟢 SECTION 1: PENDING PRODUCTS */}
      <div>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
            <Package size={20} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-ink-900">Pending Products</h2>
            <p className="text-[13px] text-ink-500">Review and approve files uploaded by sellers.</p>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="animate-spin text-purple-600" size={24} /></div>
        ) : pendingProducts.length === 0 ? (
          <div className="bg-white rounded-2xl p-6 text-center border border-ink-900/[0.06]">
            <Package size={28} className="mx-auto text-ink-300 mb-2" />
            <p className="font-semibold text-ink-700 text-sm">No pending products</p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {pendingProducts.map((p) => (
              <div key={p.id} className="bg-white rounded-2xl p-4 border border-ink-900/[0.06] shadow-sm flex flex-col">
                <div className="flex gap-3 mb-3">
                  <div className="w-16 h-16 rounded-xl bg-gray-100 overflow-hidden shrink-0">
                    {p.thumbnail ? (
                      <img src={p.thumbnail} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-gray-400"><Package size={20}/></div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-ink-900 line-clamp-2">{p.name}</p>
                    <p className="text-sm font-bold text-brand-600 mt-0.5">{birr(p.price)}</p>
                    {p.disable_sharing && (
                      <span className="inline-block text-[9px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded mt-1">Sharing Disabled</span>
                    )}
                  </div>
                </div>
                
                <p className="text-[11px] text-ink-500 line-clamp-2 mb-3 flex-1">{p.description}</p>
                
                <div className="flex gap-2 mt-auto">
                  <button
                    onClick={() => updateProductStatus(p.id, 'rejected')}
                    disabled={busyId === p.id}
                    className="flex-1 h-9 rounded-lg bg-red-50 text-red-600 font-semibold text-xs hover:bg-red-100 transition disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    <XCircle size={14} /> Reject
                  </button>
                  <button
                    onClick={() => updateProductStatus(p.id, 'approved')}
                    disabled={busyId === p.id}
                    className="flex-1 h-9 rounded-lg bg-green-600 text-white font-semibold text-xs hover:bg-green-700 transition disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    {busyId === p.id ? <Loader2 className="animate-spin" size={14} /> : <CheckCircle2 size={14} />} Approve
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 🔵 SECTION 2: SELLER APPLICATIONS */}
      <div>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
            <Store size={20} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-ink-900">Seller Applications</h2>
            <p className="text-[13px] text-ink-500">Approve users who want to open a store.</p>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="animate-spin text-brand-600" size={24} /></div>
        ) : apps.length === 0 ? (
          <div className="bg-white rounded-2xl p-6 text-center border border-ink-900/[0.06]">
            <Store size={28} className="mx-auto text-ink-300 mb-2" />
            <p className="font-semibold text-ink-700 text-sm">No applications yet</p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {apps.map((app) => (
              <div key={app.id} className="bg-white rounded-2xl p-5 border border-ink-900/[0.06] shadow-sm flex flex-col">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center font-bold text-lg">
                      {app.full_name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="font-bold text-ink-900">{app.full_name}</p>
                      <p className="text-[11px] text-ink-500">{new Date(app.created_at).toLocaleDateString()}</p>
                    </div>
                  </div>
                  <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${
                    app.status === 'pending' ? 'bg-amber-100 text-amber-700' :
                    app.status === 'approved' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                  }`}>
                    {app.status}
                  </span>
                </div>

                <div className="space-y-2 mb-4 flex-1">
                  <div className="flex items-center gap-2 text-[13px] text-ink-600">
                    <Phone size={14} className="text-ink-400" /> {app.phone}
                  </div>
                  {app.telegram && (
                    <div className="flex items-center gap-2 text-[13px] text-ink-600">
                      <Send size={14} className="text-ink-400" /> {app.telegram}
                    </div>
                  )}
                  <div className="bg-ink-50 p-3 rounded-lg mt-2">
                    <p className="text-[11px] font-semibold text-ink-500 mb-1 flex items-center gap-1">
                      <FileText size={12} /> What they want to sell:
                    </p>
                    <p className="text-[13px] text-ink-800">{app.product_plan}</p>
                  </div>
                </div>

                {app.status === 'pending' && (
                  <div className="flex gap-2 mt-2">
                    <button
                      onClick={() => updateAppStatus(app.id, 'rejected')}
                      disabled={busyId === app.id}
                      className="flex-1 h-10 rounded-xl bg-red-50 text-red-600 font-semibold text-[13px] flex items-center justify-center gap-1.5 hover:bg-red-100 transition disabled:opacity-50"
                    >
                      <XCircle size={16} /> Reject
                    </button>
                    <button
                      onClick={() => updateAppStatus(app.id, 'approved')}
                      disabled={busyId === app.id}
                      className="flex-1 h-10 rounded-xl bg-green-600 text-white font-semibold text-[13px] flex items-center justify-center gap-1.5 hover:bg-green-700 transition disabled:opacity-50"
                    >
                      {busyId === app.id ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />} Approve
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

    </div>
  );
}
