import { Wallet, PackageCheck, LifeBuoy, ShieldCheck } from 'lucide-react';

const items = [
  { icon: Wallet, tint: 'bg-green-100 text-green-700', title: 'Pay from your wallet', sub: 'Top up with Telebirr' },
  { icon: PackageCheck, tint: 'bg-blue-100 text-blue-700', title: 'Track every order', sub: 'Status and details in My Products' },
  { icon: LifeBuoy, tint: 'bg-purple-100 text-purple-700', title: 'Support on each order', sub: 'Ask for help from the order itself' },
  { icon: ShieldCheck, tint: 'bg-amber-100 text-amber-700', title: 'Credentials kept safe', sub: 'Stored securely after purchase' }
];

export default function TrustStrip() {
  return (
    <section className="hidden lg:grid grid-cols-4 gap-4 mt-6">
      {items.map(({ icon: Icon, tint, title, sub }) => (
        <div key={title} className="bg-white rounded-2xl border border-ink-900/[0.06] px-5 py-4 flex items-center gap-4">
          <div className={`w-11 h-11 rounded-xl ${tint} flex items-center justify-center shrink-0`}>
            <Icon size={22} strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-ink-900 leading-tight">{title}</p>
            <p className="text-[12px] text-ink-400 mt-0.5 leading-snug">{sub}</p>
          </div>
        </div>
      ))}
    </section>
  );
}
