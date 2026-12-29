import type { ComponentProps } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { twMerge } from 'tailwind-merge';

const variants = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors active:scale-[0.99] disabled:opacity-40 disabled:pointer-events-none',
  {
    variants: {
      variant: {
        default: 'bg-[var(--accent)] text-[var(--accent-ink)] shadow-xs hover:bg-[var(--accent-hover)]',
        outline: 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-hover)]',
        ghost: 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]',
        danger: 'bg-[var(--danger)] text-white shadow-xs hover:bg-[var(--danger-hover)]',
      },
      size: {
        default: 'px-4 min-h-11',
        icon: 'size-10',
        small: 'px-3 min-h-9 text-xs',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export function Button({
  asChild,
  variant,
  size,
  className,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof variants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={twMerge(variants({ variant, size }), className)} {...props} />;
}
