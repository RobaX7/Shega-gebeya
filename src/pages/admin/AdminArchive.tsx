import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { Archive, Loader2, Trash2, ShieldAlert, Package, RefreshCw } from 'lucide-react';
import { birr } from '@/lib/utils';

export default function AdminArchive() {
  const [archived, setArchived] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isSweeping, setIsSweeping] = useState(false);
  const { push } = useToast();

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('approval_status', 'archived')
      .order('archived_at', { ascending: false });

    if (error) push(error.message, 'error');
    else {
      const enriched = await Promise.all((data || []).map(async (p) => {
        const { count } = await supabase.from('order_items').select('*', { count: 'exact', head: true }).eq('product_id', p.id);
        return { ...p, salesCount: count || 0 };
      }));
      setArchived(enriched);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handlePurge = async (id: string, fileName: string) => {
    if (!window.confirm(`WARNING: This will permanently delete the file for "${fileName}" from the database. Buyers will no longer be able to download it. Are you sure?`)) return;
    setBusyId(id);
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) push('Failed to purge: ' + error.message, 'error');
    else { push('Product permanently purged.', 'success'); load(); }
    setBusyId(null);
  };

  const runSweeper = async () => {
    if (!window.confirm("This will scan all archived products. If it was archived >30 days ago AND has no recent sales, it will be permanently deleted. Continue?")) return;
    setIsSweeping(true);
    const { data, error } = await supabase.rpc('cleanup_archived_products');
    
    if (error) push(error.message, 'error');
    else {
      push(data || 'Cleanup complete', 'success');
      load(); // Refresh list
    }
    setIsSweeping(false);
  };

  return (
    <div className="p-4 lg:p-8 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center">
            <Archive size={24} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Archived Files (Garbage Collector)</h1>
            <p className="text-sm text-gray-500">Sellers deleted these, but buyers still have access. Purge them to save R2 storage costs.</p>
          </div>
        </div>
        <button onClick={runSweeper} disabled={isSweeping} className="h-10 px-4 rounded-xl bg-blue-600 text-white font-bold text-sm flex items-center gap-2 hover:bg-blue-700 transition shadow-sm disabled:opacity-50">
          {isSweeping ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} 
          Run 30-Day Sweeper
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="animate-spin text-amber-500" size={32} /></div>
      ) : archived.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center border border-gray-100 shadow-sm">
          <Archive size={48} className="mx-auto text-gray-300 mb-4" />
          <h3 className="text-lg font-bold text-gray-700">No archived files</h3>
          <p className="text-sm text-gray-500 mt-1">All seller deletions have been cleaned up.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {archived.map(item => (
            <div key={item.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-gray-100 flex items-center justify-center">
                  <Package size={20} className="text-gray-400" />
                </div>
                <div>
                  <p className="font-bold text-gray-900">{item.name}</p>
                  <p className="text-xs text-gray-500">
                    Archived on: {item.archived_at ? new Date(item.archived_at).toLocaleDateString() : 'Unknown'}
                  </p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-[10px] font-bold bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">
                      {item.salesCount} Buyers Impacted
                    </span>
                    <span className="text-[10px] font-bold bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                      {birr(item.price)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button 
                  onClick={() => handlePurge(item.id, item.name)}
                  disabled={busyId === item.id}
                  className="h-10 px-5 rounded-xl bg-red-600 text-white font-bold text-sm flex items-center gap-2 hover:bg-red-700 transition shadow-sm disabled:opacity-50"
                >
                  {busyId === item.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} 
                  Force Purge
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
