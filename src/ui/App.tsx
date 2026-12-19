import { reconcileMagicItems, arts } from "../engine/magic";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";
import { creationStages, origins, type Character } from "../model/character";
import { roll2d6, sum } from "../engine/core";
import {
  characterWarnings,
  creationErrors,
  creationStepStatus,
  creationStageErrors,
  setCreationStage,
  finishCreation,
} from "../engine/character";
import { educationResult } from "../engine/education";
import { healthStatus } from "../engine/equipment";
import {
  STORAGE_KEY,
  THEME_KEY,
  download,
  exportBackup,
  exportCharacter,
  filename,
  type Repository,
} from "../storage";
import { RepositorySession } from "../storage/session";
import { Education } from "./EducationBuilder";
import { Inventory } from "./Inventory";
import { Overview } from "./PlaySheet";
import { TraitStep, OriginStep, FinalIdentity } from "./Generation";
import { Summary } from "./Sheet";
import { Magic } from "./Magic";
import { Companions, Records } from "./Campaign";
import { Errors, type ScreenProps } from "./shared";
import { ageText } from "./text";
import {
  CharacterManagerDialog,
  useCharacterManager,
} from "./app/CharacterManager";
import {
  RepositoryImportInput,
  RepositoryImportDialog,
  useRepositoryImport,
} from "./app/RepositoryImport";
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
  ["education", "Образование"],
  ["magic", "Магия"],
  ["records", "Журнал"],
];
function initialTheme() {
  try {
    return localStorage.getItem(THEME_KEY) ?? "dark";
  } catch {
    return "dark";
  }
}
export function App() {
  const [session] = useState(() => new RepositorySession());
  const savedState = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
  );
  const repo = savedState.repository;
  const [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [importWarnings, setImportWarnings] = useState<string[]>([]),
    [theme, setTheme] = useState(initialTheme),
    [tab, setTab] = useState("sheet"),
    [dice, setDice] = useState("");
  const characters = useCharacterManager(session, () => setTab("sheet"));
  const importer = useRepositoryImport(
    session,
    (message, warnings = []) => {
      characters.close();
      setTab("sheet");
      setStatus(message);
      setImportWarnings(warnings);
    },
    setError,
  );
  const c =
    repo.characters.find((x) => x.id === repo.activeId) ?? repo.characters[0];
  const step = c ? creationStages.indexOf(c.creationStage) : 0;
  // A new screen starts at its own beginning: never inherit the previous scroll.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, c?.id, c?.creationStage, c?.mode]);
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
  document.documentElement.dataset.theme = theme;
  const persist = (next: Repository, recoveryPoint = false) =>
    session.edit(() => next, recoveryPoint);
  const change = (fn: (draft: Character) => void) => {
    if (!c) return;
    try {
      const current = session.getSnapshot().repository;
      const active =
        current.characters.find((x) => x.id === current.activeId) ??
        current.characters[0];
      if (!active) return;
      const draft = structuredClone(active);
      fn(draft);
      reconcileMagicItems(draft);
      if (draft.mode === "campaign" && healthStatus(draft) === "Погиб")
        draft.vitals.dead = true;
      draft.updatedAt = new Date().toISOString();
      draft.revision++;
      persist({
        ...current,
        characters: current.characters.map((x) =>
          x.id === draft.id ? draft : x,
        ),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const props: ScreenProps = { c, change, notice: setStatus };
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* Theme remains available for this visit. */
    }
  };
  const appScreen = !c
    ? "sheet"
    : c.mode === "creation"
      ? step === 2 || step === 3
        ? "catalog"
        : "creation"
      : tab === "inventory"
        ? "inventory"
        : tab === "education"
          ? "catalog"
          : "sheet";
  const professions = c
    ? educationResult(c)
        .entries.filter((x) => x.complete && x.course.category === "Профессии")
        .map((x) => x.course.name)
    : [];
  const closeActionMenu = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button"))
      event.currentTarget.closest("details")?.removeAttribute("open");
  };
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
            <button onClick={characters.show}>
              Персонажи <span className="count">{repo.characters.length}</span>
            </button>
            <button
              onClick={toggleTheme}
              aria-label={
                theme === "dark"
                  ? "Включить светлую тему"
                  : "Включить тёмную тему"
              }
            >
              {theme === "dark" ? "☼" : "☾"}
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
        <SaveProblem
          state={savedState}
          session={session}
          restorePrevious={importer.restorePrevious}
        />
        <Errors
          errors={[...savedState.warnings, ...importWarnings]}
          title="Восстановление данных"
        />
        {!c ? (
          <main id="workspace" className="welcome">
            <div className="welcome-title">
              <p className="eyebrow">Начало приключения</p>
              <h1>Слава ещё впереди.</h1>
              <p>
                Создайте человека с прошлым, знаниями и снаряжением — и
                отправьте его навстречу неизвестному.
              </p>
              <div className="toolbar">
                <button className="primary" onClick={() => characters.add()}>
                  Создать персонажа
                </button>
                <button onClick={() => characters.add(true)}>
                  Пустой лист
                </button>
              </div>
              <button className="text-button" onClick={importer.openFile}>
                Открыть персонажа из JSON
              </button>
            </div>
            <div className="welcome-notes">
              <p>
                <b>Пять шагов</b>
                <span>
                  Черты, происхождение с наследством, образование, снаряжение и
                  имя.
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
                <span>Сохранение в этом браузере и резервная копия JSON.</span>
              </p>
            </div>
          </main>
        ) : (
          <>
            <div className="character-bar">
              <div>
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
                    ? [
                        `Создание персонажа · шаг ${step + 1} из ${steps.length}`,
                        ageText(c.age),
                        `${origins[c.generation.origin].name.toLowerCase()} происхождение`,
                      ].join(" · ")
                    : [
                        professions.join(" · ") || "Искатель приключений",
                        ageText(c.age),
                        `${origins[c.generation.origin].name.toLowerCase()} происхождение`,
                        c.identity.community,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
              </div>
              <div className="character-tools">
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
                <details className="action-menu character-menu">
                  <summary aria-label="Действия персонажа">Действия</summary>
                  <div className="action-menu-panel" onClick={closeActionMenu}>
                    <button
                      onClick={() =>
                        download(
                          filename(c.identity.name) + ".json",
                          exportCharacter(c),
                        )
                      }
                    >
                      Экспорт JSON
                    </button>
                  </div>
                </details>
              </div>
            </div>
            {c.mode === "campaign" && <Summary c={c} />}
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
                <main id="workspace" className="creation-workspace" key={c.id}>
                  {step === 0 && <TraitStep {...props} />}
                  {step === 1 && <OriginStep {...props} />}
                  {step === 2 && <Education {...props} />}
                  {step === 3 && <Inventory {...props} />}
                  {step === 4 && (
                    <>
                      <FinalIdentity {...props} />
                      <CreationReview {...props} steps={steps} />
                      <Errors
                        errors={characterWarnings(c)}
                        title="Рекомендации по снаряжению"
                      />
                    </>
                  )}
                  {(step !== 0 ||
                    c.generation.manual ||
                    Object.keys(c.generation.traitRolls).length > 0) && (
                    <Errors
                      errors={creationStageErrors(c, c.creationStage)}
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
                    .filter(([id]) => id !== "magic" || arts(c).length > 0)
                    .map(([id, label]) => (
                      <button
                        key={id}
                        className={tab === id ? "active" : ""}
                        aria-current={tab === id ? "page" : undefined}
                        onClick={() => setTab(id)}
                      >
                        {label}
                      </button>
                    ))}
                </nav>
                <main id="workspace" key={c.id + "-" + tab}>
                  {tab === "sheet" && (
                    <Overview
                      {...props}
                      openInventory={() => setTab("inventory")}
                    />
                  )}
                  {tab === "education" && (
                    <Education {...props} openMagic={() => setTab("magic")} />
                  )}
                  {tab === "inventory" && (
                    <>
                      <Inventory {...props} />
                      <details className="section details">
                        <summary>
                          Добавить спутника или другого носильщика
                        </summary>
                        <Companions {...props} />
                      </details>
                    </>
                  )}
                  {tab === "magic" && <Magic {...props} />}
                  {tab === "records" && <Records {...props} />}
                </main>
              </>
            )}
          </>
        )}
        <footer className="footer">
          <p className="save-state" role="status" aria-live="polite">
            <span data-save-state={savedState.state}>
              {savedState.state === "saved"
                ? "Сохранено в этом браузере"
                : savedState.state === "pending"
                  ? "Есть несохранённые изменения…"
                  : savedState.state === "conflict"
                    ? "Конфликт сохранений"
                    : "Ошибка сохранения"}
            </span>
            {status && <> · {status}</>}
          </p>
          <p>
            Данные хранятся в этом браузере. Это не облачная синхронизация.{" "}
            <button
              className="text-button"
              onClick={() => download("psiu-backup.json", exportBackup(repo))}
            >
              Скачать резервную копию
            </button>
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
        <RepositoryImportInput controller={importer} />
        <RepositoryImportDialog controller={importer} />
        <CharacterManagerDialog
          session={session}
          repo={repo}
          manager={characters}
          hidden={!!importer.pendingImport}
          importActions={importer}
          onActivate={() => setTab("sheet")}
        />
      </div>
    </>
  );
}
