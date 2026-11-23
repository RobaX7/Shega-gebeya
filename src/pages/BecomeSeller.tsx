import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Store, Send, Phone, User, CheckCircle, Clock, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';

export default function BecomeSeller() {
  const nav = useNavigate();
  const { user, profile } = useAuth();
  const { push } = useToast();
  
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [appStatus, setAppStatus] = useState<'none' | 'pending' | 'approved' | 'rejected'>('none');
  
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [phone, setPhone] = useState('');
  const [telegram, setTelegram] = useState('');
  const [plan, setPlan] = useState('');

  useEffect(() => {
    (async () => {
      if (!user) return;
      const { data } = await supabase.from('seller_applications').select('*').eq('user_id', user.id).maybeSingle();
      if (data) {
        setAppStatus(data.status as any);
      }
      setLoading(false);
    })();
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);

    const { error } = await supabase.from('seller_applications').insert({
      user_id: user.id,
      full_name: fullName,
      phone,
      telegram,
      product_plan: plan
    });

    setSubmitting(false);
    
    if (error) {
      push(error.message, 'error');
      return;
    }
    
    push('Application submitted successfully!', 'success');
    setAppStatus('pending');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#178a49]" size={32} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-24 font-outfit">
      {/* Header */}
      <div className="bg-white px-4 py-4 flex items-center gap-3 sticky top-0 z-30 shadow-sm">
        <button onClick={() => nav(-1)} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 active:scale-95 transition">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[18px] font-bold text-[#1d1d1f]">Become a Seller</h1>
      </div>

      <div className="px-5 pt-8 max-w-md mx-auto">
        
        {/* Header Graphic */}
        <div className="flex flex-col items-center text-center mb-8">
          <div className="w-20 h-20 bg-gradient-to-br from-[#178a49] to-[#0a4a26] rounded-[24px] flex items-center justify-center shadow-[0_8px_20px_-6px_rgba(23,138,73,0.5)] mb-4">
            <Store size={36} className="text-white" />
          </div>
          <h2 className="text-[24px] font-extrabold text-[#1d1d1f] mb-2">Sell on Shega Gebeya</h2>
          <p className="text-[14px] text-gray-500 leading-relaxed">
            Join the largest digital marketplace in Ethiopia. Upload courses, books, and files to start earning today.
          </p>
        </div>

        {/* State: Pending */}
        {appStatus === 'pending' && (
          <div className="bg-white rounded-[24px] p-8 shadow-sm border border-gray-100 text-center">
            <div className="w-16 h-16 bg-amber-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <Clock size={28} className="text-amber-500" />
            </div>
            <h3 className="text-[18px] font-bold text-[#1d1d1f] mb-2">Application Pending</h3>
            <p className="text-[14px] text-gray-500">Your application is currently being reviewed by our team. We will notify you soon!</p>
          </div>
        )}

        {/* State: Rejected */}
        {appStatus === 'rejected' && (
          <div className="bg-red-50 rounded-[24px] p-6 border border-red-100 mb-6 text-center">
            <h3 className="text-[16px] font-bold text-red-700 mb-1">Application Rejected</h3>
            <p className="text-[13px] text-red-600">Unfortunately, your application was not approved at this time.</p>
          </div>
        )}

        {/* State: Approved */}
        {appStatus === 'approved' && (
          <div className="bg-[#eef8f3] rounded-[24px] p-8 shadow-sm border border-[#178a49]/20 text-center">
            <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm">
              <CheckCircle size={32} className="text-[#178a49]" />
            </div>
            <h3 className="text-[20px] font-extrabold text-[#0a4a26] mb-2">You are a Seller!</h3>
            <p className="text-[14px] text-[#178a49] font-medium mb-6">Welcome to the Shega Seller network.</p>
            <button onClick={() => nav('/seller/dashboard')} className="w-full bg-[#178a49] text-white py-4 rounded-xl font-bold shadow-lg">
              Go to Seller Dashboard
            </button>
          </div>
        )}

        {/* State: None or Rejected (Show Form) */}
        {(appStatus === 'none' || appStatus === 'rejected') && (
          <form onSubmit={handleSubmit} className="bg-white rounded-[24px] p-6 shadow-sm border border-gray-100 space-y-4">
            
            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Full Name</label>
              <div className="relative">
                <User className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input required value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Your real name" className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#178a49] focus:bg-white transition-all text-[15px]" />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Phone Number</label>
              <div className="relative">
                <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input required value={phone} onChange={e => setPhone(e.target.value)} placeholder="09..." className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#178a49] focus:bg-white transition-all text-[15px]" />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Telegram Username</label>
              <div className="relative">
                <Send className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input value={telegram} onChange={e => setTelegram(e.target.value)} placeholder="@username" className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#178a49] focus:bg-white transition-all text-[15px]" />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">What do you plan to sell?</label>
              <textarea required value={plan} onChange={e => setPlan(e.target.value)} placeholder="e.g. PDF Courses, E-books, Design Assets..." rows={3} className="w-full p-4 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#178a49] focus:bg-white transition-all text-[15px] resize-none"></textarea>
            </div>

            <div className="bg-[#eef8f3] p-4 rounded-xl flex items-start gap-3 mt-2">
              <Sparkles size={18} className="text-[#178a49] shrink-0 mt-0.5" />
              <p className="text-[12px] text-[#0a4a26] font-medium leading-relaxed">
                By applying, you agree to our 10% platform commission on all sales. Payouts are processed manually to your Telebirr or Bank account.
              </p>
            </div>

            <button disabled={submitting} type="submit" className="w-full bg-[#178a49] hover:bg-[#0f7038] text-white py-4 rounded-xl font-bold text-[16px] shadow-[0_8px_20px_-6px_rgba(23,138,73,0.5)] transition-all mt-4 disabled:opacity-60 flex items-center justify-center gap-2">
              {submitting ? <Loader2 className="animate-spin" size={20} /> : 'Submit Application'}
            </button>
          </form>
        )}

      </div>
    </div>
  );
}
