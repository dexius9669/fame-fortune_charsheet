import { useEffect, useState } from "react";
import { catalogs, type Course } from "../data";
import { newId, type Character } from "../model/character";
import {
  creationEducationReady,
  educationReadinessHint,
  fmtDays,
} from "../engine/core";
import {
  educationResult,
  languageList,
  makeStudy,
  practiceCourses,
} from "../engine/education";
import {
  type EducationOptions,
  courseSummary,
  defaultTopic,
  educationOffer,
  educationAvailability,
  educationCategories,
  courseTopics,
  educationTopicLabel,
  matchesCourseCategory,
  needsTopic,
  studyTopic,
  trainingName,
  weaponName,
} from "../presentation/education";
import { proficiencyLabel } from "../presentation/shop";
import { InitialMagic } from "./InitialMagic";
import { StrengthTraining } from "./StrengthTraining";
import {
  Check,
  Field,
  Modal,
  Num,
  Section,
  Select,
  type ScreenProps,
} from "./shared";

export function normalizeSearch(value: string) {
  return value.toLocaleLowerCase("ru").replace(/ё/g, "е");
}

export function searchTokens(query: string) {
  return normalizeSearch(query)
    .split(/\s+/)
    .filter(Boolean);
}

export function courseMatchesQuery(course: Course, query: string) {
  const tokens = searchTokens(query);
  if (!tokens.length) return true;
  const haystack = normalizeSearch(`${course.name} ${courseSummary(course)}`);
  return tokens.every((token) => haystack.includes(token));
}

/** Empty query and no chosen category intentionally show no catalog rows. */
export function filterCatalog(query: string, category: string) {
  if (!searchTokens(query).length && !category) return [];
  return catalogs.courses.filter(
    (course) =>
      matchesCourseCategory(course, category || "Все") &&
      courseMatchesQuery(course, query),
  );
}

function benefitLabel(id: string) {
  return trainingName(id).replace(/:\s*(\S)/, (_, ch: string) => `: ${ch.toUpperCase()}`);
}

export function CourseCatalogRow({
  c,
  course,
  availability,
  canFamiliar,
  onAdd,
}: {
  c: Character;
  course: Course;
  availability: ReturnType<typeof educationAvailability>;
  canFamiliar: boolean;
  onAdd: (
    course: Course,
    topic: string,
    options?: EducationOptions,
    partial?: boolean,
  ) => void;
}) {
  const topics = courseTopics(c, course.id);
  const [topic, setTopic] = useState(
    () => availability.selected?.topic ?? defaultTopic(c, course.id),
  );
  const [familiar, setFamiliar] = useState(false);
  const options: EducationOptions | undefined =
    course.id === "animal-training" && familiar ? { familiar: true } : undefined;
  const offer = educationOffer(c, course, topic, false, options);
  const half = course.weapon
    ? educationOffer(c, course, defaultTopic(c, course.id), true)
    : null;
  const topicMissing = needsTopic(course.id) && !topic.trim();
  const reason = offer.budgetError ? "Недостаточно времени" : offer.reason;
  const showReason = reason !== "Доступно" && (!topicMissing || offer.budgetError);
  const benefits = [
    ...offer.gains
      .filter(
        (id) =>
          id !== course.id &&
          !id.startsWith(course.id + ":") &&
          !id.startsWith("weapon:") &&
          trainingName(id) !== course.name,
      )
      .map(benefitLabel),
    ...Object.entries(offer.weaponModifiers).map(
      ([id, n]) =>
        `${weaponName(id)} — ${proficiencyLabel(n)}${n === 1 ? " к БА" : ""}`,
    ),
  ];
  return (
    <article className="course-catalog-row" data-course={course.id}>
      <div>
        <h3>{course.name}</h3>
        <p className="course-summary">{courseSummary(course)}</p>
        {!topicMissing && benefits.length > 0 && (
          <div className="course-facts">
            <p className="course-benefit">Даёт: {benefits.join(" · ")}.</p>
          </div>
        )}
        {showReason && (
          <small className={offer.same || offer.plan.duplicate ? "positive" : ""}>
            {reason}
          </small>
        )}
        {needsTopic(course.id) &&
          (topics ? (
            <Select
              label={educationTopicLabel(course.id)}
              value={topic}
              onChange={setTopic}
              options={availability.offers.map(({ topic: value, offer }) => ({
                value,
                label: `${
                  course.id === "soldier-bow" ? weaponName(value) : value
                } — ${
                  offer.plan.duplicate
                    ? "освоено"
                    : offer.same
                      ? "уже выбрано"
                      : offer.available
                        ? "доступно, " + fmtDays(offer.time)
                        : offer.reason
                }`,
              }))}
            />
          ) : (
            <Field
              label={educationTopicLabel(course.id)}
              value={topic}
              onChange={setTopic}
            />
          ))}
        {course.id === "animal-training" && (
          <>
            <Check
              label="Знакомый вид домашних животных — 6 месяцев вместо 12"
              value={canFamiliar && familiar}
              disabled={!canFamiliar}
              onChange={setFamiliar}
            />
            {!canFamiliar && (
              <p className="hint">
                Сокращённый срок доступен после подготовки Животновода.
              </p>
            )}
          </>
        )}
      </div>
      <div className="course-cost">
        {offer.plan.days < offer.plan.fullDays && !offer.plan.duplicate && (
          <small>
            <s>{fmtDays(offer.plan.fullDays)}</s>
          </small>
        )}
        <b>{offer.plan.duplicate ? "Включено" : fmtDays(offer.time)}</b>
        <button
          aria-label={`Добавить: ${course.name}`}
          disabled={!offer.available}
          onClick={() => onAdd(course, topic, options)}
        >
          Добавить
        </button>
        {half && !offer.same && !offer.plan.duplicate && (
          <button
            className="text-button"
            aria-label={`Частичная подготовка: ${course.name}`}
            disabled={!half.available}
            onClick={() =>
              onAdd(course, defaultTopic(c, course.id), undefined, true)
            }
          >
            Половина: {fmtDays(half.half)} · БА 0
          </button>
        )}
      </div>
    </article>
  );
}

export function CreationEducation(props: ScreenProps) {
  const { c, change, notice } = props;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [availableOnly, setAvailableOnly] = useState(true);
  const [fae, setFae] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customDays, setCustomDays] = useState(30);
  const [customBody, setCustomBody] = useState("");
  const [customInt, setCustomInt] = useState(false);
  const [compact, setCompact] = useState(
    () => matchMedia("(max-width: 900px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(max-width: 900px)");
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const education = educationResult(c);
  const ready = creationEducationReady(c);
  const canFamiliar = education.known.has("breeder");
  const availability = new Map(
    catalogs.courses.map((course) => [
      course.id,
      educationAvailability(c, course),
    ]),
  );
  const tokens = searchTokens(query);
  const showCatalog = tokens.length > 0 || category !== "";
  const rows = showCatalog
    ? filterCatalog(query, category).filter((course) => {
        if (!availableOnly) return true;
        const context = availability.get(course.id)!;
        return (
          context.available ||
          (course.weapon &&
            educationAvailability(c, course, true).available) ||
          (course.id === "animal-training" &&
            canFamiliar &&
            educationAvailability(c, course, false, { familiar: true })
              .available)
        );
      })
    : [];
  const add = (
    course: Course,
    value = defaultTopic(c, course.id),
    partial = false,
    options?: EducationOptions,
  ) => {
    change((d) => {
      const offer = educationOffer(d, course, value, partial, options);
      if (!offer.available) throw new Error(offer.reason);
      if (needsTopic(course.id) && !value.trim())
        throw new Error("Укажите необходимые сведения об этом курсе.");
      d.education.push(offer.entry);
    });
    notice(`Добавлено: ${course.name}. Бюджет пересчитан.`);
  };
  const addCustom = () => {
    const definition: Course = {
      id: "custom:" + newId(),
      name: customName,
      days: customDays,
      intellectual: customInt,
      method: "Согласованный способ",
      requirements: customBody,
      body: customBody,
      line: 0,
      category: "Своя подготовка",
    };
    change((d) => {
      if (!creationEducationReady(d))
        throw new Error(educationReadinessHint);
      const entry = makeStudy(d, definition.id, "", definition);
      entry.reason = customBody;
      d.education.push(entry);
    });
    setCustomOpen(false);
    setCustomName("");
    setCustomDays(30);
    setCustomBody("");
    setCustomInt(false);
    notice(`Добавлено: ${customName}. Бюджет пересчитан.`);
  };
  return (
    <>
      <Section
        title="Выберите, чему вы научились"
        aside={
          <button disabled={!ready} onClick={() => setCustomOpen(true)}>
            Свой курс
          </button>
        }
      >
        {!ready && (
          <p className="hint">{educationReadinessHint}</p>
        )}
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
              {educationCategories.map((x) => (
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
            {!showCatalog ? (
              <>
                <p className="hint">
                  Введите название или выберите категорию, чтобы найти обучение.
                </p>
                <p className="hint">
                  «Все» показывает весь доступный каталог с учётом фильтра
                  «Только доступное обучение».
                </p>
              </>
            ) : (
              <div
                className="catalog-list creation-catalog-list"
                aria-label="Каталог обучения"
              >
                {rows.map((course) => (
                  <CourseCatalogRow
                    key={course.id}
                    c={c}
                    course={course}
                    availability={availability.get(course.id)!}
                    canFamiliar={canFamiliar}
                    onAdd={(course, value, options, partial) =>
                      add(course, value, partial ?? false, options)
                    }
                  />
                ))}
                {!rows.length && (
                  <p className="empty">
                    Обучения по этим условиям нет. Измените запрос,
                    категорию или отключите фильтр доступности.
                  </p>
                )}
              </div>
            )}
            <button
              onClick={() => setFae(!fae)}
              aria-expanded={fae}
            >
              Начальное искусство фэйри
            </button>
          </div>
          <aside
            id="selected-education"
            className="education-selection"
            aria-label="Начальное образование"
          >
            <details className="mobile-selection-disclosure" open={!compact}>
              <summary>
                Начальное образование · {education.entries.length}
              </summary>
              <div className="budget-sticky">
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
                        className={education.remaining < 0 ? "danger" : ""}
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
              </div>
            </details>
            <StrengthTraining {...props} compact />
            <div className="selected-courses">
                  {!education.entries.length && (
                    <p className="hint">
                      Добавляйте обучение из каталога. Включённые умения
                      учтутся автоматически.
                    </p>
                  )}
                  {education.entries.map((row) => {
                    const { entry, course, plan } = row;
                    const special = studyTopic(entry);
                    const practice = row.complete ? [] : practiceCourses(entry);
                    return (
                      <article
                        className="selected-course"
                        data-study={entry.id}
                        key={entry.id}
                      >
                        <div>
                          <b>{course.name}</b>
                          <small>
                            {[
                              special,
                              !row.complete ? "Не завершено" : "",
                              fmtDays(row.spent),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                          {!row.complete && (
                            <p className="micro">
                              Пройдено {fmtDays(row.progress)} из{" "}
                              {fmtDays(plan.days)}
                            </p>
                          )}
                          {row.errors.map((x) => (
                            <small className="danger" key={x}>
                              {x}
                            </small>
                          ))}
                          {!row.complete && (
                            <Num
                              label="Пройдено, дней"
                              value={entry.studiedDays}
                              min={0}
                              step="any"
                              onChange={(n) =>
                                change((d) => {
                                  const x = d.education.find(
                                    (item) => item.id === entry.id,
                                  );
                                  if (!x) return;
                                  x.studiedDays = n;
                                  x.completed =
                                    course.category !== "Магия" && n === plan.days;
                                })
                              }
                            />
                          )}
                          {practice.length > 0 && (
                            <details>
                              <summary>
                                Фактическая оружейная часть незавершённой
                                профессии
                              </summary>
                              <p className="hint">
                                Половина всей профессии не означает
                                половины каждого оружейного курса.
                              </p>
                              <div className="fields three">
                                {practice.map((x) => (
                                  <Num
                                    key={x.id}
                                    label={`${x.name}, дней`}
                                    value={
                                      entry.weaponProgress[x.weapon] ?? 0
                                    }
                                    min={0}
                                    max={entry.studiedDays}
                                    onChange={(n) =>
                                      change((d) => {
                                        const e = d.education.find(
                                          (item) => item.id === entry.id,
                                        );
                                        if (!e) return;
                                        e.weaponProgress[x.weapon] = n;
                                      })
                                    }
                                  />
                                ))}
                              </div>
                            </details>
                          )}
                        </div>
                        <button
                          aria-label={`Удалить курс ${course.name}`}
                          onClick={() => {
                            change((d) => {
                              d.education = d.education.filter(
                                (x) => x.id !== entry.id,
                              );
                            });
                            notice(
                              "Программа удалена. Сроки зависимых курсов и бюджет пересчитаны; проверьте оставшееся время.",
                            );
                          }}
                        >
                          ×
                        </button>
                      </article>
                    );
                  })}
            </div>
            {ready && (
              <p className="micro">
                {education.remaining > 0
                  ? `Остаток ${fmtDays(education.remaining)} при завершении создания теряется. Расходовать всё не обязательно.`
                  : "Всё доступное время распределено."}
              </p>
            )}
          </aside>
        </div>
      </Section>
      <Section title="Языки и грамотность">
        <div className="language-tags">
          {languageList(c).map((x) => (
            <span key={x.name}>
              {x.name} <small>{x.literate ? "речь и письмо" : "устно"}</small>
            </span>
          ))}
        </div>
        {c.languages.map((x, i) => (
          <div className="inline-edit" key={i}>
            <Field
              label="Язык"
              value={x.name}
              onChange={(s) =>
                change((d) => {
                  d.languages[i].name = s;
                })
              }
            />
            <Check
              label="Разговорная речь"
              value={x.spoken}
              onChange={(v) =>
                change((d) => {
                  d.languages[i].spoken = v;
                })
              }
            />
            <Check
              label="Грамотность"
              value={x.literate}
              onChange={(v) =>
                change((d) => {
                  d.languages[i].literate = v;
                })
              }
            />
            <button
              onClick={() =>
                change((d) => {
                  d.languages.splice(i, 1);
                })
              }
            >
              Убрать
            </button>
          </div>
        ))}
      </Section>
      <InitialMagic {...props} showFae={fae} />
      {customOpen && (
        <Modal
          title="Собственный курс по решению Рефери"
          close={() => setCustomOpen(false)}
        >
          <div className="fields">
            <Field
              label="Название курса"
              value={customName}
              onChange={setCustomName}
            />
            <Num
              label="Полная длительность, дней"
              value={customDays}
              min={1}
              onChange={setCustomDays}
            />
            <Check
              label="Интеллектуальный курс: применить поправку Ума"
              value={customInt}
              onChange={setCustomInt}
            />
            <Field
              label="Требования, содержание и преимущества"
              value={customBody}
              multiline
              onChange={setCustomBody}
            />
          </div>
          <button
            className="primary"
            disabled={!customName.trim() || !customBody.trim() || !ready}
            onClick={addCustom}
          >
            Добавить согласованный курс
          </button>
        </Modal>
      )}
    </>
  );
}
