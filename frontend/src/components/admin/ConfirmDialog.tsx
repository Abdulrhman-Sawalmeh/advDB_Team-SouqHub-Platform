"use client";

import { useEffect, useRef } from "react";
import { buttonStyle, dangerButtonStyle, primaryButtonStyle } from "./api";

export type ConfirmRequest = {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
};

// A modal confirmation built on the native <dialog> element (focus trap,
// Escape to cancel and backdrop come from the browser).
export function ConfirmDialog({ request, busy, onClose }: {
  request: ConfirmRequest | null;
  busy: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (request && !element.open) element.showModal();
    if (!request && element.open) element.close();
  }, [request]);

  return (
    <dialog
      ref={dialog}
      dir="rtl"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      aria-labelledby="confirm-title"
      className="m-auto w-full max-w-md rounded-xl border border-slate-200 p-5 backdrop:bg-black/40"
    >
      {request && (
        <div className="grid gap-4">
          <h2 id="confirm-title" className="text-lg font-semibold">{request.title}</h2>
          <p>{request.message}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              autoFocus
              disabled={busy}
              onClick={() => void request.onConfirm()}
              className={request.danger ? dangerButtonStyle : primaryButtonStyle}
            >
              {busy ? "جارٍ التنفيذ…" : request.confirmLabel}
            </button>
            <button type="button" disabled={busy} onClick={onClose} className={buttonStyle}>
              إلغاء
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
