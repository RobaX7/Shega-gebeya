import { useNavigate } from 'react-router-dom';
import Header from '@/components/Header';
import { ArrowLeft } from 'lucide-react';

export default function TermsOfService() {
  const nav = useNavigate();
  return (
    <div className="min-h-screen bg-white pb-24">
      <Header desktopOnly />
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 px-4 py-3 flex items-center gap-3 border-b border-gray-100">
        <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center">
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-bold text-[17px]">Terms of Service</h1>
      </header>
      <div className="px-5 pt-6 max-w-2xl mx-auto space-y-5 text-[14px] text-gray-600 leading-relaxed">
        <p className="text-xs text-gray-400">Last updated: {new Date().toLocaleDateString()}</p>
        
        <h2 className="text-lg font-bold text-gray-900">1. Acceptance of Terms</h2>
        <p>By accessing or using Shega Gebeya, you agree to be bound by these Terms of Service. If you do not agree, you may not use the platform.</p>

        <h2 className="text-lg font-bold text-gray-900">2. Digital Products & Files</h2>
        <p>Shega Gebeya is a marketplace for digital files (including documents, e-books, and PDFs). All sales are final unless a file is corrupted or not as described. Buyers may request a refund within 24 hours of purchase. Sellers must upload files no larger than 100MB. Malware, illegal content, or copyrighted material uploaded without permission will result in an immediate ban.</p>

        <h2 className="text-lg font-bold text-gray-900">3. Seller Responsibilities</h2>
        <p>Sellers are solely responsible for the content they upload. New sellers may upload up to 3 products. After their first sale, the limit increases to 10 products. Shega Gebeya charges a flat 10% commission on all sales. Sellers may request withdrawals with a minimum of 50 ETB.</p>

        <h2 className="text-lg font-bold text-gray-900">4. File Archiving & Deletion</h2>
        <p>If a seller deletes a product that has been purchased, it will be archived so existing buyers can still download it. However, <strong>archived files are subject to permanent deletion 30 days after the last recorded sale or download.</strong> Buyers are strongly advised to download their files immediately after purchase.</p>

        <h2 className="text-lg font-bold text-gray-900">5. Account Bans</h2>
        <p>We reserve the right to ban users or sellers who violate our policies, attempt to bypass the platform's payment system, or engage in fraudulent activity. Banned users forfeit any pending payouts.</p>

        <h2 className="text-lg font-bold text-gray-900">6. Support</h2>
        <p>If you need help, please reach out to us via our official Telegram support channel listed in the app.</p>
      </div>
    </div>
  );
}
