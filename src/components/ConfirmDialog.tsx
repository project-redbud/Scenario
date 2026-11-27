import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, Modal, ModalHeader } from './ui';

export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel = '确认',
  busyLabel = '处理中…',
  busy = false,
  tone = 'danger',
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: string;
  children?: ReactNode;
  confirmLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} width="max-w-[440px]" label={title}>
      <ModalHeader
        title={title}
        desc={description}
        onClose={onClose}
        icon={<AlertTriangle size={15} />}
      />
      {children ? <div className="px-5 py-4">{children}</div> : null}
      <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          取消
        </Button>
        <Button variant={tone} onClick={onConfirm} disabled={busy}>
          {busy ? busyLabel : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
