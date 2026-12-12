import { reconcileMagicItems } from "../engine/magic";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";
import { catalogs, type RuleSection } from "../data";
import {
  createCharacter,
  creationStages,
  newId,
  origins,
  traitNames,
  type Character,
} from "../model/character";
import { fmtDays, formatMoney, moneyValue, roll2d6, sum } from "../engine/core";
import {
  characterWarnings,
  creationErrors,
  creationStepStatus,
  creationStageErrors,
  setCreationStage,
  finishCreation,
} from "../engine/character";
import { educationResult, languageList } from "../engine/education";
import { arts, knownSpells } from "../engine/magic";
import { healthStatus, scores } from "../engine/equipment";
import {
  STORAGE_KEY,
  DAMAGED_KEY,
  THEME_KEY,
  download,
  exportBackup,
  exportCharacter,
  filename,
  importJson,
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
import {
  Errors,
  Field,
  Modal,
  Rule,
  Section,
  type ScreenProps,
} from "./shared";
import { ageText } from "./text";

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
type ImportResult = ReturnType<typeof importJson>;
type ImportChoice = "replace" | "copy" | "skip";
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
  const [ruleSections, setRuleSections] = useState<RuleSection[] | null>(null);
  const [referenceError, setReferenceError] = useState("");
  const loadReference = useCallback(() => {
    setReferenceError("");
    void import("../data/sections.json")
      .then((module) => setRuleSections(module.default))
      .catch(() =>
        setReferenceError(
          "Не удалось загрузить справочник. Проверьте соединение и повторите загрузку.",
        ),
      );
  }, []);
  const [pendingImport, setPendingImport] = useState<ImportResult | null>(null);
  const [importChoices, setImportChoices] = useState<
    Record<string, ImportChoice>
  >({});
  const [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [theme, setTheme] = useState(initialTheme),
    [tab, setTab] = useState("sheet"),
    [manage, setManage] = useState(false),
    [reference, setReference] = useState(false),
    [search, setSearch] = useState(""),
    [dice, setDice] = useState("");
  const importRef = useRef<HTMLInputElement>(null),
    c =
      repo.characters.find((x) => x.id === repo.activeId) ?? repo.characters[0];
  const step = c ? creationStages.indexOf(c.creationStage) : 0;
  // A new screen starts at its own beginning: never inherit the previous scroll.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, c?.id, c?.creationStage, c?.mode]);
  useEffect(() => {
    if (reference && !ruleSections) loadReference();
  }, [reference, ruleSections, loadReference]);
  useEffect(() => {
    const open = (event: Event) => {
      setSearch((event as CustomEvent<string>).detail);
      setReference(true);
    };
    window.addEventListener("psiu:reference", open);
    return () => window.removeEventListener("psiu:reference", open);
  }, []);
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
  const add = (manual = false) => {
    const character = createCharacter(manual);
    session.edit((current) => ({
      ...current,
      activeId: character.id,
      characters: [...current.characters, character],
    }));
    setTab("sheet");
    setManage(false);
  };
  const props: ScreenProps = { c, change, notice: setStatus };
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
      setManage(false);
      setTab("sheet");
      setStatus(
        imported ? `Данные JSON приняты: ${imported}.` : "Импорт пропущен.",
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
      const previous = session.previous();
      setPendingImport({
        characters: previous.characters,
        activeId: previous.activeId,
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
  const dateText = (date: string) =>
    Number.isNaN(Date.parse(date))
      ? "дата неизвестна"
      : new Date(date).toLocaleString("ru-RU");
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* Theme remains available for this visit. */
    }
  };
  const refs = (ruleSections ?? []).filter(
    (x) =>
      x.depth >= 3 &&
      x.body &&
      (!search || x.title.toLowerCase().includes(search.toLowerCase())),
  );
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
              <small>Лист искателя приключений · правила 3.3.16</small>
            </span>
          </a>
          <div className="header-actions">
            <button onClick={() => setReference(true)}>Справочник</button>
            <button onClick={() => setManage(true)}>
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
        {(savedState.state === "error" || savedState.state === "conflict") && (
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
        )}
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
                <button className="primary" onClick={() => add()}>
                  Создать персонажа
                </button>
                <button onClick={() => add(true)}>Пустой лист</button>
              </div>
              <button
                className="text-button"
                onClick={() => importRef.current?.click()}
              >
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
            {c.rulesVersion !== "3.3.16" && (
              <p className="warning">
                Персонаж отмечен версией правил {c.rulesVersion}. Расчёты
                приложения используют 3.3.16; исторически зафиксированные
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
                      <CreationReview {...props} />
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
        {reference && (
          <Modal
            title="Справочник правил 3.3.16"
            close={() => setReference(false)}
          >
            <Field
              label="Поиск раздела правил"
              value={search}
              onChange={setSearch}
            />
            {!ruleSections && (
              <p role="status">{referenceError || "Загрузка справочника…"}</p>
            )}
            {referenceError && (
              <button onClick={loadReference}>
                Повторить загрузку справочника
              </button>
            )}
            {refs.map((x) => (
              <Rule key={x.line} title={x.title} body={x.body} line={x.line} />
            ))}
          </Modal>
        )}
        {pendingImport && (
          <Modal
            title={
              pendingImport.format === "backup"
                ? "Импорт резервной копии"
                : "Персонаж уже существует"
            }
            close={() => setPendingImport(null)}
          >
            {conflicts.map((incoming) => {
              const existing = repo.characters.find(
                (c) => c.id === incoming.id,
              )!;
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
                        <option value="copy">
                          Импортировать отдельную копию
                        </option>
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
              <button onClick={() => setPendingImport(null)}>
                Пропустить файл
              </button>
            </div>
            {pendingImport.format === "backup" && (
              <>
                <p>
                  Полное восстановление заменит текущий набор (
                  {repo.characters.length}) Персонажами из копии (
                  {pendingImport.characters.length}), сохранив её активного
                  Персонажа. Предыдущее состояние останется доступно для
                  восстановления.
                </p>
                <div className="toolbar">
                  <button
                    onClick={() =>
                      download(
                        "psiu-before-restore.json",
                        exportBackup(session.getSnapshot().repository),
                      )
                    }
                  >
                    Скачать текущий набор перед заменой
                  </button>
                  <button
                    onClick={() => {
                      if (
                        !confirm(
                          "Заменить весь текущий набор Персонажей этой резервной копией?",
                        )
                      )
                        return;
                      session.restore(
                        pendingImport.characters,
                        pendingImport.activeId,
                      );
                      setPendingImport(null);
                      setManage(false);
                      setTab("sheet");
                      setStatus("Данные резервной копии приняты.");
                    }}
                  >
                    Восстановить всю копию
                  </button>
                </div>
              </>
            )}
          </Modal>
        )}
        {manage && !pendingImport && (
          <Modal title="Ваши персонажи" close={() => setManage(false)}>
            <div className="toolbar">
              <button className="primary" onClick={() => add()}>
                Создать персонажа
              </button>
              <button onClick={() => add(true)}>Пустой лист</button>
              <button onClick={() => importRef.current?.click()}>
                Импорт JSON
              </button>
            </div>
            <details>
              <summary>Резервная копия и восстановление</summary>
              <div className="toolbar">
                <button
                  onClick={() =>
                    download("psiu-backup.json", exportBackup(repo))
                  }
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
                    setManage(false);
                    setTab("sheet");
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
                        const rest = repo.characters.filter(
                          (y) => y.id !== x.id,
                        );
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
        )}
      </div>
    </>
  );
}
function CreationReview({ c, change }: ScreenProps) {
  const edu = educationResult(c);
  return (
    <Section title="Проверьте готового персонажа">
      <div className="toolbar">
        {steps.slice(0, 4).map((label, i) => (
          <button
            key={label}
            onClick={() =>
              change((d) => setCreationStage(d, creationStages[i]))
            }
          >
            Изменить: {label}
          </button>
        ))}
      </div>
      <dl className="review">
        <dt>Черты</dt>
        <dd>
          {Object.entries(scores(c))
            .map(
              ([key, v]) =>
                `${traitNames[key as keyof typeof traitNames]} ${v}`,
            )
            .join(" · ")}
        </dd>
        <dt>Профессии и подготовка</dt>
        <dd>
          {edu.entries
            .map((x) => x.course.name + (x.complete ? "" : " (не завершено)"))
            .join("; ") || "Нет законченных курсов"}
        </dd>
        <dt>Образование</dt>
        <dd>
          Использовано: {fmtDays(edu.spent)}. Всего: {fmtDays(edu.budget.total)}
          . Остаток {fmtDays(Math.max(0, edu.remaining))} после завершения
          теряется.
        </dd>
        <dt>Языки</dt>
        <dd>
          {languageList(c)
            .map((x) => x.name + (x.literate ? " (письмо)" : ""))
            .join(", ")}
        </dd>
        <dt>Магические формулы</dt>
        <dd>{knownSpells(c).length}</dd>
        <dt>Оружейная подготовка</dt>
        <dd>
          {Object.entries(edu.weaponModifiers)
            .map(
              ([key, v]) =>
                `${catalogs.courses.find((x) => x.weapon === key)?.name ?? key}: ${v > 0 ? "+" : ""}${v}`,
            )
            .join("; ") || "Без подготовки: −1"}
        </dd>
        <dt>Имущество</dt>
        <dd>
          {c.items
            .filter((x) => x.status === "owned")
            .map((x) => `${x.name} ×${x.quantity}`)
            .join("; ") || "Нет"}
        </dd>
        <dt>Остаток денег</dt>
        <dd>{formatMoney(moneyValue(c.money))}</dd>
      </dl>
    </Section>
  );
}
