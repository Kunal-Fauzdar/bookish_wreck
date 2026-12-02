"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

export type DialogRequest = {
  title: string;
  body?: string;
  confirmLabel: string;
  danger?: boolean;
  input?: { label: string; initial: string };
  onConfirm: (value: string) => void | Promise<void>;
};

export default function ParchmentDialog({
  request,
  onClose,
}: {
  request: DialogRequest | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (request) {
      setValue(request.input?.initial ?? "");
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [request]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!request) return;
    if (request.input && !value.trim()) return;
    setBusy(true);
    try {
      await request.onConfirm(value.trim());
    } finally {
      setBusy(false);
      onClose();
    }
  }

  return (
    <dialog ref={ref} className="parchment-dialog" onClose={onClose} onCancel={onClose}>
      {request && (
        <form onSubmit={submit}>
          <h3>{request.title}</h3>
          {request.body && <p>{request.body}</p>}
          {request.input && (
            <label className="dialog-field">
              <span>{request.input.label}</span>
              <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={300} />
            </label>
          )}
          <menu>
            <button type="button" className="btn btn-ghost-dark" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className={`btn ${request.danger ? "btn-oxblood" : "btn-brass"}`} disabled={busy}>
              {busy ? "One moment…" : request.confirmLabel}
            </button>
          </menu>
        </form>
      )}
    </dialog>
  );
}
