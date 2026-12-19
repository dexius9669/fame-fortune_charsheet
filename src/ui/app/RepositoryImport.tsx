import { useRef, useState } from "react";
import { newId } from "../../model/character";
import { DAMAGED_KEY, download, exportBackup, importJson } from "../../storage";
import type { RepositorySession } from "../../storage/session";
import { Modal } from "../shared";

type ImportResult = ReturnType<typeof importJson>;
type ImportChoice = "replace" | "copy" | "skip";
const dateText = (date: string) =>
  Number.isNaN(Date.parse(date))
    ? "дата неизвестна"
    : new Date(date).toLocaleString("ru-RU");

export function useRepositoryImport(
  session: RepositorySession,
  onComplete: (message: string, warnings?: string[]) => void,
  setError: (message: string) => void,
) {
  const repo = session.getSnapshot().repository;
  const importRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<ImportResult | null>(null);
  const [importChoices, setImportChoices] = useState<
    Record<string, ImportChoice>
  >({});
  const applyImport = (
    result: ImportResult,
    choices: Record<string, ImportChoice> = {},
  ) => {
    try {
      let imported = 0;
      session.edit((current) => {
        const characters = [...current.characters];
        let activeId = current.activeId;
        for (const source of result.characters) {
          const index = characters.findIndex((x) => x.id === source.id);
          const choice = index < 0 ? "copy" : choices[source.id];
          if (!choice)
            throw new Error("Выберите действие для совпадающего Персонажа.");
          if (choice === "skip") continue;
          const character = structuredClone(source);
          if (index >= 0 && choice === "copy") {
            character.id = newId();
            character.identity.name =
              (character.identity.name || "Без имени") + " (импорт)";
          }
          if (choice === "replace") characters[index] = character;
          else characters.push(character);
          if (source.id === result.activeId) activeId = character.id;
          imported++;
        }
        return {
          ...current,
          characters,
          activeId: activeId || characters[0]?.id || "",
        };
      }, Object.values(choices).includes("replace"));
      setPendingImport(null);
      onComplete(
        imported ? `Данные JSON приняты: ${imported}.` : "Импорт пропущен.",
        result.warnings,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const importFile = async (file: File) => {
    try {
      if (file.size > 20_000_000)
        throw new Error("Размер JSON превышает 20 МБ.");
      const result = importJson(await file.text());
      if (!result.characters.length && result.format !== "backup")
        throw new Error("В файле нет персонажей.");
      const current = session.getSnapshot().repository;
      if (
        result.format === "backup" ||
        result.characters.some((x) =>
          current.characters.some((c) => c.id === x.id),
        )
      ) {
        setImportChoices({});
        setPendingImport(result);
      } else applyImport(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const downloadDamaged = () => {
    try {
      const raw = localStorage.getItem(DAMAGED_KEY);
      if (!raw) throw new Error("Сохранённой повреждённой записи нет.");
      download("psiu-damaged.json", raw);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const restorePrevious = () => {
    try {
      const previous = session.previousWithWarnings();
      setPendingImport({
        characters: previous.repository.characters,
        activeId: previous.repository.activeId,
        warnings: previous.warnings,
        format: "backup",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const conflicts =
    pendingImport?.characters.filter((x) =>
      repo.characters.some((c) => c.id === x.id),
    ) ?? [];
  const hasDamaged = (() => {
    try {
      return !!localStorage.getItem(DAMAGED_KEY);
    } catch {
      return false;
    }
  })();
  const downloadCurrent = () =>
    download(
      "psiu-before-restore.json",
      exportBackup(session.getSnapshot().repository),
    );
  const restoreAll = () => {
    if (!pendingImport) return;
    if (
      !confirm("Заменить весь текущий набор Персонажей этой резервной копией?")
    )
      return;
    session.restore(pendingImport.characters, pendingImport.activeId);
    setPendingImport(null);
    onComplete("Данные резервной копии приняты.", pendingImport.warnings);
  };
  return {
    repository: repo,
    importRef,
    importFile,
    openFile: () => importRef.current?.click(),
    pendingImport,
    importChoices,
    setImportChoices,
    conflicts,
    applyImport,
    close: () => setPendingImport(null),
    restorePrevious,
    downloadDamaged,
    hasDamaged,
    downloadCurrent,
    restoreAll,
  };
}
export type RepositoryImportController = ReturnType<typeof useRepositoryImport>;

export function RepositoryImportInput({
  controller,
}: {
  controller: RepositoryImportController;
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

export function RepositoryImportDialog({
  controller,
}: {
  controller: RepositoryImportController;
}) {
  const {
    repository: repo,
    pendingImport,
    importChoices,
    setImportChoices,
    conflicts,
    applyImport,
    close,
    downloadCurrent,
    restoreAll,
  } = controller;
  if (!pendingImport) return null;
  return (
    <Modal
      title={
        pendingImport.format === "backup"
          ? "Импорт резервной копии"
          : "Персонаж уже существует"
      }
      close={close}
    >
      {conflicts.map((incoming) => {
        const existing = repo.characters.find((c) => c.id === incoming.id)!;
        return (
          <article className="saved-character" key={incoming.id}>
            <div>
              <strong>{incoming.identity.name || "Без имени"}</strong>
              <p>
                В браузере: {existing.identity.name || "Без имени"} ·{" "}
                {dateText(existing.updatedAt)}
              </p>
              <p>В файле: {dateText(incoming.updatedAt)}</p>
              <label>
                Действие для {incoming.identity.name || "Персонажа"}
                <select
                  value={importChoices[incoming.id] ?? ""}
                  onChange={(event) =>
                    setImportChoices({
                      ...importChoices,
                      [incoming.id]: event.target.value as ImportChoice,
                    })
                  }
                >
                  <option value="" disabled>
                    Выберите действие
                  </option>
                  <option value="replace">
                    Заменить существующего Персонажа
                  </option>
                  <option value="copy">Импортировать отдельную копию</option>
                  <option value="skip">Пропустить</option>
                </select>
              </label>
            </div>
          </article>
        );
      })}
      <div className="toolbar">
        <button
          disabled={conflicts.some((c) => !importChoices[c.id])}
          onClick={() => applyImport(pendingImport, importChoices)}
        >
          Импортировать выбранных
        </button>
        <button onClick={close}>Пропустить файл</button>
      </div>
      {pendingImport.format === "backup" && (
        <>
          <p>
            Полное восстановление заменит текущий набор (
            {repo.characters.length}) Персонажами из копии (
            {pendingImport.characters.length}), сохранив её активного Персонажа.
            Предыдущее состояние останется доступно для восстановления.
          </p>
          <div className="toolbar">
            <button onClick={downloadCurrent}>
              Скачать текущий набор перед заменой
            </button>
            <button onClick={restoreAll}>Восстановить всю копию</button>
          </div>
        </>
      )}
    </Modal>
  );
}
