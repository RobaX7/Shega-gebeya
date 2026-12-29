import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, Check, Search, Plus, ChevronDown, Gamepad2, FolderOpen } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import type { Category } from '@/lib/types';

export default function AdminVendoriaImport() {
  const { push } = useToast();
  const [games, setGames] = useState<Record<string, any[]>>({});
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [markup, setMarkup] = useState(50);
  const [rate, setRate] = useState(200);
  const [expanded, setExpanded] = useState<string | null>(null);
  
  // Parent category selection
  const [categories, setCategories] = useState<Category[]>([]);
  const [parentCatId, setParentCatId] = useState<string>('');

  useEffect(() => {
    // Fetch top-level categories for the dropdown
    supabase.from('categories').select('*').is('parent_id', null).order('name')
      .then(({ data }) => {
        setCategories(data || []);
        if (data && data.length > 0) setParentCatId(data[0].id);
      });
  }, []);

  const fetchProducts = async () => {
    setLoading(true);
    const { data: session } = await supabase.auth.getSession();
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/vendoria-fetch-products`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${session.session?.access_token}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const data = await res.json();
    setLoading(false);
    if (data.error) return push(data.error, 'error');
    
    const services = data.services || [];
    const cats = data.categories || [];
    const products = data.products || [];
    const forms = data.forms || [];
    
    const serviceMap = new Map(services.map((s: any) => [s.id, s]));
    const categoryMap = new Map(cats.map((c: any) => [c.id, c]));

    const enriched = products.map((p: any) => {
      let matchedForm = null;
      let matchedServiceId = null;
      let cost = Number(p.originalPrice || 0);

      if (p.prices && typeof p.prices === 'object') {
        const serviceIds = Object.keys(p.prices);
        for (const sId of serviceIds) {
          const form = forms.find((f: any) => String(f.serviceId) === String(sId) && f.isArchived !== true);
          if (form) {
            matchedForm = form;
            matchedServiceId = sId;
            cost = Number(p.prices[sId]);
            break;
          }
        }
      }

      const category = categoryMap.get(p.categoryId) as any;
      const service = category ? serviceMap.get(category.serviceId) as any : null;
      const gameName = service ? service.name : `Unknown Game (ID: ${p.categoryId})`;

      return { ...p, form: matchedForm, serviceId: matchedServiceId, finalCost: cost, gameName };
    }).filter((p: any) => p.form);

    const grouped: Record<string, any[]> = {};
    enriched.forEach((p: any) => {
      if (!grouped[p.gameName]) grouped[p.gameName] = [];
      grouped[p.gameName].push(p);
    });

    setGames(grouped);
    push(`${Object.keys(grouped).length} games loaded`, 'success');
  };

  const toggleProduct = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const toggleGame = (gameName: string) => {
    const next = new Set(selected);
    const gameProducts = games[gameName];
    const allSelected = gameProducts.every((p: any) => next.has(p.id.toString()));
    gameProducts.forEach((p: any) => {
      if (allSelected) next.delete(p.id.toString());
      else next.add(p.id.toString());
    });
    setSelected(next);
  };

  const importSelected = async () => {
    if (selected.size === 0) return push('Nothing selected', 'error');
    if (!parentCatId) return push('Please select a Parent Category first', 'error');
    
    setImporting(true);

    const picked: any[] = [];
    Object.values(games).forEach(gameProducts => {
      gameProducts.forEach((p: any) => {
        if (selected.has(p.id.toString())) picked.push(p);
      });
    });

    // Create Subcategories inside the SELECTED Parent Category
    const gameNames = Array.from(new Set(picked.map(p => p.gameName)));
    const catMap = new Map<string, string>();

    for (const gameName of gameNames) {
      // Check if it already exists inside this parent
      const { data: existing } = await supabase
        .from('categories')
        .select('id')
        .eq('name', gameName)
        .eq('parent_id', parentCatId)
        .maybeSingle();

      if (existing) {
        catMap.set(gameName, existing.id);
      } else {
        const slug = gameName.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Math.random().toString(36).substring(2, 6);
        const { data: newCat } = await supabase.from('categories').insert({ 
          name: gameName, 
          slug, 
          is_active: true, 
          parent_id: parentCatId 
        }).select('id').single();
        
        if (newCat) catMap.set(gameName, newCat.id);
      }
    }

    const rows = picked.map((p) => {
      const cost = p.finalCost;
      const etbPrice = cost * rate * (1 + markup / 100);

      return {
        name: p.name,
        description: p.instruction || `Vendoria: ${p.name}`,
        price: Number(etbPrice.toFixed(2)),
        compare_at_price: null,
        category_id: catMap.get(p.gameName) || null, // Assigned to eFootball
        stock: 9999,
        validity_days: null,
        images: p.icon ? [`https://vendoria.amadeustech.dev/api/icons/${p.icon}`] : [],
        thumbnail: p.icon ? `https://vendoria.amadeustech.dev/api/icons/${p.icon}` : null,
        brand: 'Vendoria',
        sku: null,
        is_active: false,
        is_featured: false,
        requires_email: false,
        requires_phone: false,
        requires_telegram: false,
        requires_account_id: true,
        account_id_label: 'Account ID',
        vendoria_product_id: p.id.toString(),
        vendoria_service_id: p.serviceId.toString(),
        vendoria_form_id: p.form.id.toString(),
        vendoria_cost: cost,
        vendoria_required_fields: p.form.fields || [],
        vendoria_has_request: p.form.hasRequest || false,
        vendoria_has_google_prompt: p.form.hasGooglePrompt || false
      };
    });

    const { error } = await supabase.from('products').insert(rows);
    setImporting(false);
    if (error) return push(error.message, 'error');
    push(`${rows.length} products imported into selected category`, 'success');
    setSelected(new Set());
  };

  const filteredGames = Object.keys(games).filter(g => !search || g.toLowerCase().includes(search.toLowerCase())).sort();

  return (
    <div>
      <h2 className="font-bold">Vendoria Import</h2>
      <p className="text-[11px] text-ink-500 mt-1">Select a parent category, then choose which games to import as folders.</p>

      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
        
        {/* Parent Category Dropdown */}
        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 flex items-center gap-1">
            <FolderOpen size={12} /> Import into Category:
          </span>
          <select value={parentCatId} onChange={(e) => setParentCatId(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-ink-900/10 text-sm bg-white outline-none">
            <option value="" disabled>Select a category...</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3 pt-2">
          <button onClick={fetchProducts} disabled={loading} className="h-11 rounded-xl bg-brand-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60">
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Fetch Games
          </button>
          <button onClick={importSelected} disabled={importing || selected.size === 0} className="h-11 rounded-xl bg-ink-900 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40">
            {importing ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Import ({selected.size})
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="text-xs font-semibold text-ink-700 mb-1 block">Markup %</span><input type="number" value={markup} onChange={(e) => setMarkup(Number(e.target.value))} className="inp" /></label>
          <label className="block"><span className="text-xs font-semibold text-ink-700 mb-1 block">ETB per USDT</span><input type="number" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="inp" /></label>
        </div>
      </div>

      {Object.keys(games).length > 0 && (
        <div className="mt-4 sticky top-0 z-10 bg-ink-900/5 pt-3 pb-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search games…" className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-ink-900/10 text-sm" />
          </div>
        </div>
      )}

      <div className="mt-3 space-y-2">
        {filteredGames.map((gameName) => {
          const gameProducts = games[gameName];
          const allSelected = gameProducts.every((p: any) => selected.has(p.id.toString()));
          const isExpanded = expanded === gameName;

          return (
            <div key={gameName} className="bg-white rounded-2xl shadow-sm border border-ink-900/[0.06] overflow-hidden">
              <div className="flex items-center gap-3 p-3 bg-ink-900/[0.02]">
                <button onClick={() => toggleGame(gameName)} className={`w-5 h-5 rounded-md border-2 shrink-0 flex items-center justify-center ${allSelected ? 'bg-brand-500 border-brand-500' : 'border-ink-900/20'}`}>
                  {allSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                </button>
                <button onClick={() => setExpanded(isExpanded ? null : gameName)} className="flex-1 flex items-center justify-between text-left">
                  <div>
                    <p className="text-sm font-bold text-brand-700 flex items-center gap-1.5"><Gamepad2 size={14} /> {gameName}</p>
                    <p className="text-[11px] text-ink-500">{gameProducts.length} products</p>
                  </div>
                  <ChevronDown size={16} className={`text-ink-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {isExpanded && (
                <div className="border-t border-ink-900/[0.06] divide-y divide-ink-900/[0.04]">
                  {gameProducts.map((p: any) => {
                    const isSelected = selected.has(p.id.toString());
                    const etbPrice = p.finalCost * rate * (1 + markup / 100);
                    return (
                      <div key={p.id} onClick={() => toggleProduct(p.id.toString())} className={`flex items-start gap-3 p-3 cursor-pointer transition ${isSelected ? 'bg-brand-50' : 'hover:bg-ink-900/[0.02]'}`}>
                        <div className={`w-4 h-4 rounded border-2 shrink-0 flex items-center justify-center mt-0.5 ${isSelected ? 'bg-brand-500 border-brand-500' : 'border-ink-900/20'}`}>
                          {isSelected && <Check size={10} className="text-white" strokeWidth={3} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold">{p.name}</p>
                          <div className="mt-1 flex items-center gap-3 text-[11px]">
                            <span className="text-ink-600">${p.finalCost.toFixed(2)} cost</span>
                            <span className="font-bold text-brand-700">{etbPrice.toFixed(2)} ETB</span>
                          </div>
                        </div>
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
