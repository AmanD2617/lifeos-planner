import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './button';

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[var(--overlay)] z-40 backdrop-blur-[3px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(94vw,560px)] max-h-[90dvh] overflow-y-auto bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-2xl shadow-[var(--shadow-modal)] p-5 sm:p-7"
        >
          <div className="flex justify-between items-center gap-3 pb-4 mb-5 border-b border-[var(--border-subtle)]">
            <Dialog.Title className="text-xl font-bold tracking-tight text-[var(--text-primary)]">{title}</Dialog.Title>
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
