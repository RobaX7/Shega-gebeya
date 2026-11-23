import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Store, Send, CheckCircle, Phone, MessageCircle, Package, DollarSign } from 'lucide-react';
import Header from '@/components/Header';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

export default function SellerApply() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    phone: profile?.phone || '',
    telegram: '',
    description: ''
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;

    setSubmitting(true);
    try {
      const { error } = await supabase.from('seller_applications').insert({
        user_id: user.id,
        phone: form.phone,
        telegram: form.telegram || null,
        description: form.description,
        status: 'pending'
      });

      if (error) throw error;
      setSubmitted(true);
    } catch (err) {
      console.error('Error submitting application:', err);
      alert('Failed to submit. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Header title="Become a Seller" backTo="/profile" />
        <div className="max-w-lg mx-auto px-4 py-12 text-center">
          <CheckCircle size={64} className="mx-auto text-green-500 mb-4" />
          <h2 className="text-xl font-bold text-ink-900 mb-2">Application Submitted!</h2>
          <p className="text-ink-500 mb-6">
            We'll review your application and get back to you soon. You'll be able to sell once approved.
          </p>
          <button
            onClick={() => navigate('/profile')}
            className="px-6 py-2.5 bg-brand-600 text-white rounded-xl font-medium hover:bg-brand-700 transition-colors"
          >
            Back to Profile
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Header title="Become a Seller" backTo="/profile" />

      <div className="max-w-lg mx-auto px-4 py-6">
        {/* Benefits */}
        <div className="bg-brand-50 rounded-xl p-4 mb-6">
          <h3 className="font-semibold text-brand-900 mb-3 flex items-center gap-2">
            <Store size={20} />
            Why sell on Shega Gebeya?
          </h3>
          <ul className="space-y-2 text-sm text-brand-800">
            <li className="flex items-start gap-2">
              <Package size={16} className="mt-0.5 shrink-0" />
              Sell digital products, courses, and downloads
            </li>
            <li className="flex items-start gap-2">
              <DollarSign size={16} className="mt-0.5 shrink-0" />
              Keep 85-90% of every sale
            </li>
            <li className="flex items-start gap-2">
              <MessageCircle size={16} className="mt-0.5 shrink-0" />
              Get paid directly to Telebirr or bank
            </li>
          </ul>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-ink-700 mb-1.5">
              Phone Number *
            </label>
            <div className="relative">
              <Phone size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+251 9XX XXX XXX"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-ink-700 mb-1.5">
              Telegram (optional)
            </label>
            <div className="relative">
              <MessageCircle size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="text"
                value={form.telegram}
                onChange={(e) => setForm({ ...form, telegram: e.target.value })}
                placeholder="@username"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-ink-700 mb-1.5">
              What do you plan to sell? *
            </label>
            <textarea
              required
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="e.g., Programming courses, design templates, ebooks..."
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 bg-brand-600 text-white rounded-xl font-semibold hover:bg-brand-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {submitting ? (
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <>
                <Send size={18} />
                Submit Application
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}