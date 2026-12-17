import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { Plus, Pencil, Trash2, ChevronDown, FolderOpen, Gamepad2, Power, Package, AlertCircle, Flame, Star } from 'lucide-react';
import { HotFlame } from '@/components/ui/HotFlame';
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
    // MelaSeek's own catalogue only: seller uploads have their own page under
    // Sellers so the two never mix in one list.
    setItems((p ?? []).filter((row) => !(row as Product).is_seller_product));
    setCategories(c ?? []);
  };

  useEffect(() => { load(); }, []);

  const toggleActive = async (p: Product) => {
    const { error } = await supabase.from('products').update({ is_active: !p.is_active }).eq('id', p.id);
    if (error) return push(error.message, 'error');
    load();
  };

  // Hot deals = the rail on Home. One flag, one tap to add or remove.
  const toggleFeatured = async (p: Product) => {
    setBusyId(p.id);
    const { error } = await supabase.from('products').update({ is_featured: !p.is_featured }).eq('id', p.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(!p.is_featured ? 'Added to Hot deals' : 'Removed from Hot deals', 'success');
    load();
  };

  // Deal of the day: one product only. Pinning a new one unpins the old one.
  const toggleDealOfDay = async (p: Product) => {
    setBusyId(p.id);
    const pinned = (p as any).deal_of_day === true;

    if (!pinned) {
      await supabase.from('products').update({ deal_of_day: false }).eq('deal_of_day', true);
    }

    const { error } = await supabase.from('products').update({ deal_of_day: !pinned }).eq('id', p.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(!pinned ? 'Deal of the day set' : 'Deal of the day cleared', 'success');
    load();
  };

  const toggleAllInCategory = async (catId: string | null, currentStatus: boolean) => {
    if (!confirm(`Turn ${currentStatus ? 'OFF' : 'ON'} all products here?`)) return;
    setBusyId(catId || 'uncategorized');

    let query = supabase.from('products').update({ is_active: !currentStatus });
    if (catId) {
      query = query.eq('category_id', catId);
    } else {
      query = query.is('category_id', null);
    }

    const { error } = await query;
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(`All products turned ${!currentStatus ? 'ON' : 'OFF'}`, 'success');
    load();
  };

  const del = async (p: Product) => {
    // 1. Check if this product has been ordered
    const { count } = await supabase.from('order_items').select('id', { count: 'exact', head: true }).eq('product_id', p.id);
    
    // 2. If it has orders, do a "Soft Delete" (Archive)
    if (count && count > 0) {
      const confirmArchive = confirm(
        `"${p.name}" has been ordered by ${count} user(s).\n\nIt cannot be permanently deleted or it will break their order history.\n\nDo you want to ARCHIVE it instead? (This removes it from the store so no one can buy it, but keeps it in the database for order history).`
      );
      
      if (!confirmArchive) return;
      
      const { error } = await supabase.from('products').update({ is_active: false }).eq('id', p.id);
      if (error) return push(error.message, 'error');
      push('Product archived (removed from store)', 'success');
      load();
      return;
    }

    // 3. If NO orders exist, safe to hard delete
    if (!confirm(`Delete "${p.name}" permanently? This cannot be undone.`)) return;
    
    const { error } = await supabase.from('products').delete().eq('id', p.id);
    if (error) return push(error.message, 'error');
    push('Deleted permanently', 'success');
    load();
  };

  const parentCategories = categories.filter(c => !c.parent_id);
  const uncategorized = items.filter(p => !p.category_id);
  const featured = items.filter(p => p.is_featured);
  const dealOfDay = items.find(p => (p as any).deal_of_day);

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-bold">Products</h2>
        <Link to="/admin/products/new" className="h-9 px-3 rounded-full bg-brand-600 text-white text-xs font-semibold flex items-center gap-1">
          <Plus size={14} /> New
        </Link>
      </div>

      <div className="space-y-3">

        {/* DEAL OF THE DAY — the one promo card on Home */}
        <div className="bg-white rounded-2xl shadow-sm border border-yellow-200 overflow-hidden">
          <div className="flex items-center gap-3 p-4 bg-yellow-50">
            <div className="w-10 h-10 rounded-xl bg-yellow-100 text-yellow-700 flex items-center justify-center">
              <Star size={20} />
            </div>
            <div className="min-w-0 flex-1 text-left">
              <p className="text-sm font-bold text-yellow-900">Deal of the day</p>
              <p className="text-[11px] text-yellow-700 truncate">
                {dealOfDay ? dealOfDay.name : 'Nothing pinned yet · tap the star on any product'}
              </p>
            </div>
            {dealOfDay && (
              <button
                onClick={() => toggleDealOfDay(dealOfDay)}
                className="h-7 px-3 rounded-lg text-[10px] font-bold bg-white text-yellow-800 shrink-0"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        {/* HOT DEALS — the products shown in the Home rail */}
        <div className="bg-white rounded-2xl shadow-sm border border-orange-200 overflow-hidden">
          <button
            onClick={() => setExpandedParent(expandedParent === 'hot' ? null : 'hot')}
            className="w-full flex items-center justify-between p-4 bg-orange-50 active:bg-orange-100 transition"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center">
                <Flame size={20} />
              </div>
              <div className="text-left">
                <p className="flex items-center gap-1 text-sm font-bold text-orange-900">
                  <HotFlame size={14} /> Hot deals
                </p>
                <p className="text-[11px] text-orange-700">
                  {featured.length} products on the Home rail · tap the flame on any product to add or remove
                </p>
              </div>
            </div>
            <ChevronDown size={18} className={`text-orange-600 transition-transform ${expandedParent === 'hot' ? 'rotate-180' : ''}`} />
          </button>

          {expandedParent === 'hot' && (
            <div className="border-t border-orange-200 p-2 space-y-2 bg-white">
              {featured.length === 0 ? (
                <p className="px-2 py-4 text-xs text-ink-500">Nothing here yet. Open a category below and tap the flame.</p>
              ) : featured.map((p) => (
                <ProductRow key={p.id} p={p} onToggle={toggleActive} onDelete={del} onFeature={toggleFeatured} onDeal={toggleDealOfDay} />
              ))}
            </div>
          )}
        </div>

        {/* UNCATEGORIZED / API IMPORTS SECTION */}
        {uncategorized.length > 0 && (
          <div className="bg-amber-50/50 rounded-2xl shadow-sm border border-amber-200 overflow-hidden">
            <button
              onClick={() => setExpandedParent(expandedParent === 'uncategorized' ? null : 'uncategorized')}
              className="w-full flex items-center justify-between p-4 bg-amber-50 active:bg-amber-100 transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                  <AlertCircle size={20} />
                </div>
                <div className="text-left">
                  <p className="text-sm font-bold text-amber-900">API Imports / Uncategorized</p>
                  <p className="text-[11px] text-amber-700">{uncategorized.length} products missing a category</p>
                </div>
              </div>
              <ChevronDown size={18} className={`text-amber-600 transition-transform ${expandedParent === 'uncategorized' ? 'rotate-180' : ''}`} />
            </button>
            
            {expandedParent === 'uncategorized' && (
              <div className="border-t border-amber-200 p-2 space-y-2 bg-white">
                <div className="flex justify-end px-2 pt-2">
                   <button
                    onClick={() => toggleAllInCategory(null, uncategorized.every(p => p.is_active))}
                    disabled={busyId === 'uncategorized'}
                    className="h-7 px-3 rounded-lg text-[10px] font-bold bg-amber-100 text-amber-800 flex items-center gap-1"
                  >
                    <Power size={10} /> Toggle All
                  </button>
                </div>
                {uncategorized.map((p) => (
                  <ProductRow key={p.id} p={p} onToggle={toggleActive} onDelete={del} onFeature={toggleFeatured} onDeal={toggleDealOfDay} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* EXISTING CATEGORIES */}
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
                    <ProductRow key={p.id} p={p} onToggle={toggleActive} onDelete={del} onFeature={toggleFeatured} onDeal={toggleDealOfDay} />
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
                              <ProductRow key={p.id} p={p} onToggle={toggleActive} onDelete={del} onFeature={toggleFeatured} onDeal={toggleDealOfDay} />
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

function ProductRow({ p, onToggle, onDelete, onFeature, onDeal }: { p: Product, onToggle: (p: Product) => void, onDelete: (p: Product) => void, onFeature: (p: Product) => void, onDeal: (p: Product) => void }) {
  return (
    <div className="p-3 flex items-center gap-3">
      <div className="w-10 h-10 rounded-lg bg-ink-900/5 overflow-hidden shrink-0 flex items-center justify-center">
        {p.thumbnail ? (
          <img src={p.thumbnail} className="w-full h-full object-cover" alt="" />
        ) : (
          <Package size={16} className="text-ink-400" />
        )}
      </div>
      
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold truncate">{p.name}</p>
        <p className="text-xs text-ink-500">{birr(p.price)} · stock {p.stock}</p>
        <div className="flex items-center gap-2 mt-1">
          <span className={`inline-block text-[10px] px-1.5 py-0.5 rounded-full ${p.is_active ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-700'}`}>
            {p.is_active ? 'active' : 'disabled'}
          </span>
          {(p as any).deal_of_day && (
            <span className="text-[10px] bg-yellow-50 text-yellow-700 px-1.5 py-0.5 rounded-full font-medium">deal</span>
          )}
          {p.is_featured && (
            <span className="text-[10px] bg-orange-50 text-orange-700 px-1.5 py-0.5 rounded-full font-medium">hot</span>
          )}
          {p.smm_provider && (
            <span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-full font-medium">
              SMM: {p.smm_provider}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={() => onFeature(p)}
          title={p.is_featured ? 'Remove from Hot deals' : 'Add to Hot deals'}
          className={`p-2 rounded-lg ${p.is_featured ? 'bg-orange-100 text-orange-600' : 'bg-ink-900/5 text-ink-400'}`}
        >
          <Flame size={13} />
        </button>
        <button
          onClick={() => onDeal(p)}
          title={(p as any).deal_of_day ? 'Clear deal of the day' : 'Make deal of the day'}
          className={`p-2 rounded-lg ${(p as any).deal_of_day ? 'bg-yellow-100 text-yellow-600' : 'bg-ink-900/5 text-ink-400'}`}
        >
          <Star size={13} />
        </button>
        <button onClick={() => onToggle(p)} className="p-2 rounded-lg bg-ink-900/5 text-xs">{p.is_active ? 'off' : 'on'}</button>
        <Link to={`/admin/products/${p.id}`} className="p-2 rounded-lg bg-ink-900/5"><Pencil size={13} /></Link>
        <button onClick={() => onDelete(p)} className="p-2 rounded-lg bg-red-50 text-red-600"><Trash2 size={13} /></button>
      </div>
    </div>
  );
}
