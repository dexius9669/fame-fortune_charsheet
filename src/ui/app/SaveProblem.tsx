import { download, exportBackup } from "../../storage";
import type { RepositorySession, SessionSnapshot } from "../../storage/session";

export function SaveProblem({
  state: savedState,
  session,
  restorePrevious,
}: {
  state: SessionSnapshot;
  session: RepositorySession;
  restorePrevious: () => void;
}) {
  if (savedState.state !== "error" && savedState.state !== "conflict")
    return null;
  return (
    <div className="warning save-problem" role="alert">
      <p>{savedState.message}</p>
      <div className="toolbar">
        {savedState.state === "error" && savedState.dirty && (
          <button onClick={() => void session.retry()}>
            Повторить сохранение
          </button>
        )}
        <button
          onClick={() =>
            download(
              "psiu-unsaved.json",
              exportBackup(session.getSnapshot().repository),
            )
          }
        >
          Скачать актуальный JSON
        </button>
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
        {savedState.recoveryRaw && (
          <>
            <button
              onClick={() =>
                download("psiu-recovery.json", savedState.recoveryRaw)
              }
            >
              Скачать исходную запись
            </button>
            <button onClick={restorePrevious}>
              Восстановить предыдущую копию
            </button>
          </>
        )}
      </div>
    </div>
  );
}
