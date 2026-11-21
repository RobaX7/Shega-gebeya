import { Wallet, PackageCheck, Heart, LayoutGrid } from 'lucide-react';

const items = [
  { icon: Wallet, tint: 'bg-green-50 text-green-700', title: 'Wallet', sub: 'View and manage your balance' },
  { icon: PackageCheck, tint: 'bg-blue-50 text-blue-700', title: 'Order history', sub: 'See status and purchase details' },
  { icon: Heart, tint: 'bg-rose-50 text-rose-700', title: 'Favorites', sub: 'Save products for later' },
  { icon: LayoutGrid, tint: 'bg-amber-50 text-amber-700', title: 'Digital marketplace', sub: 'Subscriptions, tools and boosts' }
];

export default function TrustStrip() {
  return (
    <section className="hidden lg:grid grid-cols-4 gap-4 mt-6">
      {items.map(({ icon: Icon, tint, title, sub }) => (
      <div key={title} className="bg-white rounded-2xl border border-ink-900/[0.06] px-5 py-4 flex items-center gap-4 transition hover:-translate-y-0.5 hover:shadow-apple">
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
