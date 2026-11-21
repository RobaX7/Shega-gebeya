import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { Plus, Pencil, Trash2, ChevronDown, FolderOpen, Gamepad2, Power } from 'lucide-react';
import type { Product, Category } from '@/lib/types';
import { useToast } from '@/context/ToastContext';

export default function AdminProducts() {
  const [items, setItems] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [expandedParent, setExpandedParent] = useState<string | null>(null);
  const [expandedChild, setExpandedChild] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { push } = useToast();

  const load = async () => {
    const [{ data: p }, { data: c }] = await Promise.all([
      supabase.from('products').select('*').order('created_at', { ascending: false }),
      supabase.from('categories').select('*').order('name')
    ]);
    setItems(p ?? []);
    setCategories(c ?? []);
  };

  useEffect(() => { load(); }, []);

  const toggleActive = async (p: Product) => {
    await supabase.from('products').update({ is_active: !p.is_active }).eq('id', p.id);
    load();
  };

  const toggleAllInCategory = async (catId: string, currentStatus: boolean) => {
    if (!confirm(`Turn ${currentStatus ? 'OFF' : 'ON'} all products in this folder?`)) return;
    setBusyId(catId);
    
    const { error } = await supabase
      .from('products')
      .update({ is_active: !currentStatus })
      .eq('category_id', catId);
      
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(`All products turned ${!currentStatus ? 'ON' : 'OFF'}`, 'success');
    load();
  };

  const del = async (p: Product) => {
    if (!confirm(`Delete ${p.name}?`)) return;
    const { count } = await supabase.from('order_items').select('id', { count: 'exact', head: true }).eq('product_id', p.id);
    if (count && count > 0) return push('Cannot delete: Product has been ordered.', 'error');
    const { error } = await supabase.from('products').delete().eq('id', p.id);
    if (error) return push(error.message, 'error');
    push('Deleted permanently', 'success');
    load();
  };

  const parentCategories = categories.filter(c => !c.parent_id);
  
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-bold">Products</h2>
        <Link to="/admin/products/new" className="h-9 px-3 rounded-full bg-brand-600 text-white text-xs font-semibold flex items-center gap-1">
          <Plus size={14} /> New
        </Link>
      </div>

      <div className="space-y-3">
        {parentCategories.map((parent) => {
          const children = categories.filter(c => c.parent_id === parent.id);
          const isParentExpanded = expandedParent === parent.id;

          const isFlatCategory = children.length === 0;
          const directProducts = items.filter(p => p.category_id === parent.id);

          return (
            <div key={parent.id} className="bg-white rounded-2xl shadow-sm border border-ink-900/[0.06] overflow-hidden">
              <button
                onClick={() => setExpandedParent(isParentExpanded ? null : parent.id)}
                className="w-full flex items-center justify-between p-4 bg-ink-900/[0.02] active:bg-ink-900/[0.05] transition"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-700 flex items-center justify-center">
                    <FolderOpen size={20} />
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-bold text-ink-900">{parent.name}</p>
                    <p className="text-[11px] text-ink-500">
                      {isFlatCategory ? `${directProducts.length} products` : `${children.length} folders`}
                    </p>
                  </div>
                </div>
                <ChevronDown size={18} className={`text-ink-400 transition-transform ${isParentExpanded ? 'rotate-180' : ''}`} />
              </button>

              {isParentExpanded && (
                <div className="border-t border-ink-900/[0.06] p-2 space-y-2 bg-ink-900/[0.01]">
                  
                  {isFlatCategory && directProducts.map((p) => (
                    <ProductRow key={p.id} p={p} onToggle={toggleActive} onDelete={del} />
                  ))}

                  {!isFlatCategory && children.map((child) => {
                    const childProducts = items.filter(p => p.category_id === child.id);
                    const isChildExpanded = expandedChild === child.id;
                    const allActive = childProducts.length > 0 && childProducts.every(p => p.is_active);

                    return (
                      <div key={child.id} className="bg-white rounded-xl border border-ink-900/[0.06] overflow-hidden">
                        <div className="w-full flex items-center justify-between p-3 bg-white">
                          <button
                            onClick={() => setExpandedChild(isChildExpanded ? null : child.id)}
                            className="flex-1 flex items-center gap-2 active:opacity-70"
                          >
                            <Gamepad2 size={16} className="text-ink-500" />
                            <span className="text-sm font-semibold text-ink-800">{child.name}</span>
                            <span className="text-[10px] bg-ink-900/5 px-1.5 py-0.5 rounded-full">{childProducts.length}</span>
                          </button>
                          
                          <div className="flex items-center gap-2 pl-2">
                            {/* BULK TOGGLE BUTTON */}
                            <button
                              onClick={() => toggleAllInCategory(child.id, allActive)}
                              disabled={busyId === child.id || childProducts.length === 0}
                              className={`h-7 px-2 rounded-lg text-[10px] font-bold flex items-center gap-1 transition ${allActive ? 'bg-red-50 text-red-700' : 'bg-brand-50 text-brand-700'}`}
                            >
                              <Power size={10} /> {busyId === child.id ? '...' : allActive ? 'OFF All' : 'ON All'}
                            </button>
                            
                            <button onClick={() => setExpandedChild(isChildExpanded ? null : child.id)} className="p-1">
                              <ChevronDown size={14} className={`text-ink-400 transition-transform ${isChildExpanded ? 'rotate-180' : ''}`} />
                            </button>
                          </div>
                        </div>

                        {isChildExpanded && (
                          <div className="border-t border-ink-900/[0.04] divide-y divide-ink-900/[0.04]">
                            {childProducts.map((p) => (
                              <ProductRow key={p.id} p={p} onToggle={toggleActive} onDelete={del} />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProductRow({ p, onToggle, onDelete }: { p: Product, onToggle: (p: Product) => void, onDelete: (p: Product) => void }) {
  return (
    <div className="p-3 flex items-center gap-3">
      <div className="w-10 h-10 rounded-lg bg-ink-900/5 overflow-hidden shrink-0">
        {p.thumbnail && <img src={p.thumbnail} className="w-full h-full object-cover" alt="" />}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold truncate">{p.name}</p>
        <p className="text-xs text-ink-500">{birr(p.price)} · stock {p.stock}</p>
        <span className={`inline-block text-[10px] mt-0.5 px-1.5 py-0.5 rounded-full ${p.is_active ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-700'}`}>
          {p.is_active ? 'active' : 'disabled'}
        </span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button onClick={() => onToggle(p)} className="p-2 rounded-lg bg-ink-900/5 text-xs">{p.is_active ? 'off' : 'on'}</button>
        <Link to={`/admin/products/${p.id}`} className="p-2 rounded-lg bg-ink-900/5"><Pencil size={13} /></Link>
        <button onClick={() => onDelete(p)} className="p-2 rounded-lg bg-red-50 text-red-600"><Trash2 size={13} /></button>
      </div>
    </div>
  );
}
