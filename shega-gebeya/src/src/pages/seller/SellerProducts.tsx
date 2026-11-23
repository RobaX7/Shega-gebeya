import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Plus, Eye, Clock, CheckCircle, XCircle, Edit3, Trash2, AlertTriangle } from 'lucide-react';
import Header from '@/components/Header';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { requireLogin } from '@/lib/requireLogin';

interface SellerProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  status: 'pending_review' | 'approved' | 'rejected';
  is_active: boolean;
  rejection_reason?: string;
  sales_count: number;
  created_at: string;
}

export default function SellerProducts() {
  const { user, isSeller } = useAuth();
  const navigate = useNavigate();
  const [products, setProducts] = useState<SellerProduct[]>([]);
  const [loading, setLoading] = useState(true);

  if (!user) {
    requireLogin();
    return null;
  }
  if (!isSeller) {
    navigate('/seller/apply');
    return null;
  }

  useEffect(() => {
    loadProducts();
  }, [user]);

  async function loadProducts() {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('products')
        .select(`
          id, name, description, price, category, image_url,
          status, is_active, rejection_reason, created_at
        `)
        .eq('seller_id', user!.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      // Get sales counts
      const productsWithSales = await Promise.all((data || []).map(async (p: any) => {
        const { count } = await supabase
          .from('order_items')
          .select('*', { count: 'exact', head: true })
          .eq('product_id', p.id);
        return { ...p, sales_count: count || 0 };
      }));

      setProducts(productsWithSales);
    } catch (err) {
      console.error('Failed to load products:', err);
    } finally {
      setLoading(false);
    }
  }

  async function deleteProduct(id: string) {
    if (!confirm('Delete this product? This cannot be undone.')) return;
    try {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) throw error;
      loadProducts();
    } catch (err: any) {
      alert('Error: ' + (err.message || 'Failed to delete'));
    }
  }

  function statusBadge(status: string) {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
            <CheckCircle size={12} /> Live
          </span>
        );
      case 'pending_review':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
            <Clock size={12} /> Pending
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-700">
            <XCircle size={12} /> Rejected
          </span>
        );
      default:
        return null;
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <Header title="My Products" backTo="/seller" />

      <div className="max-w-lg mx-auto px-4 py-4">
        {/* Add Button */}
        <button
          onClick={() => navigate('/seller/upload')}
          className="w-full mb-4 py-3 bg-brand-600 text-white rounded-xl font-semibold hover:bg-brand-700 transition-colors flex items-center justify-center gap-2"
        >
          <Plus size={18} />
          Add New Product
        </button>

        {products.length === 0 ? (
          <div className="bg-white rounded-xl p-8 text-center">
            <Package size={40} className="mx-auto mb-3 text-ink-300" />
            <p className="text-ink-500 mb-4">No products yet</p>
            <button
              onClick={() => navigate('/seller/upload')}
              className="text-brand-600 font-medium hover:underline"
            >
              Upload your first product
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {products.map((p) => (
              <div key={p.id} className="bg-white rounded-xl overflow-hidden shadow-sm">
                <div className="flex gap-3 p-3">
                  <img
                    src={p.image_url || '/placeholder-product.png'}
                    alt={p.name}
                    className="w-20 h-20 object-cover rounded-lg flex-shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-medium text-ink-900 truncate">{p.name}</h3>
                      {statusBadge(p.status)}
                    </div>
                    <p className="text-sm text-ink-500 line-clamp-1">{p.description}</p>
                    <div className="flex items-center gap-3 mt-1.5 text-xs text-ink-500">
                      <span>{p.price === 0 ? 'Free' : `${p.price} Birr`}</span>
                      <span>•</span>
                      <span>{p.category}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Eye size={12} /> {p.sales_count} sales
                      </span>
                    </div>
                  </div>
                </div>

                {p.rejection_reason && (
                  <div className="px-3 pb-2">
                    <div className="bg-red-50 rounded-lg p-2.5 flex items-start gap-2">
                      <AlertTriangle size={14} className="text-red-500 flex-shrink-0 mt-0.5" />
                      <p className="text-xs text-red-700">{p.rejection_reason}</p>
                    </div>
                  </div>
                )}

                <div className="flex border-t border-gray-100">
                  <button
                    onClick={() => navigate(`/product/${p.id}`)}
                    className="flex-1 py-2.5 text-sm text-ink-600 hover:bg-gray-50 flex items-center justify-center gap-1.5"
                  >
                    <Eye size={14} /> View
                  </button>
                  <div className="w-px bg-gray-100" />
                  <button
                    onClick={() => deleteProduct(p.id)}
                    className="flex-1 py-2.5 text-sm text-red-600 hover:bg-red-50 flex items-center justify-center gap-1.5"
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}