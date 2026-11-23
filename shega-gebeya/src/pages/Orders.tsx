import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Receipt, ClipboardList, Clock, CreditCard, CheckCircle2, Truck, Calendar, Hourglass, ChevronRight } from 'lucide-react';
import Header from '@/components/Header';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr } from '@/lib/utils';
import type { Order } from '@/lib/types';

const getStatusBadge = (status: string) => {
  const s = status.toLowerCase();
  if (s === 'pending' || s === 'payment_pending') {
    return (
      <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#d97706] bg-[#fef3c7] px-2.5 py-1 rounded-full">
        <Clock size={12} strokeWidth={3} /> Pending
      </span>
    );
  }
  if (s === 'paid' || s === 'completed') {
    return (
      <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#15803d] bg-[#dcfce7] px-2.5 py-1 rounded-full">
        <CheckCircle2 size={12} strokeWidth={3} /> Paid
      </span>
    );
  }
  if (s === 'processing') {
    return (
      <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#4b5563] bg-[#f3f4f6] px-2.5 py-1 rounded-full">
        <Hourglass size={12} strokeWidth={3} /> Pending
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5 text-[11px] font-bold text-gray-600 bg-gray-100 px-2.5 py-1 rounded-full uppercase">
      {status.replace('_', ' ')}
    </span>
  );
};

export default function Orders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState('all');

  useEffect(() => {
    (async () => {
      if (!user) return;
      
      // 🟢 UPDATED QUERY: Fetch order items and the related product images
      const { data, error } = await supabase
        .from('orders')
        .select(`
          *,
          order_items (
            products (
              thumbnail,
              images
            )
          )
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
        
      if (data) setOrders(data);
      setLoading(false);
    })();
  }, [user]);

  const filteredOrders = orders.filter(o => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'pending') return o.status.includes('pending') || o.status.includes('processing');
    if (activeFilter === 'paid') return o.status === 'paid' || o.status === 'completed';
    if (activeFilter === 'delivered') return o.status === 'delivered' || o.status === 'completed';
    return true;
  });

  return (
    <>
      <Header />
      <div className="px-4 pb-24 lg:max-w-5xl lg:mx-auto">
        
        <div className="flex items-center gap-3 pt-4 mb-4">
          <div className="w-[42px] h-[42px] rounded-xl bg-[#178a49] flex items-center justify-center text-white shadow-sm">
            <ClipboardList size={24} strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-[22px] font-extrabold text-[#1d1d1f] leading-tight">Your Orders</h1>
            <p className="text-[13px] text-gray-500 font-medium">Track and manage your orders</p>
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-4 no-scrollbar -mx-4 px-4 lg:mx-0 lg:px-0">
          {[
            { id: 'all', label: 'All Orders', icon: Clock },
            { id: 'pending', label: 'Pending', icon: CreditCard },
            { id: 'paid', label: 'Paid', icon: CheckCircle2 },
            { id: 'delivered', label: 'Delivered', icon: Truck },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setActiveFilter(f.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-[13px] font-bold whitespace-nowrap transition-all border ${
                activeFilter === f.id 
                  ? 'bg-[#178a49] text-white border-[#178a49] shadow-md' 
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              <f.icon size={16} className={activeFilter === f.id ? 'text-white' : 'text-gray-500'} />
              {f.label}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="mt-6 text-sm text-ink-500">Loading…</p>
        ) : filteredOrders.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto">
              <Receipt size={24} className="text-ink-500" />
            </div>
            <p className="mt-4 font-semibold">No orders found</p>
          </div>
        ) : (
          <div className="mt-2 space-y-3 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0">
            {filteredOrders.map((o) => {
              // Extract the image from the joined data
              const firstItem = o.order_items?.[0];
              const productImage = firstItem?.products?.thumbnail || firstItem?.products?.images?.[0];

              return (
                <Link 
                  key={o.id} 
                  to={`/orders/${o.id}`} 
                  className="flex items-center gap-3 bg-white rounded-[20px] p-4 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100 active:scale-[0.98] transition-transform"
                >
                  
                  {/* Left: Product Image OR Perfect SVG Bag */}
                  <div className="w-[60px] h-[60px] rounded-[18px] bg-[#eef8f3] flex items-center justify-center shrink-0 overflow-hidden">
                    {productImage ? (
                      <img src={productImage} alt="Product" className="w-full h-full object-cover" />
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none" className="w-8 h-8 drop-shadow-sm" xmlns="http://www.w3.org/2000/svg">
                        {/* Perfect Trapezoid Bag Body */}
                        <path d="M5 8H19L17.5 20.5C17.4 21.4 16.6 22 15.7 22H8.3C7.4 22 6.6 21.4 6.5 20.5L5 8Z" fill="#178a49"/>
                        {/* Thick Handle */}
                        <path d="M8 8V6C8 3.79086 9.79086 2 12 2C14.2091 2 16 3.79086 16 6V8" stroke="#178a49" strokeWidth="2.5" strokeLinecap="round"/>
                        {/* White Clasp */}
                        <circle cx="12" cy="14" r="1.5" fill="white"/>
                      </svg>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] text-gray-500 font-medium mb-0.5">#{o.id.slice(0, 8)}</p>
                    <p className="text-[18px] font-bold text-[#1d1d1f] mb-1">{birr(o.total)}</p>
                    <div className="flex items-center gap-1.5 text-[12px] text-gray-400 font-medium">
                      <Calendar size={13} />
                      <span className="truncate">{new Date(o.created_at).toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {getStatusBadge(o.status)}
                    <ChevronRight size={20} className="text-[#86868b]" />
                  </div>

                </Link>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
