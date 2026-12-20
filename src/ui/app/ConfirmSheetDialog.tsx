import { useState } from "react";
import type { Character } from "../../model/character";
import { download, exportCharacter, filename } from "../../storage";
import { Modal } from "../shared";
import { dateText, modeText, sheetName } from "./LegacySelectionDialog";

export function ConfirmSheetDialog({
  title,
  current,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  error = "",
}: {
  title: string;
  current: Character;
  description: string;
  confirmLabel: string;
  onConfirm: () => boolean | void | Promise<boolean | void>;
  onCancel: () => void;
  error?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setLocalError("");
    try {
      await onConfirm();
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={title} close={onCancel}>
      <div className="sheet-confirm">
        <p>
          Текущий лист: <strong>{sheetName(current)}</strong> ·{" "}
          {modeText(current)} · {dateText(current.updatedAt)}.
        </p>
        <p>{description}</p>
        <p>
          Предыдущий лист не останется в браузере; при необходимости скачайте
          его JSON.
        </p>
        {(localError || error) && (
          <div className="warning" role="alert">
            <p>{localError || error}</p>
          </div>
        )}
        <div className="toolbar">
          <button
            disabled={busy}
            onClick={() =>
              download(
                filename(current.identity.name) + ".json",
                exportCharacter(current),
              )
            }
          >
            Скачать JSON текущего листа
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? "Сохранение…" : confirmLabel}
          </button>
          <button disabled={busy} onClick={onCancel}>
            Отмена
          </button>
        </div>
      </div>
    </Modal>
  );
}
