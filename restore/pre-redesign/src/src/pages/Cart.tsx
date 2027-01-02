import { useNavigate } from 'react-router-dom';
import { Trash2, Minus, Plus, ShoppingBag, Link2 } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { birr } from '@/lib/utils';
import Header from '@/components/Header';

export default function Cart() {
  const { items, subtotal, setQty, remove, loading } = useCart();
  const nav = useNavigate();

  return (
    <>
      <Header />
      <div className="px-4 pb-44 lg:max-w-5xl lg:mx-auto min-[1000px]:grid min-[1000px]:grid-cols-[1fr_340px] lg:gap-6 lg:items-start lg:pb-16">
        <h1 className="text-xl font-bold pt-2 lg:text-[28px] min-[1000px]:col-span-2">Your cart</h1>

        {loading ? (
          <p className="mt-6 text-sm text-ink-500 min-[1000px]:col-span-2">Loading…</p>
        ) : items.length === 0 ? (
          <div className="mt-16 text-center min-[1000px]:col-span-2">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto">
              <ShoppingBag size={26} className="text-ink-500" />
            </div>
            <p className="mt-4 font-semibold">Your cart is empty</p>
            <p className="text-xs text-ink-500 mt-1">Start browsing the marketplace.</p>
            <button
              onClick={() => nav('/')}
              className="mt-4 px-4 py-2 rounded-xl bg-ink-900 text-white text-xs font-semibold"
            >
              Browse products
            </button>
          </div>
        ) : (
          <>
            <div className="mt-4 space-y-3 lg:mt-0">
              {items.map((line) => (
                <div
                  key={line.id}
                  className="bg-white rounded-2xl p-3 shadow-card lg:p-4 lg:border lg:border-ink-900/[0.06]"
                >
                  <div className="flex gap-3">
                    <div className="w-20 h-20 rounded-xl bg-ink-900/5 overflow-hidden shrink-0">
                      {line.product?.thumbnail && (
                        <img
                          src={line.product.thumbnail}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold line-clamp-2">
                        {line.product?.name}
                      </p>
                      <p className="text-brand-700 font-bold mt-1">
                        {birr(line.product?.price ?? 0)}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex items-center gap-1.5 bg-ink-900/5 rounded-lg p-0.5">
                          <button
                            onClick={() => setQty(line.id, line.quantity - 1)}
                            className="w-6 h-6 rounded-md bg-white flex items-center justify-center"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="w-12 text-center text-xs font-bold tabular-nums">
                            {line.quantity.toLocaleString()}
                          </span>
                          <button
                            onClick={() => setQty(line.id, line.quantity + 1)}
                            className="w-6 h-6 rounded-md bg-white flex items-center justify-center"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                        <button
                          onClick={() => remove(line.id)}
                          className="ml-auto text-red-600 p-1.5"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {(line as any).target_link && (
                    <div className="mt-2.5 flex items-center gap-2 p-2.5 rounded-xl bg-brand-50 border border-brand-100">
                      <Link2 size={12} className="text-brand-700 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-[9px] font-bold uppercase tracking-wide text-brand-700">
                          Target link
                        </p>
                        <p className="text-[11px] font-medium text-brand-900 truncate mt-0.5">
                          {(line as any).target_link}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-6 bg-ink-900/5 rounded-2xl p-4 lg:mt-0 lg:bg-white lg:border lg:border-ink-900/[0.06] lg:p-6 lg:sticky lg:top-28">
              <div className="flex justify-between text-sm">
                <span className="text-ink-500">Subtotal</span>
                <span className="font-semibold">{birr(subtotal)}</span>
              </div>
              <div className="flex justify-between text-sm mt-1">
                <span className="text-ink-500">Shipping</span>
                <span className="font-semibold text-brand-700">Not applicable</span>
              </div>
              <div className="border-t border-ink-900/10 mt-3 pt-3 flex justify-between">
                <span className="font-bold">Total</span>
                <span className="font-bold">{birr(subtotal)}</span>
              </div>
              <button
                onClick={() => nav('/checkout')}
                className="hidden lg:block mt-5 w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold hover:bg-brand-700 transition shadow-md"
              >
                Checkout · {birr(subtotal)}
              </button>
            </div>
          </>
        )}
      </div>

      {items.length > 0 && (
        <div className="fixed bottom-28 lg:hidden left-0 right-0 bg-white border-t border-ink-900/[0.06] pt-3 pb-4 px-4 z-30">
          <button
            onClick={() => nav('/checkout')}
            className="max-w-md mx-auto w-full lg:block lg:max-w-3xl h-12 rounded-2xl bg-brand-600 text-white font-semibold active:scale-[0.98] transition shadow-float"
          >
            Checkout · {birr(subtotal)}
          </button>
        </div>
      )}
    </>
  );
}
