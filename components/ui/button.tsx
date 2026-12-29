import type { ComponentProps } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { twMerge } from 'tailwind-merge';

const variants = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors active:scale-[0.99] disabled:opacity-40 disabled:pointer-events-none',
  {
    variants: {
      variant: {
        default: 'bg-[#115c52] text-white shadow-[0_1px_2px_rgba(12,46,42,0.14)] hover:bg-[#0c4740]',
        outline: 'bg-[#fffefb] text-[#16332f] border border-[#dcd7cb] hover:bg-[#f4f1e8] hover:border-[#cec8b9]',
        ghost: 'text-[#16332f] hover:bg-[#16332f]/6',
        danger: 'text-white bg-[#a63a2e] shadow-[0_1px_2px_rgba(120,30,20,0.16)] hover:bg-[#8b2e24]',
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
