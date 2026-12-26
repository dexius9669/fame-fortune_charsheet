import { arts } from "../engine/magic";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createCharacter,
  creationStages,
  origins,
  type Character,
} from "../model/character";
import {
  ageDetermined,
  originDetermined,
  rolledTraits,
  roll2d6,
  sum,
} from "../engine/core";
import {
  characterWarnings,
  creationErrors,
  creationStageIssues,
  creationStepStatus,
  creationStageErrors,
  setCreationStage,
  finishCreation,
} from "../engine/character";
import { healthStatus } from "../engine/equipment";
import {
  STORAGE_KEY,
  download,
  exportCharacter,
  filename,
} from "../storage";
import { applyTheme, saveTheme, themeFromStorage, type Theme } from "./theme";
import { LocalSession } from "../storage/session";
import { CreationEducation } from "./CreationEducation";
import { Inventory } from "./Inventory";
import { Overview } from "./PlaySheet";
import { TraitStep, OriginStep, FinalIdentity } from "./Generation";
import { Summary } from "./Sheet";
import { Magic } from "./Magic";
import { Companions } from "./Campaign";
import { Errors, type ScreenProps } from "./shared";
import { ageText } from "./text";
import {
  CharacterImportInput,
  CharacterImportDialog,
  useCharacterImport,
} from "./app/CharacterImport";
import {
  LegacySelectionDialog,
  type AuxiliaryDownload,
} from "./app/LegacySelectionDialog";
import { ConfirmSheetDialog } from "./app/ConfirmSheetDialog";
import { SheetMenu } from "./app/SheetMenu";
import { SaveProblem } from "./app/SaveProblem";
import { CreationReview } from "./app/CreationReview";

const steps = [
  "Черты",
  "Происхождение",
  "Образование",
  "Снаряжение",
  "Завершение",
];
const tabs = [
  ["sheet", "Персонаж"],
  ["inventory", "Имущество"],
  ["magic", "Магия"],
];
/** Шапка создания: название этапа вместо «шаг N из 5». */
export function creationMetaText(c: Character, step: number) {
  return [
    `Создание персонажа · ${steps[step]}`,
    ...(ageDetermined(c) ? [ageText(c.age)] : []),
    ...(originDetermined(c)
      ? [`${origins[c.generation.origin].name.toLowerCase()} происхождение`]
      : []),
    ...(c.generation.manual ? ["ручной режим по решению Рефери"] : []),
  ].join(" · ");
}
type PendingSheetAction = "new" | "blank" | "clear";
function charactersWord(count: number) {
  return count === 1
    ? "персонаж"
    : count > 1 && count < 5
      ? "персонажа"
      : "персонажей";
}
export function App() {
  const [session] = useState(() => new LocalSession());
  const savedState = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
  );
  const c = savedState.character;
  const [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [tab, setTab] = useState("sheet"),
    [educationMagic, setEducationMagic] = useState(false),
    [dice, setDice] = useState(""),
    [pendingAction, setPendingAction] =
      useState<PendingSheetAction | null>(null);
  const [theme, setTheme] = useState<Theme>(() => themeFromStorage());
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
    saveTheme(next);
  };
  const importer = useCharacterImport(
    session,
    (message) => {
      setError("");
      setTab("sheet");
      setStatus(message);
    },
    setError,
    savedState.sheetEpoch,
  );
  const step = c ? creationStages.indexOf(c.creationStage) : 0;
  // Стартовые требования этапа видны из его же полей и кнопок: не дублируем
  // их предупреждающей плашкой (валидация и блокировка «Далее» остаются).
  const stageNotices =
    c && c.mode === "creation"
      ? [
          ...new Set(
            creationStageIssues(c, c.creationStage)
              .filter(
                (issue) =>
                  issue.code !== "origin_roll_required" &&
                  issue.code !== "capital_roll_required",
              )
              .map((issue) => issue.message),
          ),
        ]
      : [];
  // A new screen starts at its own beginning: never inherit the previous scroll.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, c?.id, c?.creationStage, c?.mode, savedState.sheetEpoch]);
  useEffect(() => {
    setTab("sheet");
    setEducationMagic(false);
    setDice("");
    setPendingAction(null);
  }, [savedState.sheetEpoch]);
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) session.refresh();
    };
    const focus = () => session.refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", focus);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", focus);
    };
  }, [session]);
  useEffect(() => {
    if (!savedState.dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [savedState.dirty]);
  const change = (fn: (draft: Character) => void) => {
    if (!c) return;
    try {
      session.edit((active) => {
        const draft = structuredClone(active);
        fn(draft);
        if (draft.mode === "campaign" && healthStatus(draft) === "Погиб")
          draft.vitals.dead = true;
        draft.updatedAt = new Date().toISOString();
        draft.revision++;
        return draft;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const props: ScreenProps = { c: c!, change, notice: setStatus };
  const appScreen = !c
    ? "sheet"
    : c.mode === "creation"
      ? step === 2 || step === 3
        ? "catalog"
        : "creation"
      : tab === "inventory"
        ? "inventory"
        : "sheet";
  const requireNoMigration = () => {
    if (savedState.pendingMigration) {
      session.showMigration();
      return false;
    }
    return true;
  };
  const exportCurrent = () => {
    if (c) download(filename(c.identity.name) + ".json", exportCharacter(c));
  };
  const openImport = () => {
    if (!requireNoMigration()) return;
    importer.openFile();
  };
  const startNew = async (manual: boolean) => {
    if (!requireNoMigration()) return false;
    const character = createCharacter(manual);
    const ok = await session.replaceCharacter(character);
    if (ok) {
      setError("");
      setPendingAction(null);
      setDice("");
      setStatus(
        manual ? "Создан пустой лист." : "Начато создание персонажа.",
      );
      return true;
    }
    setError(session.getSnapshot().message);
    return false;
  };
  const createOnEmpty = (manual: boolean) => {
    if (!requireNoMigration()) return;
    const character = createCharacter(manual);
    void session.replaceCharacter(character).then((ok) => {
      if (!ok) setError(session.getSnapshot().message);
      else {
        setError("");
        setDice("");
        setStatus(
          manual ? "Создан пустой лист." : "Начато создание персонажа.",
        );
      }
    });
  };
  const clearCurrent = async () => {
    const ok = await session.clearCharacter();
    if (ok) {
      setError("");
      setPendingAction(null);
      setDice("");
      setStatus("Лист очищен.");
      return true;
    }
    setError(session.getSnapshot().message);
    return false;
  };
  const migration = savedState.pendingMigration;
  const showMigrationDialog =
    !!migration && !savedState.migrationDismissed;
  const migrationAuxiliary: AuxiliaryDownload[] = [];
  if (savedState.legacyBackupRaw)
    migrationAuxiliary.push({
      label: "Скачать старую резервную копию",
      filename: "psiu-legacy-backup.json",
      raw: savedState.legacyBackupRaw,
    });
  if (savedState.legacyDamagedRaw)
    migrationAuxiliary.push({
      label: "Скачать старую повреждённую запись",
      filename: "psiu-legacy-damaged.json",
      raw: savedState.legacyDamagedRaw,
    });
  const actionTitle =
    pendingAction === "new"
      ? "Начать нового персонажа?"
      : pendingAction === "blank"
        ? "Начать пустой лист?"
        : "Очистить текущий лист?";
  const actionDescription =
    pendingAction === "new"
      ? "Начнётся создание нового персонажа с первого этапа «Черты»."
      : pendingAction === "blank"
        ? "Будет создан пустой лист кампании на первом этапе."
        : "Лист будет удалён из этого браузера; откроется пустой экран.";
  const actionConfirmLabel =
    pendingAction === "new"
      ? "Создать персонажа"
      : pendingAction === "blank"
        ? "Создать пустой лист"
        : "Очистить лист";
  return (
    <>
      <div className="app-shell" data-screen={appScreen}>
        <a className="skip-link" href="#workspace">
          К основному содержимому
        </a>
        <header className="masthead">
          <a
            className="brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setTab("sheet");
              setEducationMagic(false);
            }}
          >
            <span className="brand-mark" aria-hidden="true">
              ᚠ
            </span>
            <span>
              Поиски Славы и Удачи
              <small>Лист искателя приключений · правила 3.3.22</small>
            </span>
          </a>
          <div className="header-actions">
            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
            >
              {theme === "dark" ? "Светлая тема" : "Тёмная тема"}
            </button>
          </div>
        </header>
        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button aria-label="Закрыть сообщение" onClick={() => setError("")}>
              ×
            </button>
          </div>
        )}
        <SaveProblem state={savedState} session={session} />
        <Errors
          errors={savedState.warnings}
          title="Восстановление данных"
        />
        {!c ? (
          <>
            {migration && savedState.migrationDismissed && (
              <div className="warning" role="status">
                <p>
                  Старое сохранение с несколькими персонажами ещё не
                  перенесено. Пока перенос не завершён, новый лист не будет
                  записан поверх старого.
                </p>
                <div className="toolbar">
                  <button onClick={() => session.showMigration()}>
                    Перенести старое сохранение
                  </button>
                </div>
              </div>
            )}
            <main id="workspace" className="welcome">
              <div className="welcome-title">
                <div className="ornament ornament--title" aria-hidden="true">
                  <span />
                </div>
                <h1>Поиски Славы и Удачи</h1>
                <p className="welcome-subtitle">Лист искателя приключений</p>
                <div className="ornament-rule ornament-rule--title" aria-hidden="true" />
                <p className="welcome-tagline">Слава ещё впереди.</p>
                <p className="welcome-intro">
                  Создайте человека с прошлым, знаниями и снаряжением — и
                  отправьте его навстречу неизвестному.
                </p>
                <div className="toolbar welcome-actions">
                  <button
                    className="primary"
                    onClick={() => createOnEmpty(false)}
                  >
                    Создать персонажа
                  </button>
                  <button onClick={() => createOnEmpty(true)}>
                    Пустой лист
                  </button>
                </div>
                <button className="text-button" onClick={openImport}>
                  Открыть персонажа из JSON
                </button>
              </div>
              <div className="welcome-notes">
                <p>
                  <b>Пять шагов</b>
                  <span>
                    Черты, происхождение с наследством, образование,
                    снаряжение и имя.
                  </span>
                </p>
                <p>
                  <b>На время кампании</b>
                  <span>
                    Ранения, обучение, имущество, магия, спутники и обещанные
                    деяния.
                  </span>
                </p>
                <p>
                  <b>Всегда под рукой</b>
                  <span>
                    Один лист в этом браузере и перенос отдельным файлом JSON.
                  </span>
                </p>
              </div>
            </main>
          </>
        ) : (
          <>
            <div className="character-bar">
              <div className="chapter-opening">
                <div className="ornament" aria-hidden="true">
                  <span />
                </div>
                <h1
                  className={c.mode === "creation" ? "page-title" : undefined}
                  aria-live="polite"
                >
                  {c.identity.name ||
                    (c.mode === "creation"
                      ? steps[step]
                      : "Искатель приключений")}
                </h1>
                <p className="character-meta">
                  {c.mode === "creation"
                    ? creationMetaText(c, step)
                    : [
                        ageText(c.age),
                        `${origins[c.generation.origin].name.toLowerCase()} происхождение`,
                        c.identity.community,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
                <div className="ornament-rule" aria-hidden="true" />
              </div>
              <div className="character-tools">
                {c.mode !== "creation" && (
                  <div className="dice-tool" aria-label="Быстрый бросок 2к6">
                    <button
                      onClick={() => {
                        const result = roll2d6();
                        setDice(result.join(" + ") + " = " + sum(result));
                      }}
                    >
                      Бросить 2к6
                    </button>
                    <output aria-live="polite">2к6: {dice || "—"}</output>
                  </div>
                )}
                <SheetMenu
                  onExport={exportCurrent}
                  onOpenFile={openImport}
                  onNew={() => setPendingAction("new")}
                  onBlank={() => setPendingAction("blank")}
                  onClear={() => setPendingAction("clear")}
                />
              </div>
            </div>
            {c.mode === "campaign" && (
              <Summary c={c} change={change} />
            )}
            {c.rulesVersion !== "3.3.22" && (
              <p className="warning">
                Персонаж отмечен версией правил {c.rulesVersion}. Расчёты
                приложения используют 3.3.22; исторически зафиксированные
                пределы сохраняются.
              </p>
            )}
            {c.mode === "creation" ? (
              <>
                <nav className="step-nav" aria-label="Этапы создания">
                  {steps.map((label, i) => (
                    <button
                      key={label}
                      aria-label={`${i + 1} ${label}`}
                      aria-current={step === i ? "step" : undefined}
                      className={step === i ? "active" : ""}
                      onClick={() =>
                        change((d) => {
                          setCreationStage(d, creationStages[i]);
                        })
                      }
                    >
                      <span>{i + 1}</span>
                      <span className="step-label-desktop">{label}</span>
                      <span className="step-label-mobile">
                        {["Черты", "Возраст", "Учёба", "Вещи", "Итог"][i]}
                      </span>
                      {i <= step && creationStepStatus(c)[i] && (
                        <small aria-hidden="true">✓</small>
                      )}
                    </button>
                  ))}
                </nav>
                <main
                  id="workspace"
                  className="creation-workspace"
                  key={`${c.id}:${savedState.sheetEpoch}`}
                >
                  {step === 0 && <TraitStep {...props} />}
                  {step === 1 && <OriginStep {...props} />}
                  {step === 2 && <CreationEducation {...props} />}
                  {step === 3 && <Inventory {...props} />}
                  {step === 4 && (
                    <>
                      <FinalIdentity {...props} />
                      <CreationReview {...props} />
                      <Errors
                        errors={characterWarnings(c)}
                        title="Рекомендации по снаряжению"
                      />
                    </>
                  )}
                  {(step !== 0 ||
                    c.generation.manual ||
                    rolledTraits(c).length > 0) && (
                    <Errors
                      errors={stageNotices}
                      title={
                        step === 4 ? "До завершения создания" : "На этом этапе"
                      }
                    />
                  )}
                  <div className="step-actions">
                    <button
                      disabled={step === 0}
                      onClick={() =>
                        change((d) => {
                          setCreationStage(d, creationStages[step - 1]);
                        })
                      }
                    >
                      ← Назад
                    </button>
                    {step < 4 ? (
                      <button
                        className="primary"
                        disabled={
                          creationStageErrors(c, c.creationStage).length > 0
                        }
                        onClick={() =>
                          change((d) => {
                            setCreationStage(d, creationStages[step + 1]);
                          })
                        }
                      >
                        Далее: {steps[step + 1]} →
                      </button>
                    ) : (
                      <button
                        className="primary"
                        disabled={creationErrors(c).length > 0}
                        onClick={() => {
                          change((d) => finishCreation(d));
                          setTab("sheet");
                        }}
                      >
                        Завершить создание персонажа
                      </button>
                    )}
                  </div>
                </main>
              </>
            ) : (
              <>
                <nav className="tab-bar" aria-label="Разделы листа">
                  {tabs
                    .filter(
                      ([id]) => id !== "magic" || arts(c).length > 0,
                    )
                    .map(([id, label]) => (
                      <button
                        key={id}
                        className={tab === id ? "active" : ""}
                        aria-current={tab === id ? "page" : undefined}
                        onClick={() => {
                          setTab(id);
                          setEducationMagic(false);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                </nav>
                <main
                  id="workspace"
                  key={`${c.id}:${tab}:${savedState.sheetEpoch}`}
                >
                  {tab === "sheet" && (
                    <Overview
                      {...props}
                      openInventory={() => setTab("inventory")}
                      openMagic={educationMagic}
                    />
                  )}
                  {tab === "inventory" && (
                    <>
                      <Inventory {...props} />
                      <details className="section details">
                        <summary>
                          Добавить животное или транспорт
                        </summary>
                        <Companions {...props} />
                      </details>
                    </>
                  )}
                  {tab === "magic" && (
                    <Magic
                      {...props}
                      openEducation={() => {
                        setTab("sheet");
                        setEducationMagic(true);
                      }}
                    />
                  )}
                </main>
              </>
            )}
          </>
        )}
        <footer className="footer">
          {/* Статус сохранения остаётся только для скринридеров и тестов. */}
          <p
            className="save-state visually-hidden"
            role="status"
            aria-live="polite"
          >
            <span data-save-state={savedState.state}>
              {savedState.state === "saved"
                ? "Сохранено в этом браузере"
                : savedState.state === "pending"
                  ? "Есть несохранённые изменения…"
                  : savedState.state === "conflict"
                    ? "Конфликт сохранений"
                    : savedState.state === "migration"
                      ? "Требуется перенос старого сохранения"
                      : "Ошибка сохранения"}
            </span>
            {status && <> · {status}</>}
          </p>
          <p>
            <a
              href="https://t.me/pcspeoplestoo"
              target="_blank"
              rel="noreferrer"
            >
              Автор правил · @pcspeoplestoo
            </a>{" "}
            ·{" "}
            <a
              href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY-NC-SA 4.0
            </a>{" "}
            ·{" "}
            <a
              href="https://github.com/dexius9669/fame-fortune_charsheet"
              target="_blank"
              rel="noreferrer"
            >
              Исходный код и документация
            </a>
          </p>
        </footer>
        <CharacterImportInput controller={importer} />
        <CharacterImportDialog controller={importer} snapshot={savedState} />
        {showMigrationDialog && migration && (
          <LegacySelectionDialog
            selection={migration}
            title="Перенос старого сохранения"
            intro={
              <>
                <p>
                  В старом сохранении найдено {migration.characters.length}{" "}
                  {charactersWord(migration.characters.length)}. Только
                  выбранный лист будет перенесён в новый формат и останется в
                  этом браузере; остальные записи локально не сохранятся.
                  При необходимости скачайте исходные данные.
                </p>
                {!migration.recommendedId && (
                  <p>
                    Старый активный персонаж не найден — выберите запись явно.
                  </p>
                )}
              </>
            }
            confirmLabel="Перенести выбранного"
            onConfirm={async (id) => {
              const ok = await session.confirmMigration(id);
              if (ok) {
                setError("");
                setStatus("Старое сохранение перенесено.");
                return true;
              }
              setError(session.getSnapshot().message);
              return false;
            }}
            onCancel={() => session.dismissMigration()}
            auxiliary={migrationAuxiliary}
            error={
              savedState.state === "error" ||
              savedState.state === "conflict"
                ? savedState.message
                : ""
            }
          />
        )}
        {pendingAction && c && (
          <ConfirmSheetDialog
            title={actionTitle}
            current={c}
            description={actionDescription}
            confirmLabel={actionConfirmLabel}
            onConfirm={() => {
              if (pendingAction === "clear") return clearCurrent();
              return startNew(pendingAction === "blank");
            }}
            onCancel={() => setPendingAction(null)}
            error={
              savedState.state === "error" ||
              savedState.state === "conflict"
                ? savedState.message
                : ""
            }
          />
        )}
      </div>
    </>
  );
}
