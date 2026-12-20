import { useEffect, useState } from "react";
import { catalogs } from "../data";
import type { Course } from "../data";
import type { Character } from "../model/character";
import {
  creationEducationReady,
  educationReadinessHint,
  fmtDays,
  plus,
} from "../engine/core";
import { educationResult, languageList } from "../engine/education";
import {
  courseSummary,
  defaultTopic,
  educationOffer,
  educationAvailability,
  courseTopics,
  educationTopicLabel,
  includedTraining,
  needsTopic,
  weaponName,
  trainingName,
} from "../presentation/education";
import { CourseDetails, LearnedEducation } from "./EducationDetails";
import { Education as EducationEditor } from "./Education";
import { InitialMagic } from "./InitialMagic";
import { MagicLearning } from "./MagicLearning";
import { StrengthTraining } from "./StrengthTraining";
import {
  Check,
  Errors,
  Field,
  Modal,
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
export function Education(props: ScreenProps & { openMagic?: () => void }) {
  const { c, change, notice } = props;
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("Все"),
    [availableOnly, setAvailableOnly] = useState(true);
  const [configure, setConfigure] = useState<Course | null>(null),
    [topic, setTopic] = useState(""),
    [partial, setPartial] = useState(false),
    [fae, setFae] = useState(false),
    [magicLearning, setMagicLearning] = useState(false),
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
    creation = c.mode === "creation",
    ready = creationEducationReady(c);
  const approve = (d: Character, v: boolean) => {
    d.generation.educationApproved = v;
    for (const e of d.education) if (e.initial) e.requirementsConfirmed = v;
  };
  const offerFor = (course: Course, topic?: string, half = false) =>
    educationOffer(c, course, topic, half);
  const availability = new Map(
    catalogs.courses.map((course) => [
      course.id,
      educationAvailability(c, course),
    ]),
  );
  const rows = catalogs.courses.filter((course) => {
    if (
      !matchesCategory(course, category) ||
      !`${course.name} ${courseSummary(course)}`
        .toLocaleLowerCase("ru")
        .includes(query.toLocaleLowerCase("ru"))
    )
      return false;
    if (!availableOnly) return true;
    return (
      availability.get(course.id)!.available ||
      (course.weapon && educationAvailability(c, course, true).available)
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
      setTopic(
        availability.get(course.id)?.selected?.topic ??
          defaultTopic(c, course.id),
      );
      setPartial(half);
    } else add(course, defaultTopic(c, course.id), half);
  };
  const remaining = Math.max(0, education.remaining);
  const configuredOffer = configure
    ? offerFor(configure, topic, partial)
    : null;
  const sorceryCourse = catalogs.courses.find((x) => x.id === "sorcery")!;
  const sorceryAvailability = availability.get("sorcery");
  const startSorcery = () => {
    if (c.education.some((x) => x.courseId === "sorcery")) return;
    choose(sorceryCourse);
  };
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
        {creation && !ready && (
          <p className="hint">{educationReadinessHint}</p>
        )}
        {creation && (
          <div className="mobile-education-budget">
            {ready && (
              <span>
                Осталось <b>{fmtDays(education.remaining)}</b>
              </span>
            )}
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
                const context = availability.get(course.id)!,
                  o = context.selected?.offer ?? offerFor(course),
                  half = course.weapon
                    ? offerFor(course, undefined, true)
                    : null;
                const contextAvailable = context.available;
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
                        {contextAvailable && needsTopic(course.id)
                          ? "Выберите специализацию"
                          : o.reason}
                      </small>
                      <CourseDetails
                        course={course}
                        gained={o.gains}
                        weapons={o.weaponModifiers}
                      />
                    </div>
                    <div className="course-cost">
                      {o.plan.days < o.plan.fullDays && !o.plan.duplicate && (
                        <small>
                          <s>{fmtDays(o.plan.fullDays)}</s>
                        </small>
                      )}
                      <b>
                        {context.varying
                          ? "Срок зависит от специализации"
                          : o.plan.duplicate
                            ? "Включено"
                            : fmtDays(o.plan.days)}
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
            <button
              onClick={() => (creation ? setFae(!fae) : setMagicLearning(!magicLearning))}
              aria-expanded={creation ? fae : magicLearning}
            >
              {creation
                ? "Начальное искусство фэйри"
                : "Сверхъестественное обучение"}
            </button>
          </div>
          <aside
            id="selected-education"
            className="education-selection"
            aria-label={
              creation ? "Начальное образование" : "Освоенное образование"
            }
          >
            <details className="mobile-selection-disclosure" open={!compact}>
              <summary>
                {creation ? "Начальное образование" : "Освоенное образование"} ·{" "}
                {creation
                  ? education.entries.length
                  : education.entries.filter((x) => x.complete).length}
              </summary>
              <div className="budget-sticky">
                {creation && (
                  <>
                    {ready && (
                      <>
                        <div className="budget-values">
                          <span>
                            Всего <b>{fmtDays(education.budget.total)}</b>
                          </span>
                          <span>
                            Использовано <b>{fmtDays(education.spent)}</b>
                          </span>
                          <span
                            className={
                              education.remaining < 0 ? "danger" : ""
                            }
                          >
                            Осталось <b>{fmtDays(education.remaining)}</b>
                          </span>
                        </div>
                        <progress
                          aria-label="Использование начального образования"
                          value={Math.min(
                            education.budget.total,
                            education.spent,
                          )}
                          max={education.budget.total || 1}
                        />
                      </>
                    )}
                    <StrengthTraining {...props} compact />
                  </>
                )}
                <div className="selected-courses">
                  {!education.entries.length && (
                    <p className="hint">
                      Добавляйте обучение из каталога. Включённые умения учтутся
                      автоматически.
                    </p>
                  )}
                  <LearnedEducation {...props} heading={false} />
                </div>
                {creation && (
                  <>
                    {ready && (
                      <p className="micro">
                        {remaining > 0
                          ? `Остаток ${fmtDays(remaining)} при завершении создания теряется. Расходовать всё не обязательно.`
                          : "Всё доступное время распределено."}
                      </p>
                    )}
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
                    .map(([id, n]) => `${weaponName(id)}: ${plus(n)}`)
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
      {!creation && magicLearning && (
        <MagicLearning
          {...props}
          onStartSorcery={startSorcery}
          sorceryAvailable={sorceryAvailability?.available ?? false}
        />
      )}
      <InitialMagic {...props} showFae={fae} />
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
          {courseTopics(c, configure.id) ? (
            <Select
              label={educationTopicLabel(configure.id)}
              value={topic}
              onChange={setTopic}
              options={availability
                .get(configure.id)!
                .offers.map(({ topic: value, offer }) => ({
                  value,
                  label: `${configure.id === "soldier-bow" ? weaponName(value) : value} — ${offer.plan.duplicate ? "освоено" : offer.same ? "уже выбрано" : offer.available ? "доступно, " + fmtDays(offer.time) : offer.reason}`,
                }))}
            />
          ) : (
            <Field
              label={educationTopicLabel(configure.id)}
              value={topic}
              onChange={setTopic}
            />
          )}
          <p>
            Срок: {fmtDays(configuredOffer!.time)}. {configure.requirements}
          </p>
          {configuredOffer!.entry.courseId !== configure.id && (
            <p className="hint">
              Другой вид лука изучается отдельным курсом владения оружием.
              Военная программа повторно не проходится.
            </p>
          )}
          {configuredOffer!.plan.credit > 0 && (
            <p>Зачтено: {fmtDays(configuredOffer!.plan.credit)}.</p>
          )}
          {configuredOffer!.gains.length > 0 && (
            <p>
              Приобретаемые умения:{" "}
              {configuredOffer!.gains.map(trainingName).join(" · ")}.
            </p>
          )}
          <p>{configuredOffer!.reason}</p>
          {creation && ready && (
            <p>
              Останется начального образования:{" "}
              {fmtDays(education.remaining - configuredOffer!.time)}.
            </p>
          )}
          <Errors errors={configuredOffer!.errors} />
          <button
            className="primary"
            disabled={!topic.trim() || !configuredOffer!.available}
            onClick={() => add(configure, topic, partial)}
          >
            Добавить обучение
          </button>
        </Modal>
      )}
    </>
  );
}
