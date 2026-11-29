import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export default function Card({
  children, className, padded = true, ...rest
}: HTMLAttributes<HTMLDivElement> & { padded?: boolean; children: ReactNode }) {
  return (
    <div className={cn('card', padded && 'p-4', className)} {...rest}>
      {children}
    </div>
  );
}
