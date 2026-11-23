import { ArrowLeft, Send, Code2, Heart, ShieldCheck, Globe, Lock, Zap, CreditCard } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function About() {
  const nav = useNavigate();

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-28 font-outfit">
      
      {/* Header */}
      <div className="bg-white px-4 py-4 flex items-center gap-3 sticky top-0 z-30 shadow-sm">
        <button onClick={() => nav(-1)} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 active:scale-95 transition">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[18px] font-bold text-[#1d1d1f]">About Shega</h1>
      </div>

      <div className="px-5 pt-8 flex flex-col items-center max-w-md mx-auto">
        
        {/* Logo & Branding */}
        <div className="relative mb-6">
          <div className="absolute inset-0 bg-[#178a49] blur-2xl opacity-20 rounded-full" />
          <img src="/logo.png" alt="Shega Gebeya" className="relative w-28 h-28 object-contain rounded-3xl shadow-lg border-4 border-white bg-white" />
        </div>
        
        <h2 className="text-2xl font-extrabold text-[#0a4a26] tracking-tight mb-1">Shega Gebeya</h2>
        <p className="text-[13px] font-bold text-[#178a49] bg-[#eef8f3] px-3 py-1 rounded-full mb-6">Version 1.0.0</p>

        {/* Tagline */}
        <div className="w-full bg-[#eef8f3] border border-[#178a49]/20 rounded-2xl p-5 mb-8 text-center shadow-sm">
          <h3 className="text-xl font-extrabold text-[#178a49] mb-1">The World Is Yours.</h3>
          <p className="text-[15px] font-bold text-[#0a4a26]">Pay in Birr.</p>
        </div>

        {/* Main Text */}
        <div className="w-full space-y-4 text-[14.5px] text-gray-600 leading-relaxed mb-8">
          <p>
            Shega Gebeya is an online marketplace designed to make international shopping easier and more accessible for Ethiopians.
          </p>
          <p>
            We believe that access to global products and digital services shouldn't be limited by international payment barriers. That's why we make it possible for customers in Ethiopia to purchase international products and subscriptions using Ethiopian Birr (ETB).
          </p>
          <p>
            From premium digital subscriptions to everyday products, we bring global opportunities closer to you, without the complications of paying in foreign currencies.
          </p>
        </div>

        {/* What Makes Us Different */}
        <div className="w-full bg-white rounded-[24px] p-6 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100 mb-6">
          <h3 className="font-extrabold text-[17px] text-[#1d1d1f] mb-4">What Makes Us Different?</h3>
          
          <div className="space-y-4">
            <div className="flex gap-3">
              <span className="text-2xl shrink-0">🇪🇹</span>
              <div>
                <h4 className="font-bold text-[14.5px] text-[#1d1d1f]">Pay in Ethiopian Birr</h4>
                <p className="text-[13px] text-gray-500 mt-0.5">Purchase international products and subscriptions conveniently using ETB. No need to worry about accessing international payment cards.</p>
              </div>
            </div>
            
            <div className="flex gap-3">
              <span className="text-2xl shrink-0">🌍</span>
              <div>
                <h4 className="font-bold text-[14.5px] text-[#1d1d1f]">Global Products, One Marketplace</h4>
                <p className="text-[13px] text-gray-500 mt-0.5">Discover international digital products, subscriptions, and more in one convenient place.</p>
              </div>
            </div>
            
            <div className="flex gap-3">
              <span className="text-2xl shrink-0">🔒</span>
              <div>
                <h4 className="font-bold text-[14.5px] text-[#1d1d1f]">Secure & Reliable</h4>
                <p className="text-[13px] text-gray-500 mt-0.5">We prioritize transparent transactions, reliable service, and a smooth purchasing experience.</p>
              </div>
            </div>
            
            <div className="flex gap-3">
              <span className="text-2xl shrink-0">⚡</span>
              <div>
                <h4 className="font-bold text-[14.5px] text-[#1d1d1f]">Simple & Convenient</h4>
                <p className="text-[13px] text-gray-500 mt-0.5">Browse, order, pay, and track your purchases — all from one platform.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Mission & Vision */}
        <div className="w-full space-y-4 mb-8">
          <div className="bg-white rounded-[24px] p-6 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100">
            <h3 className="font-extrabold text-[17px] text-[#1d1d1f] mb-2">Our Mission</h3>
            <p className="text-[14px] text-gray-600 leading-relaxed">
              To break down international payment barriers and make global products accessible to everyone in Ethiopia.
            </p>
          </div>
          
          <div className="bg-white rounded-[24px] p-6 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100">
            <h3 className="font-extrabold text-[17px] text-[#1d1d1f] mb-2">Our Vision</h3>
            <p className="text-[14px] text-gray-600 leading-relaxed">
              To become Ethiopia's trusted gateway to the global digital marketplace.
            </p>
          </div>
        </div>

        {/* Developer Card */}
        <div className="w-full bg-white rounded-[24px] p-6 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100 mb-6 text-center">
          <div className="w-14 h-14 bg-[#eef8f3] rounded-full flex items-center justify-center mx-auto mb-3">
            <Code2 size={24} className="text-[#178a49]" />
          </div>
          <p className="text-[13px] text-gray-500 font-medium mb-1">Designed & Developed by</p>
          <h3 className="text-xl font-extrabold text-[#1d1d1f] mb-4">Robel</h3>
          
          <a 
            href="https://t.me/Robax7" 
            target="_blank" 
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 bg-[#24A1DE] hover:bg-[#1d8bc2] text-white px-6 py-3 rounded-full font-bold text-[15px] shadow-[0_8px_20px_-6px_rgba(36,161,222,0.5)] transition-transform active:scale-95"
          >
            <Send size={18} /> @Robax7
          </a>
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-[12px] text-gray-400 font-medium">
          Made with <Heart size={14} className="text-red-500 fill-red-500" /> in Ethiopia
        </div>

      </div>
    </div>
  );
}
