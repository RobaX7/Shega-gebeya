import { useNavigate } from 'react-router-dom';
import { usePageMeta } from '@/hooks/usePageMeta';
import Header from '@/components/Header';
import { ArrowLeft } from 'lucide-react';

export default function PrivacyPolicy() {
  const nav = useNavigate();
  usePageMeta({
    title: 'Privacy Policy | MelaSeek',
    description: 'How MelaSeek collects, uses and protects your information.',
    canonical: 'https://melaseek.com/privacy',
    robots: 'index, follow',
  });
  return (
    <div className="min-h-screen bg-surface nav-space">
      <Header desktopOnly />
      <header className="sticky top-0 bg-surface/95 backdrop-blur z-20 px-4 py-3 flex items-center gap-3 border-b border-hairline/[0.07] desk:hidden">
        <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-surface2 flex items-center justify-center">
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-bold text-[17px]">Privacy Policy</h1>
      </header>
      <div className="px-5 pt-6 max-w-2xl mx-auto space-y-5 text-[14px] text-muted leading-relaxed desk:max-w-[760px] desk:pt-10 desk:text-[15px]">
        <h1 className="d-title hidden desk:block">Privacy Policy</h1>
        <p className="text-xs text-faint">Last updated: {new Date().toLocaleDateString()}</p>
        
        <h2 className="text-lg font-bold text-fg">1. Information We Collect</h2>
        <p>When you use MelaSeek, we collect information you provide directly to us, such as your name, email address, phone number, and Telegram username when you create an account or apply to become a seller. If you make a purchase, we collect transaction details, including the payment method and amount.</p>

        <h2 className="text-lg font-bold text-fg">2. How We Use Your Information</h2>
        <p>We use the information we collect to process transactions, deliver digital products, provide customer support, and communicate with you about your orders. If you sign in with Google, we receive your basic profile information (name and email) to create and secure your account.</p>

        <h2 className="text-lg font-bold text-fg">3. Third-Party Services</h2>
        <p>We use third-party services to operate our platform. Your data may be stored or processed by Supabase (database and authentication), Cloudflare (secure file storage via R2), and Google (for authentication). We do not sell your personal information to third parties.</p>

        <h2 className="text-lg font-bold text-fg">4. Seller Information</h2>
        <p>If you are a seller, your uploaded files and product details are stored securely. We do not share your private financial information (like bank account numbers for withdrawals) with buyers.</p>

        <h2 className="text-lg font-bold text-fg">5. Data Security</h2>
        <p>We take reasonable measures to help protect your personal information from loss, theft, misuse, and unauthorized access. Files are stored securely, and sensitive PDFs may be protected by our "Disable Sharing" technology.</p>

        <h2 className="text-lg font-bold text-fg">6. Contact Us</h2>
        <p>If you have any questions about this Privacy Policy, please message @shega in the app or email us at support@shegagebeya.com.</p>
      </div>
    </div>
  );
}
