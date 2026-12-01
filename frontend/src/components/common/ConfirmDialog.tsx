import { useEffect, useState } from 'react';
import Modal from './Modal';
import Button from './Button';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description?: string;
  /** What the confirm button says, e.g. "Suspend account". */
  confirmLabel: string;
  /** Red confirm button for actions that lock someone out. */
  danger?: boolean;
  /** Ask for a reason, which is passed to onConfirm and kept in the admin log. */
  askReason?: boolean;
  reasonRequired?: boolean;
  busy?: boolean;
  error?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
  children?: React.ReactNode;
}

/** A yes/no question before a change that is hard to take back, with an optional reason for the audit log. */
export default function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  danger,
  askReason,
  reasonRequired,
  busy,
  error,
  onConfirm,
  onClose,
  children
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (isOpen) setReason('');
  }, [isOpen]);
  const missing = askReason && reasonRequired && !reason.trim();
  return (
    <Modal title={title} description={description} isOpen={isOpen} onClose={busy ? () => undefined : onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!missing && !busy) onConfirm(reason.trim());
        }}
      >
        {children}
        {askReason && (
          <label className="block space-y-1">
            <span className="text-sm font-medium">Reason{reasonRequired ? '' : ' (optional)'} — kept in the admin log</span>
            <textarea
              className="w-full rounded-xl border px-3 py-2"
              rows={3}
              maxLength={500}
              value={reason}
              required={reasonRequired}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          {danger ? (
            <button
              type="submit"
              disabled={busy || missing}
              className="inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? 'Working…' : confirmLabel}
            </button>
          ) : (
            <Button type="submit" disabled={busy || missing}>
              {busy ? 'Working…' : confirmLabel}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
