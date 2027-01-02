import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import ProductCard from './ProductCard';
import type { Product } from '@/lib/types';

interface Props {
  title: string;
  products: Product[];
  seeAllTo?: string;
  loading?: boolean;
  skeletonCount?: number;
}

export default function ProductRail({
  title,
  products,
  seeAllTo,
  loading = false,
  skeletonCount = 4
}: Props) {
  return (
    <section className="mt-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15px] font-bold tracking-tight">{title}</h2>
        {seeAllTo && products.length > 0 && (
          <Link
            to={seeAllTo}
            className="text-[12px] font-semibold text-brand-600 flex items-center gap-0.5 active:opacity-70"
          >
            See all <ChevronRight size={12} />
          </Link>
        )}
      </div>

      <div className="-mx-4 px-4 overflow-x-auto no-scrollbar">
        <div className="flex gap-3">
          {loading
            ? Array.from({ length: skeletonCount }).map((_, i) => (
                <div
                  key={i}
                  className="shrink-0 w-[150px] bg-white rounded-2xl overflow-hidden shadow-card"
                >
                  <div className="skeleton aspect-square w-full" />
                  <div className="p-3">
                    <div className="skeleton h-3 w-3/4 rounded" />
                    <div className="skeleton h-3 w-1/2 rounded mt-2" />
                    <div className="skeleton h-4 w-1/3 rounded mt-2" />
                  </div>
                </div>
              ))
            : products.map((p) => (
                <div key={p.id} className="shrink-0 w-[150px]">
                  <ProductCard product={p} />
                </div>
              ))}
        </div>
      </div>
    </section>
  );
}
