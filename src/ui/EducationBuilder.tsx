import { useEffect, useState } from "react";
import { catalogs } from "../data";
import type { Course } from "../data";
import type { Character } from "../model/character";
import { fmtDays, plus } from "../engine/core";
import { educationResult, languageList } from "../engine/education";
import {
  courseSummary,
  defaultTopic,
  educationOffer,
  includedTraining,
  needsTopic,
} from "../presentation/education";
import { Education as EducationEditor } from "./Education";
import { Magic } from "./Magic";
import { InitialMagic } from "./InitialMagic";
import {
  Check,
  Errors,
  Field,
  Modal,
  Rule,
  Section,
  Select,
  type ScreenProps,
} from "./shared";

const categories = [
  "Все",
  "Профессии",
  "Оружие",
  "Умения",
  "Ремёсла",
  "Языки",
  "Магия",
];
function matchesCategory(course: Course, category: string) {
  return (
    category === "Все" ||
    (category === "Языки" && ["literacy", "language"].includes(course.id)) ||
    (category === "Ремёсла" && course.category === "Ремёсла и занятия") ||
    (category === "Умения" &&
      ["Общее образование", "Физическая и военная подготовка"].includes(
        course.category,
      )) ||
    course.category === category
  );
}
export function Education(props: ScreenProps) {
  const { c, change, notice } = props;
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("Все"),
    [availableOnly, setAvailableOnly] = useState(true);
  const [configure, setConfigure] = useState<Course | null>(null),
    [topic, setTopic] = useState(""),
    [partial, setPartial] = useState(false),
    [fae, setFae] = useState(false),
    [advanced, setAdvanced] = useState(false);
  const [compact, setCompact] = useState(
    () => matchMedia("(max-width: 900px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(max-width: 900px)");
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const education = educationResult(c),
    creation = c.mode === "creation";
  const approve = (d: Character, v: boolean) => {
    d.generation.educationApproved = v;
    for (const e of d.education) if (e.initial) e.requirementsConfirmed = v;
  };
  const offerFor = (course: Course, topic?: string, half = false) =>
    educationOffer(c, course, topic, half);
  const rows = catalogs.courses.filter((course) => {
    if (
      !matchesCategory(course, category) ||
      !`${course.name} ${courseSummary(course)}`
        .toLocaleLowerCase("ru")
        .includes(query.toLocaleLowerCase("ru"))
    )
      return false;
    if (!availableOnly) return true;
    const o = offerFor(course),
      h = course.weapon ? offerFor(course, undefined, true) : null;
    return (
      o.available ||
      h?.available ||
      (needsTopic(course.id) &&
        !o.same &&
        !o.plan.duplicate &&
        !o.budgetError &&
        o.errors.every((x) =>
          /Укажите язык|сначала необходимо знать устный язык/.test(x),
        ))
    );
  });
  const add = (
    course: Course,
    value = defaultTopic(c, course.id),
    half = false,
  ) => {
    change((d) => {
      const offer = educationOffer(d, course, value, half);
      if (!offer.available) throw new Error(offer.reason);
      if (needsTopic(course.id) && !value.trim())
        throw new Error("Укажите необходимые сведения об этом курсе.");
      offer.entry.requirementsConfirmed = creation
        ? d.generation.educationApproved
        : false;
      if (creation) approve(d, false);
      d.education.push(offer.entry);
    });
    setConfigure(null);
    notice(
      creation
        ? `Добавлено: ${course.name}. Бюджет пересчитан.`
        : `Начато обучение: ${course.name}. Условия и прогресс доступны в дополнительных настройках.`,
    );
  };
  const choose = (course: Course, half = false) => {
    if (needsTopic(course.id)) {
      setConfigure(course);
      setTopic(defaultTopic(c, course.id));
      setPartial(half);
    } else add(course, defaultTopic(c, course.id), half);
  };
  const remaining = Math.max(0, education.remaining);
  return (
    <>
      <Section
        title={
          creation
            ? "Выберите, чему вы научились"
            : "Знания и дальнейшее обучение"
        }
      >
        <p className="hint">
          Программа определяет приобретаемые умения. Наставника и обстоятельства
          обучения согласуйте с Рефери
          {creation
            ? " один раз для всего начального образования"
            : " перед началом курса"}
          .
        </p>
        {creation && (
          <div className="mobile-education-budget">
            <span>
              Осталось <b>{fmtDays(education.remaining)}</b>
            </span>
            <a href="#selected-education">
              Выбрано: {education.entries.length}
            </a>
          </div>
        )}
        <div className="education-builder">
          <div className="education-catalog">
            <Field
              label="Поиск обучения"
              value={query}
              onChange={setQuery}
              placeholder="Егерь, плавание, ручной топор…"
            />
            <div
              className="filter-tabs"
              role="group"
              aria-label="Категории обучения"
            >
              {categories.map((x) => (
                <button
                  key={x}
                  aria-pressed={category === x}
                  onClick={() => setCategory(x)}
                >
                  {x}
                </button>
              ))}
            </div>
            <Check
              label="Только доступное обучение"
              value={availableOnly}
              onChange={setAvailableOnly}
            />
            {category === "Магия" && (
              <p className="hint">
                Для начала искусства нужен Ум 10. Условия наставничества и
                традиции проверяются отдельно.
              </p>
            )}
            <div className="catalog-list" aria-label="Каталог обучения">
              {rows.map((course) => {
                const o = offerFor(course),
                  half = course.weapon
                    ? offerFor(course, undefined, true)
                    : null;
                const contextAvailable =
                  needsTopic(course.id) &&
                  !o.same &&
                  !o.plan.duplicate &&
                  !o.budgetError &&
                  o.errors.every((x) =>
                    /Укажите язык|сначала необходимо знать устный язык/.test(x),
                  );
                return (
                  <article
                    className="course-catalog-row"
                    key={course.id}
                    data-course={course.id}
                  >
                    <div>
                      <h3>{course.name}</h3>
                      <p className="course-summary">{courseSummary(course)}</p>
                      <small
                        className={o.same || o.plan.duplicate ? "positive" : ""}
                      >
                        {contextAvailable ||
                        (o.reason === "Доступно" && needsTopic(course.id))
                          ? "Нужно уточнение"
                          : o.reason}
                      </small>
                      <details className="course-more">
                        <summary>Подробнее</summary>
                        <p>{course.requirements}</p>
                        <p>{o.plan.reason}</p>
                        <Rule
                          title="Первоисточник: полный текст правила"
                          body={course.body}
                          line={course.line}
                        />
                      </details>
                    </div>
                    <div className="course-cost">
                      {o.plan.days < o.plan.fullDays && !o.plan.duplicate && (
                        <small>
                          <s>{fmtDays(o.plan.fullDays)}</s>
                        </small>
                      )}
                      <b>
                        {o.plan.duplicate ? "Включено" : fmtDays(o.plan.days)}
                      </b>
                      <button
                        aria-label={`Добавить: ${course.name}`}
                        disabled={!o.available && !contextAvailable}
                        onClick={() => choose(course)}
                      >
                        {needsTopic(course.id) ? "Выбрать" : "+ Добавить"}
                      </button>
                      {creation && half && !o.same && !o.plan.duplicate && (
                        <button
                          className="text-button"
                          aria-label={`Частичная подготовка: ${course.name}`}
                          disabled={!half.available}
                          onClick={() => choose(course, true)}
                        >
                          Половина: {fmtDays(half.half)} · БА 0
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
              {!rows.length && (
                <p className="empty">
                  Обучения по этим условиям нет. Измените поиск или отключите
                  фильтр доступности, чтобы увидеть причины.
                </p>
              )}
            </div>
            <button onClick={() => setFae(!fae)} aria-expanded={fae}>
              {creation
                ? "Начальное искусство фэйри"
                : "Сверхъестественное обучение"}
            </button>
          </div>
          <aside
            id="selected-education"
            className="education-selection"
            aria-label="Выбранное образование"
          >
            <details className="mobile-selection-disclosure" open={!compact}>
              <summary>
                Выбранное образование · {education.entries.length}
              </summary>
              <div className="budget-sticky">
                <h3>
                  {creation ? "Начальное образование" : "Ваша подготовка"}
                </h3>
                {creation && (
                  <>
                    <div className="budget-values">
                      <span>
                        Всего <b>{fmtDays(education.budget.total)}</b>
                      </span>
                      <span>
                        Использовано <b>{fmtDays(education.spent)}</b>
                      </span>
                      <span className={education.remaining < 0 ? "danger" : ""}>
                        Осталось <b>{fmtDays(education.remaining)}</b>
                      </span>
                    </div>
                    <progress
                      aria-label="Использование начального образования"
                      value={Math.min(education.budget.total, education.spent)}
                      max={education.budget.total || 1}
                    />
                  </>
                )}
                <details className="selected-courses" open>
                  <summary>
                    Выбрано программ: {education.entries.length}
                  </summary>
                  {!education.entries.length && (
                    <p className="hint">
                      Добавляйте обучение из каталога. Включённые умения учтутся
                      автоматически.
                    </p>
                  )}
                  {education.entries.map(
                    ({ entry, course, complete, spent, plan, errors }) => (
                      <div key={entry.id} className="selected-course">
                        <div>
                          <b>{course.name}</b>
                          {entry.topic && <small>{entry.topic}</small>}
                          <small>
                            {complete ? "Освоено" : "Не завершено"} ·{" "}
                            {fmtDays(creation ? spent : entry.assignedDays)}
                          </small>
                          {plan.reason !== "Полный курс" && (
                            <small>{plan.reason}</small>
                          )}
                          {errors
                            .filter((x) => !x.startsWith("Подтвердите наличие"))
                            .map((e) => (
                              <small className="danger" key={e}>
                                {e}
                              </small>
                            ))}
                        </div>
                        <button
                          aria-label={`Удалить курс ${course.name}`}
                          onClick={() => {
                            change((d) => {
                              d.education = d.education.filter(
                                (x) => x.id !== entry.id,
                              );
                              if (creation) approve(d, false);
                            });
                            notice(
                              "Программа удалена. Сроки зависимых курсов и бюджет пересчитаны; проверьте оставшееся время.",
                            );
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ),
                  )}
                </details>
                {creation && (
                  <>
                    <p className="micro">
                      {remaining > 0
                        ? `Остаток ${fmtDays(remaining)} при завершении создания теряется. Расходовать всё не обязательно.`
                        : "Всё доступное время распределено."}
                    </p>
                    <Check
                      label="Начальное образование согласовано с Рефери"
                      value={c.generation.educationApproved}
                      onChange={(v) => change((d) => approve(d, v))}
                    />
                  </>
                )}
              </div>
              <details className="included-training">
                <summary>Что входит в образование</summary>
                <ul>
                  {includedTraining(c).map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <p>
                  Оружие:{" "}
                  {Object.entries(education.weaponModifiers)
                    .map(
                      ([id, n]) =>
                        `${catalogs.courses.find((x) => x.weapon === id)?.name ?? id}: ${plus(n)}`,
                    )
                    .join("; ") || "без подготовки −1"}
                  .
                </p>
                <p>
                  Языки:{" "}
                  {languageList(c)
                    .map(
                      (x) =>
                        `${x.name}${x.literate ? " (речь и письмо)" : " (устно)"}`,
                    )
                    .join(", ")}
                  .
                </p>
              </details>
            </details>
          </aside>
        </div>
      </Section>
      <InitialMagic {...props} showFae={fae} />
      {!creation && fae && <Magic {...props} />}
      <details
        className="section details"
        onToggle={(e) => setAdvanced(e.currentTarget.open)}
      >
        <summary>
          Дополнительно: свои курсы, зачёт, прогресс и решения Рефери
        </summary>
        {advanced && <EducationEditor {...props} />}
      </details>
      {configure && (
        <Modal
          title={`Обучение: ${configure.name}`}
          close={() => setConfigure(null)}
        >
          <p>{courseSummary(configure)}</p>
          {configure.id === "literacy" ? (
            <Select
              label="Язык грамотности"
              value={topic}
              onChange={setTopic}
              options={languageList(c)
                .filter((x) => x.spoken)
                .map((x) => ({ value: x.name, label: x.name }))}
            />
          ) : configure.id === "engineer" ? (
            <Select
              label="Инженерная область"
              value={topic}
              onChange={setTopic}
              options={[
                { value: "Гражданская", label: "Гражданская" },
                { value: "Военная", label: "Военная" },
              ]}
            />
          ) : configure.id === "soldier-bow" ? (
            <Select
              label="Вид лука"
              value={topic}
              onChange={setTopic}
              options={[
                { value: "shortbow", label: "Короткий лук" },
                { value: "longbow", label: "Длинный лук" },
                { value: "compositebow", label: "Составной лук" },
              ]}
            />
          ) : (
            <Field
              label={
                configure.id === "language"
                  ? "Изучаемый язык"
                  : configure.id === "riding"
                    ? "Вид животного"
                    : configure.id === "lore"
                      ? "Область знаний"
                      : configure.id === "sailor"
                        ? "Язык морского общения"
                        : "Область подготовки"
              }
              value={topic}
              onChange={setTopic}
            />
          )}
          <p>
            Срок: {fmtDays(offerFor(configure, topic, partial).time)}.{" "}
            {configure.requirements}
          </p>
          <Errors errors={offerFor(configure, topic, partial).errors} />
          <button
            className="primary"
            disabled={
              !topic.trim() || !offerFor(configure, topic, partial).available
            }
            onClick={() => add(configure, topic, partial)}
          >
            Добавить обучение
          </button>
        </Modal>
      )}
    </>
  );
}
