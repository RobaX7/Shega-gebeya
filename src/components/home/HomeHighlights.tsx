import { LifeBuoy, PackageCheck, ShieldCheck, Wallet } from 'lucide-react';

const ITEMS = [
  {
    icon: Wallet,
    title: 'Pay from your wallet',
    sub: 'Top up instantly with Telebirr or CBE.',
    tile: 'bg-brand-50 text-brand-600'
  },
  {
    icon: PackageCheck,
    title: 'Track every order',
    sub: 'Live status and details for each purchase.',
    tile: 'bg-blue-50 text-blue-600'
  },
  {
    icon: LifeBuoy,
    title: 'Support on each order',
    sub: 'Ask for help straight from the order.',
    tile: 'bg-purple-50 text-purple-600'
  },
  {
    icon: ShieldCheck,
    title: 'Credentials kept safe',
    sub: 'Delivered into a secure personal vault.',
    tile: 'bg-amber-50 text-amber-600'
  }
];

export default function HomeHighlights() {
  return (
    <section className="mt-3 grid grid-cols-2 gap-2.5 lg:mt-4 lg:grid-cols-4 lg:gap-4">
      {ITEMS.map(({ icon: Icon, title, sub, tile }) => (
        <div
          key={title}
          className="group relative overflow-hidden rounded-2xl border border-ink-900/[0.06] bg-white p-3.5 transition duration-300 hover:-translate-y-1 hover:shadow-apple-lg lg:p-5"
        >
          <div
            className={`mb-3 grid h-10 w-10 place-items-center rounded-xl ${tile} transition-transform duration-300 group-hover:scale-105 lg:h-11 lg:w-11`}
          >
            <Icon size={20} strokeWidth={2.2} />
          </div>
          <p className="text-[12.5px] font-bold leading-tight tracking-tight text-ink-900 lg:text-[14px]">{title}</p>
          <p className="mt-1 hidden text-[12px] leading-snug text-ink-400 lg:block">{sub}</p>
        </div>
      ))}
    </section>
  );
}
