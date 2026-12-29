import type {ComponentProps} from 'react';
import {Slot} from '@radix-ui/react-slot';
import {cva,type VariantProps} from 'class-variance-authority';
import {twMerge} from 'tailwind-merge';

const variants=cva('inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none',{
  variants:{
    variant:{
      default:'bg-[#116156] text-white hover:bg-[#0c4a41]',
      outline:'bg-white border border-[#dbe5de] hover:bg-[#edf5f2]',
      ghost:'hover:bg-black/5',
      danger:'text-white bg-[#ad3f31] hover:bg-[#8f3226]',
    },
    size:{ default:'px-4 min-h-11', icon:'size-10', small:'px-3 min-h-9 text-xs' },
  },defaultVariants:{variant:'default',size:'default'}
});

export function Button({asChild,variant,size,className,...props}:ComponentProps<'button'>&VariantProps<typeof variants>&{asChild?:boolean}) {
  const Comp=asChild?Slot:'button';
  return <Comp className={twMerge(variants({variant,size}),className)} {...props}/>;
}
