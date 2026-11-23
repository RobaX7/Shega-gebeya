import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from './AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import type { CartItem, Product } from '@/lib/types';
import { useToast } from './ToastContext';

export interface CartLine extends CartItem { product: Product; }

interface CartCtx {
  items: CartLine[];
  count: number;
  subtotal: number;
  loading: boolean;
  add: (productId: string, qty?: number, targetLink?: string | null, silent?: boolean) => Promise<void>;
  remove: (cartId: string) => Promise<void>;
  setQty: (cartId: string, qty: number) => Promise<void>;
  clear: () => Promise<void>;
  reload: () => Promise<void>;
}

const Ctx = createContext<CartCtx>({
  items: [], count: 0, subtotal: 0, loading: false,
  add: async () => {}, remove: async () => {}, setQty: async () => {},
  clear: async () => {}, reload: async () => {}
});
export const useCart = () => useContext(Ctx);

export function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { push } = useToast();
  const [items, setItems] = useState<CartLine[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!user) { setItems([]); return; }
    setLoading(true);
    const { data, error } = await supabase
      .from('cart_items')
      .select('*, product:products(*)')
      .eq('user_id', user.id);
    if (!error && data) setItems(data as any);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    reload();
  }, [reload]);

  const add = useCallback(
    async (
      productId: string,
      qty = 1,
      targetLink: string | null = null,
      silent = false
    ) => {
      if (!user) { requireLogin(); return; }
      const existing = items.find((i) => i.product_id === productId);
      if (existing) {
        const patch: any = { quantity: existing.quantity + qty };
        if (targetLink !== null) patch.target_link = targetLink;
        await supabase.from('cart_items').update(patch).eq('id', existing.id);
      } else {
        await supabase
          .from('cart_items')
          .insert({
            user_id: user.id,
            product_id: productId,
            quantity: qty,
            target_link: targetLink
          } as any);
      }
      if (!silent) push('Added to cart', 'success');
      await reload();
    },
    [user, items, push, reload]
  );

  const remove = useCallback(async (cartId: string) => {
    await supabase.from('cart_items').delete().eq('id', cartId);
    await reload();
  }, [reload]);

  const setQty = useCallback(async (cartId: string, qty: number) => {
    if (qty < 1) return remove(cartId);
    await supabase.from('cart_items').update({ quantity: qty }).eq('id', cartId);
    await reload();
  }, [remove, reload]);

  const clear = useCallback(async () => {
    if (!user) return;
    await supabase.from('cart_items').delete().eq('user_id', user.id);
    await reload();
  }, [user, reload]);

  // Badge counts DISTINCT cart lines — 1 product with qty 10 = badge "1"
  const count = items.length;
  const subtotal = items.reduce((s, i) => s + i.quantity * Number(i.product?.price ?? 0), 0);

  return (
    <Ctx.Provider value={{ items, count, subtotal, loading, add, remove, setQty, clear, reload }}>
      {children}
    </Ctx.Provider>
  );
}
