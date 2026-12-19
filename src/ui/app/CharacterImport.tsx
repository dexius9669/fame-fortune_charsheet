import { useEffect, useRef, useState } from "react";
import type { Character } from "../../model/character";
import {
  download,
  exportCharacter,
  filename,
  importJson,
  legacyCharacter,
  type LegacySelection,
} from "../../storage";
import type { LocalSession, SessionSnapshot } from "../../storage/session";
import { Modal } from "../shared";
import {
  LegacySelectionDialog,
  dateText,
  modeText,
  sheetName,
} from "./LegacySelectionDialog";

interface PendingReplacement {
  character: Character;
  warnings: string[];
  message: string;
}
export function useCharacterImport(
  session: LocalSession,
  onComplete: (message: string, warnings?: string[]) => void,
  setError: (message: string) => void,
  sheetEpoch: number,
) {
  const importRef = useRef<HTMLInputElement>(null);
  const [pendingReplacement, setPendingReplacement] =
    useState<PendingReplacement | null>(null);
  const [fileSelection, setFileSelection] = useState<LegacySelection | null>(
    null,
  );
  useEffect(() => {
    setPendingReplacement(null);
    setFileSelection(null);
  }, [sheetEpoch]);
  const offerCharacter = async (
    character: Character,
    warnings: string[],
    message: string,
  ) => {
    const snapshot = session.getSnapshot();
    if (snapshot.pendingMigration) {
      session.showMigration();
      setError("Сначала перенесите старое сохранение.");
      return;
    }
    if (snapshot.character || snapshot.dirty) {
      setPendingReplacement({ character, warnings, message });
      return;
    }
    const ok = await session.replaceCharacter(character, { warnings });
    if (ok) onComplete(message, warnings);
    else setError(session.getSnapshot().message);
  };
  const importFile = async (file: File) => {
    try {
      if (file.size > 20_000_000)
        throw new Error("Размер JSON превышает 20 МБ.");
      const result = importJson(await file.text());
      if (result.format === "character") {
        await offerCharacter(
          result.character,
          result.warnings,
          "Данные JSON приняты.",
        );
      } else if (result.selection.characters.length === 1) {
        await offerCharacter(
          result.selection.characters[0].character,
          result.selection.warnings,
          "Данные резервной копии приняты.",
        );
      } else setFileSelection(result.selection);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const openFile = () => {
    if (session.getSnapshot().pendingMigration) {
      session.showMigration();
      setError("Сначала перенесите старое сохранение.");
      return;
    }
    importRef.current?.click();
  };
  const confirmFileSelection = async (id: string): Promise<boolean> => {
    if (!fileSelection) return false;
    try {
      const character = legacyCharacter(fileSelection, id);
      const warnings = [...fileSelection.warnings];
      setFileSelection(null);
      await offerCharacter(
        character,
        warnings,
        "Данные резервной копии приняты.",
      );
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  };
  const confirmReplacement = async (): Promise<boolean> => {
    if (!pendingReplacement) return false;
    const ok = await session.replaceCharacter(pendingReplacement.character, {
      warnings: pendingReplacement.warnings,
    });
    if (!ok) {
      setError(session.getSnapshot().message);
      return false;
    }
    const { message, warnings } = pendingReplacement;
    setPendingReplacement(null);
    onComplete(message, warnings);
    return true;
  };
  return {
    importRef,
    importFile,
    openFile,
    pendingReplacement,
    fileSelection,
    confirmReplacement,
    cancelReplacement: () => setPendingReplacement(null),
    confirmFileSelection,
    cancelFileSelection: () => setFileSelection(null),
  };
}
export type CharacterImportController = ReturnType<typeof useCharacterImport>;

export function CharacterImportInput({
  controller,
}: {
  controller: CharacterImportController;
}) {
  const { importRef, importFile } = controller;
  return (
    <input
      ref={importRef}
      className="visually-hidden"
      type="file"
      accept="application/json,.json"
      aria-label="Импорт JSON"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) void importFile(file);
        e.target.value = "";
      }}
    />
  );
}

export function CharacterImportDialog({
  controller,
  snapshot,
}: {
  controller: CharacterImportController;
  snapshot: SessionSnapshot;
}) {
  const [busy, setBusy] = useState(false);
  const { pendingReplacement, fileSelection } = controller;
  if (fileSelection)
    return (
      <LegacySelectionDialog
        selection={fileSelection}
        title="Выбор персонажа из резервной копии"
        intro={
          <>
            <p>
              Резервная копия содержит {fileSelection.characters.length}{" "}
              {fileSelection.characters.length === 1
                ? "запись"
                : fileSelection.characters.length < 5
                  ? "записи"
                  : "записей"}
              . Для загрузки выберите одного: в браузер попадёт только
              выбранный лист.
            </p>
            {!fileSelection.recommendedId && (
              <p>
                Активный персонаж старой копии не найден — выберите запись
                явно.
              </p>
            )}
          </>
        }
        confirmLabel="Выбрать персонажа"
        onConfirm={controller.confirmFileSelection}
        onCancel={controller.cancelFileSelection}
        error={
          snapshot.state === "error" || snapshot.state === "conflict"
            ? snapshot.message
            : ""
        }
      />
    );
  if (!pendingReplacement) return null;
  const current = snapshot.character;
  const incoming = pendingReplacement.character;
  const replace = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await controller.confirmReplacement();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Заменить текущий лист?" close={controller.cancelReplacement}>
      <div className="sheet-replace">
        {current ? (
          <p>
            Сейчас в браузере открыт лист:{" "}
            <strong>{sheetName(current)}</strong> · {modeText(current)} ·{" "}
            {dateText(current.updatedAt)}.
          </p>
        ) : (
          <p>Сейчас лист в браузере не открыт.</p>
        )}
        <p>
          Из файла: <strong>{sheetName(incoming)}</strong> ·{" "}
          {modeText(incoming)} · {dateText(incoming.updatedAt)}.
        </p>
        <p>
          Загрузка полностью заменит текущий лист. Предыдущий лист не
          останется в браузере; при необходимости скачайте его JSON.
        </p>
        {(snapshot.state === "error" || snapshot.state === "conflict") &&
          snapshot.message && (
            <div className="warning" role="alert">
              <p>{snapshot.message}</p>
            </div>
          )}
        <div className="toolbar">
          {current && (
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
          )}
          <button
            className="primary"
            disabled={busy}
            onClick={() => void replace()}
          >
            {busy ? "Сохранение…" : "Заменить лист"}
          </button>
          <button disabled={busy} onClick={controller.cancelReplacement}>
            Отмена
          </button>
        </div>
      </div>
    </Modal>
  );
}
