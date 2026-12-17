"use client";

type Props = {
  title: string;
  body: string;
  ok: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmDialog({ title, body, ok, danger, onCancel, onConfirm }: Props) {
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="modal-card">
        <h2 id="confirm-title">{title}</h2>
        <p>{body}</p>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onCancel}>
            キャンセル
          </button>
          <button type="button" className={danger ? "btn danger" : "btn primary"} onClick={onConfirm}>
            {ok}
          </button>
        </div>
      </div>
    </div>
  );
}
