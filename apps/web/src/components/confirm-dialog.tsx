'use client';

import type { ReactNode } from 'react';
import { Dialog } from './dialog';
import { Button, Notice } from './ui';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** Says what will happen, e.g. "Revoke key". */
  action: string;
  /** For actions that only help, such as switching something back on. */
  safe?: boolean;
  pending: boolean;
  error: Error | null;
  onConfirm: () => void;
  children?: ReactNode;
};

export function ConfirmDialog(props: Props) {
  const { open, onOpenChange, title, description, action, pending, error, onConfirm } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={description}>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {props.children}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button variant={props.safe ? 'primary' : 'danger'} disabled={pending} onClick={onConfirm}>
          {action}
        </Button>
      </div>
    </Dialog>
  );
}
