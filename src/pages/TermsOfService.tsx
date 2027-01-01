import { useNavigate } from 'react-router-dom';
import Header from '@/components/Header';
import { ArrowLeft } from 'lucide-react';
import { usePageMeta } from '@/hooks/usePageMeta';

export default function TermsOfService() {
  const nav = useNavigate();
  usePageMeta({
    title: 'Terms of Service | MelaSeek',
    description: 'Terms of service for using MelaSeek, the global digital marketplace.',
    canonical: 'https://melaseek.com/terms',
    robots: 'index, follow',
  });
  return (
    <div className="min-h-screen bg-surface nav-space">
      <Header desktopOnly />
      <header className="sticky top-0 bg-surface/95 backdrop-blur z-20 px-4 py-3 flex items-center gap-3 border-b border-hairline/[0.07] desk:hidden">
        <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-surface2 flex items-center justify-center">
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-bold text-[17px]">Terms of Service</h1>
      </header>
      <div className="px-5 pt-6 max-w-2xl mx-auto space-y-5 text-[14px] text-muted leading-relaxed desk:max-w-[760px] desk:pt-10 desk:text-[15px]">
        <h1 className="d-title hidden desk:block">Terms of Service</h1>
        <p className="text-xs text-faint">Last updated: {new Date().toLocaleDateString()}</p>
        
        <h2 className="text-lg font-bold text-fg">1. Acceptance of Terms</h2>
        <p>By accessing or using MelaSeek, you agree to be bound by these Terms of Service. If you do not agree, you may not use the platform.</p>

        <h2 className="text-lg font-bold text-fg">2. Digital Products & Files</h2>
        <p>MelaSeek is a marketplace for digital files (including documents, e-books, and PDFs). All sales are final unless a file is corrupted or not as described. Buyers may request a refund within 24 hours of purchase. Sellers must upload files no larger than 100MB. Malware, illegal content, or copyrighted material uploaded without permission will result in an immediate ban.</p>

        <h2 className="text-lg font-bold text-fg">3. Seller Responsibilities</h2>
        <p>Sellers are solely responsible for the content they upload. New sellers may upload up to 3 products. After their first sale, the limit increases to 10 products. MelaSeek charges a flat 10% commission on all sales. Sellers may request withdrawals with a minimum of 50 ETB.</p>

        <h2 className="text-lg font-bold text-fg">4. File Archiving & Deletion</h2>
        <p>If a seller deletes a product that has been purchased, it will be archived so existing buyers can still download it. However, <strong>archived files are subject to permanent deletion 30 days after the last recorded sale or download.</strong> Buyers are strongly advised to download their files immediately after purchase.</p>

        <h2 className="text-lg font-bold text-fg">5. Account Bans</h2>
        <p>We reserve the right to ban users or sellers who violate our policies, attempt to bypass the platform's payment system, or engage in fraudulent activity. Banned users forfeit any pending payouts.</p>

        <h2 className="text-lg font-bold text-fg">6. Support</h2>
        <p>If you need help, open Support on any order. It starts a chat with our official @shega account right inside the app.</p>
      </div>
    </div>
  );
}
