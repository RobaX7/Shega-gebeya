import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Variant = 'accent' | 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  accent: 'bg-solid text-onbrand shadow-float',
  primary: 'bg-inkcard text-onink',
  secondary: 'bg-surface2 text-fg',
  ghost: 'bg-transparent text-fg',
  danger: 'bg-danger-solid text-onink'
};

const SIZES: Record<Size, string> = {
  sm: 'h-10 px-4 text-[13px] gap-1.5',
  md: 'h-12 px-5 text-[15px] gap-2',
  lg: 'h-14 px-6 text-[16px] gap-2'
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  full?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'accent', size = 'md', full, icon, iconRight, className, children, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      className={cn(
        'press inline-flex select-none items-center justify-center rounded-full font-semibold tracking-tight',
        'disabled:pointer-events-none disabled:opacity-40',
        VARIANTS[variant],
        SIZES[size],
        full && 'w-full',
        className
      )}
      {...rest}
    >
      {icon}
      {children}
      {iconRight}
    </button>
  );
});

export default Button;
