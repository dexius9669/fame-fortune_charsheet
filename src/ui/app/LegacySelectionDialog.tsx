import { useEffect, useState, type ReactNode } from "react";
import type { Character } from "../../model/character";
import { download, type LegacySelection } from "../../storage";
import { Modal } from "../shared";

export const dateText = (date: string) =>
  Number.isNaN(Date.parse(date))
    ? "дата неизвестна"
    : new Date(date).toLocaleString("ru-RU");
export const modeText = (c: Character) =>
  c.mode === "creation"
    ? `Создание · шаг ${c.step + 1}`
    : "Кампания";
export const sheetName = (c: Character) =>
  c.identity.name || "Без имени";

export interface AuxiliaryDownload {
  label: string;
  filename: string;
  raw: string;
}
export function LegacySelectionDialog({
  selection,
  title,
  intro,
  confirmLabel,
  onConfirm,
  onCancel,
  auxiliary = [],
  error = "",
  cancelLabel = "Отмена",
}: {
  selection: LegacySelection;
  title: string;
  intro: ReactNode;
  confirmLabel: string;
  onConfirm: (characterId: string) => boolean | void | Promise<boolean | void>;
  onCancel: () => void;
  auxiliary?: AuxiliaryDownload[];
  error?: string;
  cancelLabel?: string;
}) {
  const [selectedId, setSelectedId] = useState(selection.recommendedId);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");
  useEffect(() => {
    setSelectedId(selection.recommendedId);
  }, [selection]);
  const submit = async () => {
    if (!selectedId || busy) return;
    setBusy(true);
    setLocalError("");
    try {
      const result = await onConfirm(selectedId);
      if (result === false) return;
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={title} close={onCancel}>
      <div className="sheet-migration">
        {typeof intro === "string" ? <p>{intro}</p> : intro}
        <label className="field">
          <span>Персонаж для загрузки</span>
          <select
            aria-label="Персонаж для загрузки"
            value={selectedId}
            disabled={busy}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            <option value="" disabled>
              Выберите персонажа
            </option>
            {selection.characters.map(({ character }) => (
              <option key={character.id} value={character.id}>
                {sheetName(character)} · {modeText(character)} ·{" "}
                {dateText(character.updatedAt)}
              </option>
            ))}
          </select>
        </label>
        <div className="toolbar">
          <button
            disabled={busy}
            onClick={() =>
              download(
                selection.source === "backup"
                  ? "psiu-backup-original.json"
                  : "psiu-legacy-save.json",
                selection.raw,
              )
            }
          >
            Скачать исходные данные
          </button>
          {auxiliary.map((item) => (
            <button
              key={item.label}
              disabled={busy}
              onClick={() => download(item.filename, item.raw)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {(localError || error) && (
          <div className="warning" role="alert">
            <p>{localError || error}</p>
          </div>
        )}
        <div className="toolbar">
          <button
            className="primary"
            disabled={!selectedId || busy}
            onClick={() => void submit()}
          >
            {busy ? "Сохранение…" : confirmLabel}
          </button>
          <button disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
