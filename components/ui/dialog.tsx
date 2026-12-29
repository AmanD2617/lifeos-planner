import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './button';

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[#082724]/55 z-40 backdrop-blur-[3px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(94vw,560px)] max-h-[90dvh] overflow-y-auto bg-[#fffefb] border border-[#e2dfd5] rounded-2xl shadow-[0_20px_50px_rgba(10,36,33,0.18)] p-5 sm:p-7"
        >
          <div className="flex justify-between items-center gap-3 pb-4 mb-5 border-b border-[#ebe8df]">
            <Dialog.Title className="text-xl font-bold tracking-tight text-[#14332f]">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button aria-label="Close dialog" size="icon" variant="ghost">
                <X size={19} />
              </Button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
