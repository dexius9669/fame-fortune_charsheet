import {
  download,
  exportCharacter,
  filename,
} from "../../storage";
import type { LocalSession, SessionSnapshot } from "../../storage/session";

export function SaveProblem({
  state: savedState,
  session,
}: {
  state: SessionSnapshot;
  session: LocalSession;
}) {
  if (savedState.state !== "error" && savedState.state !== "conflict")
    return null;
  const c = savedState.character;
  return (
    <div className="warning save-problem" role="alert">
      <p>{savedState.message}</p>
      <div className="toolbar">
        {savedState.state === "error" &&
          savedState.dirty &&
          !savedState.recoveryRaw && (
            <button onClick={() => void session.retry()}>
              Повторить сохранение
            </button>
          )}
        {c && (
          <button
            onClick={() =>
              download(
                filename(c.identity.name) + ".json",
                exportCharacter(c),
              )
            }
          >
            Скачать актуальный JSON
          </button>
        )}
        {(savedState.state === "conflict" ||
          (savedState.state === "error" && !savedState.recoveryRaw)) && (
          <button
            onClick={() => {
              if (
                !savedState.dirty ||
                confirm(
                  "Загрузить актуальное сохранение? Несохранённые изменения этой вкладки будут заменены. Сначала скачайте их JSON.",
                )
              )
                session.reload();
            }}
          >
            Загрузить актуальное сохранение
          </button>
        )}
        {savedState.recoveryRaw && (
          <>
            <button
              onClick={() =>
                download("psiu-recovery.json", savedState.recoveryRaw)
              }
            >
              Скачать исходную запись
            </button>
            {savedState.legacyBackupRaw && (
              <button
                onClick={() =>
                  download(
                    "psiu-legacy-backup.json",
                    savedState.legacyBackupRaw,
                  )
                }
              >
                Скачать старую резервную копию
              </button>
            )}
            {savedState.legacyDamagedRaw && (
              <button
                onClick={() =>
                  download(
                    "psiu-legacy-damaged.json",
                    savedState.legacyDamagedRaw,
                  )
                }
              >
                Скачать старую повреждённую копию
              </button>
            )}
            <button
              onClick={() => {
                if (
                  confirm(
                    c
                      ? "Очистить повреждённую запись и сохранить текущую работу из этой вкладки как новый локальный лист? Скачайте исходную запись и старые копии перед очисткой."
                      : "Очистить повреждённую запись? Будет создано новое пустое сохранение; скачайте исходную запись и старые копии перед очисткой.",
                  )
                )
                  void session.cleanDamaged();
              }}
            >
              Очистить повреждённую запись
            </button>
          </>
        )}
      </div>
    </div>
  );
}
