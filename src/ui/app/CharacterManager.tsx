import { useState } from "react";
import { createCharacter, newId } from "../../model/character";
import { download, exportBackup, type Repository } from "../../storage";
import type { RepositorySession } from "../../storage/session";
import { Modal } from "../shared";
import { ageText } from "../text";
import type { RepositoryImportController } from "./RepositoryImport";

export function useCharacterManager(
  session: RepositorySession,
  onActivate: () => void,
) {
  const [manage, setManage] = useState(false);
  const add = (manual = false) => {
    const character = createCharacter(manual);
    session.edit((current) => ({
      ...current,
      activeId: character.id,
      characters: [...current.characters, character],
    }));
    onActivate();
    setManage(false);
  };
  return {
    isOpen: manage,
    show: () => setManage(true),
    close: () => setManage(false),
    add,
  };
}

export function CharacterManagerDialog({
  session,
  repo,
  manager,
  hidden,
  importActions,
  onActivate,
}: {
  session: RepositorySession;
  repo: Repository;
  manager: ReturnType<typeof useCharacterManager>;
  hidden: boolean;
  importActions: Pick<
    RepositoryImportController,
    "openFile" | "restorePrevious" | "hasDamaged" | "downloadDamaged"
  >;
  onActivate: () => void;
}) {
  const { add } = manager;
  const { openFile, restorePrevious, hasDamaged, downloadDamaged } =
    importActions;
  const persist = (next: Repository, recoveryPoint = false) =>
    session.edit(() => next, recoveryPoint);
  if (!manager.isOpen || hidden) return null;
  return (
    <Modal title="Ваши персонажи" close={manager.close}>
      <div className="toolbar">
        <button className="primary" onClick={() => add()}>
          Создать персонажа
        </button>
        <button onClick={() => add(true)}>Пустой лист</button>
        <button onClick={() => openFile()}>Импорт JSON</button>
      </div>
      <details>
        <summary>Резервная копия и восстановление</summary>
        <div className="toolbar">
          <button
            onClick={() => download("psiu-backup.json", exportBackup(repo))}
          >
            Скачать всех Персонажей
          </button>
          <button onClick={restorePrevious}>
            Восстановить предыдущую копию
          </button>
          {hasDamaged && (
            <button onClick={downloadDamaged}>
              Скачать повреждённую исходную запись
            </button>
          )}
        </div>
      </details>
      {!repo.characters.length && <p>Сохранённых персонажей пока нет.</p>}
      {repo.characters.map((x) => (
        <article key={x.id} className="saved-character">
          <button
            className="text-button"
            onClick={() => {
              persist({ ...repo, activeId: x.id });
              manager.close();
              onActivate();
            }}
          >
            <strong>{x.identity.name || "Без имени"}</strong>
            <small>
              {x.mode === "creation"
                ? `Создание · шаг ${x.step + 1}`
                : "Кампания"}{" "}
              · {ageText(x.age)}
            </small>
          </button>
          <div className="toolbar">
            <button
              aria-label={`Копировать ${x.identity.name || "персонажа"}`}
              onClick={() => {
                const copy = structuredClone(x);
                copy.id = newId();
                copy.identity.name =
                  (x.identity.name || "Без имени") + " (копия)";
                copy.createdAt = new Date().toISOString();
                copy.updatedAt = copy.createdAt;
                copy.revision = 0;
                persist({
                  ...repo,
                  characters: [...repo.characters, copy],
                  activeId: copy.id,
                });
              }}
            >
              Копия
            </button>
            <button
              aria-label={`Удалить ${x.identity.name || "персонажа"}`}
              onClick={() => {
                if (
                  confirm(
                    `Удалить «${x.identity.name || "Без имени"}»? Предыдущее состояние можно восстановить из резервной записи.`,
                  )
                ) {
                  const rest = repo.characters.filter((y) => y.id !== x.id);
                  persist(
                    {
                      ...repo,
                      characters: rest,
                      activeId:
                        repo.activeId === x.id
                          ? (rest[0]?.id ?? "")
                          : repo.activeId,
                    },
                    true,
                  );
                }
              }}
            >
              Удалить
            </button>
          </div>
        </article>
      ))}
    </Modal>
  );
}
