import { useRef, useState } from "react";
import { catalogs } from "../data";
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
  BACKUP_KEY,
  STORAGE_KEY,
  THEME_KEY,
  download,
  exportBackup,
  exportCharacter,
  filename,
  importJson,
  loadRepository,
  saveRepository,
  type Repository,
} from "../storage";
import { Identity } from "./Identity";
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
import { PrintSheet } from "../print/PrintSheet";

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
const initial = loadRepository();
function initialTheme() {
  try {
    return localStorage.getItem(THEME_KEY) ?? "dark";
  } catch {
    return "dark";
  }
}
export function App() {
  const [repo, setRepo] = useState<Repository>(initial.repository),
    [storageRevision, setStorageRevision] = useState(
      initial.repository.revision,
    ),
    [error, setError] = useState(initial.error),
    [status, setStatus] = useState(""),
    [theme, setTheme] = useState(initialTheme),
    [tab, setTab] = useState("sheet"),
    [compact, setCompact] = useState(true),
    [manage, setManage] = useState(false),
    [reference, setReference] = useState(false),
    [search, setSearch] = useState(""),
    [dice, setDice] = useState("");
  const importRef = useRef<HTMLInputElement>(null),
    c =
      repo.characters.find((x) => x.id === repo.activeId) ?? repo.characters[0];
  const step = c ? creationStages.indexOf(c.creationStage) : 0;
  const [recoveryRaw, setRecoveryRaw] = useState(
    initial.error ? initial.raw : "",
  );
  document.documentElement.dataset.theme = theme;
  const persist = (next: Repository) => {
    setRepo(next);
    try {
      const saved = saveRepository(next, storageRevision);
      setRepo(saved);
      setStorageRevision(saved.revision);
      setError("");
      setStatus("Сохранено в этом браузере");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const change = (fn: (draft: Character) => void) => {
    if (!c) return;
    try {
      const draft = structuredClone(c);
      fn(draft);
      if (draft.mode === "campaign" && healthStatus(draft) === "Погиб")
        draft.vitals.dead = true;
      draft.updatedAt = new Date().toISOString();
      draft.revision++;
      persist({
        ...repo,
        characters: repo.characters.map((x) => (x.id === draft.id ? draft : x)),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const add = (manual = false) => {
    const character = createCharacter(manual);
    persist({
      ...repo,
      activeId: character.id,
      characters: [...repo.characters, character],
    });
    setTab("sheet");
    setManage(false);
  };
  const print = (short: boolean) => {
    setCompact(short);
    void document.fonts.ready.then(() => {
      setTimeout(() => window.print(), 100);
    });
  };
  const props: ScreenProps = { c, change, notice: setStatus };
  const importFile = async (file: File) => {
    try {
      const result = importJson(await file.text(), repo.characters);
      if (!result.characters.length) throw new Error("В файле нет персонажей.");
      persist({
        ...repo,
        activeId: result.characters[0].id,
        characters: [...repo.characters, ...result.characters],
      });
      setTab("sheet");
      setStatus(
        `Импортировано: ${result.characters.length}. Отдельных копий при совпадении идентификатора: ${result.copies}.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* Theme remains available for this visit. */
    }
  };
  const refs = catalogs.sections.filter(
    (x) =>
      x.depth >= 3 &&
      x.body &&
      (!search || x.title.toLowerCase().includes(search.toLowerCase())),
  );
  return (
    <>
      <div className="app-shell">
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
              <small>Лист искателя приключений · правила 3.3.15</small>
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
        {recoveryRaw && (
          <div className="warning">
            <p>Исходная локальная запись сохранена для восстановления.</p>
            <div className="toolbar">
              <button
                onClick={() =>
                  download("psiu-recovery.txt", recoveryRaw, "text/plain")
                }
              >
                Скачать исходную запись
              </button>
              <button
                onClick={() => {
                  try {
                    const backup = localStorage.getItem(BACKUP_KEY);
                    if (!backup)
                      throw new Error("Предыдущей резервной записи нет.");
                    const restored = loadRepository({ getItem: () => backup });
                    if (restored.error) throw new Error(restored.error);
                    localStorage.setItem(STORAGE_KEY, backup);
                    setRepo(restored.repository);
                    setStorageRevision(restored.repository.revision);
                    setRecoveryRaw("");
                    setError("");
                  } catch (e) {
                    setError(String(e));
                  }
                }}
              >
                Восстановить предыдущую копию
              </button>
              <button
                onClick={() => {
                  if (
                    confirm(
                      "Очистить повреждённое сохранение? Сначала скачайте исходную запись.",
                    )
                  ) {
                    localStorage.removeItem(STORAGE_KEY);
                    setStorageRevision(0);
                    setRecoveryRaw("");
                    setError("");
                  }
                }}
              >
                Очистить повреждённую запись
              </button>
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
                <span>
                  Сохранение в этом браузере, резервная копия JSON и печатный
                  лист A4.
                </span>
              </p>
            </div>
          </main>
        ) : (
          <>
            <div className="character-heading">
              <div>
                <p className="eyebrow">
                  {c.mode === "creation"
                    ? `Создание персонажа · шаг ${step + 1} из 5`
                    : "Кампания"}
                </p>
                <h1>
                  {c.identity.name ||
                    (c.mode === "creation"
                      ? steps[step]
                      : "Искатель приключений")}
                </h1>
                <p>
                  {c.age} лет ·{" "}
                  {origins[c.generation.origin].name.toLowerCase()}{" "}
                  происхождение
                  {c.identity.community ? " · " + c.identity.community : ""}
                </p>
              </div>
              <div className="toolbar">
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
                <details className="print-menu">
                  <summary>Печать / PDF</summary>
                  <button onClick={() => print(true)}>Компактный лист</button>
                  <button onClick={() => print(false)}>Полный лист</button>
                </details>
              </div>
            </div>
            {c.mode === "campaign" && <Summary c={c} />}
            {c.rulesVersion !== "3.3.15" && (
              <p className="warning">
                Персонаж отмечен версией правил {c.rulesVersion}. Расчёты
                приложения используют 3.3.15; исторически зафиксированные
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
              <div className="workspace-grid">
                <aside className="sidebar">
                  <nav aria-label="Разделы листа">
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
                  <div className="dice-tool">
                    <button
                      onClick={() => {
                        const result = roll2d6();
                        setDice(result.join(" + ") + " = " + sum(result));
                      }}
                    >
                      Бросить 2к6
                    </button>
                    <output aria-live="polite">{dice || "—"}</output>
                  </div>
                  <p className="micro">
                    Бросок Атаки 8+ · Бросок Защиты 9+
                    <br />
                    Каждое деяние имеет последствия.
                  </p>
                </aside>
                <main id="workspace" key={c.id + "-" + tab}>
                  {tab === "sheet" && (
                    <Overview
                      {...props}
                      openMagic={() => setTab("magic")}
                      openInventory={() => setTab("inventory")}
                    />
                  )}
                  {tab === "identity" && <Identity {...props} />}
                  {tab === "education" && <Education {...props} />}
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
                  {tab === "companions" && <Companions {...props} />}
                  {tab === "records" && <Records {...props} />}
                  {tab === "reference" && (
                    <Section title="Справочник правил 3.3_15">
                      <Field
                        label="Поиск раздела правил"
                        value={search}
                        onChange={setSearch}
                      />
                      <p className="micro">
                        Дословные разделы предоставленного автором файла. В
                        исходной шапке сохранилась отметка 3.3.14; используется
                        содержимое файла 15-й версии.
                      </p>
                      {refs.map((x) => (
                        <Rule
                          key={x.line}
                          title={x.title}
                          body={x.body}
                          line={x.line}
                        />
                      ))}
                    </Section>
                  )}
                </main>
              </div>
            )}
          </>
        )}
        <footer className="footer">
          <p className="save-state" role="status" aria-live="polite">
            {status}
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
            title="Справочник правил 3.3.15"
            close={() => setReference(false)}
          >
            <Field
              label="Поиск раздела правил"
              value={search}
              onChange={setSearch}
            />
            {refs.map((x) => (
              <Rule key={x.line} title={x.title} body={x.body} line={x.line} />
            ))}
          </Modal>
        )}
        {manage && (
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
                    · {x.age} лет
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
                          `Удалить «${x.identity.name || "Без имени"}»? Сначала сохраните JSON, если нужна резервная копия.`,
                        )
                      ) {
                        const rest = repo.characters.filter(
                          (y) => y.id !== x.id,
                        );
                        persist({
                          ...repo,
                          characters: rest,
                          activeId: rest[0]?.id ?? "",
                        });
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
      {c && <PrintSheet c={c} compact={compact} />}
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
          {fmtDays(edu.spent)} из {fmtDays(edu.budget.total)}. Остаток{" "}
          {fmtDays(Math.max(0, edu.remaining))} после завершения теряется.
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
