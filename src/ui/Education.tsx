import { dayText } from "./text";
import { useState } from "react";
import { catalogs, type Course } from "../data";
import { newId } from "../model/character";
import {
  fmtDays,
  intellectMultiplier,
  permanentScores,
  traitTrainingDays,
} from "../engine/core";
import {
  addStudyBreak,
  completeStudy,
  educationResult,
  languageList,
  makeStudy,
  planCourse,
  resolveCourse,
} from "../engine/education";
import {
  courseSummary,
  educationOffer,
  educationTopicLabel,
  studyTopic,
} from "../presentation/education";
import { gearById } from "../data";
import { syncArts } from "../engine/magic";
import {
  Check,
  Errors,
  Field,
  Modal,
  Num,
  ReferenceButton,
  Section,
  Select,
  options,
  type ScreenProps,
} from "./shared";

export function Education({ c, change, notice }: ScreenProps) {
  const [courseId, setCourseId] = useState("ranger"),
    [topic, setTopic] = useState(""),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [incomplete, setIncomplete] = useState(false),
    [partial, setPartial] = useState(0),
    [custom, setCustom] = useState(false);
  const [customName, setCustomName] = useState(""),
    [customDays, setCustomDays] = useState(30),
    [customBody, setCustomBody] = useState(""),
    [customInt, setCustomInt] = useState(false);
  const [expanded, setExpanded] = useState<string>("");
  const education = educationResult(c),
    course = catalogs.courses.find((x) => x.id === courseId)!,
    preview = makeStudy(c, courseId, topic),
    plan = planCourse(c, preview, education.known),
    previewOffer = educationOffer(c, course, topic);
  const courses = catalogs.courses.filter(
    (x) =>
      (!category || x.category === category) &&
      (!query || x.name.toLowerCase().includes(query.toLowerCase())),
  );
  const categories = [...new Set(catalogs.courses.map((x) => x.category))];
  const add = () =>
    change((d) => {
      const entry = makeStudy(d, courseId, topic);
      entry.requirementsConfirmed = confirmed;
      if (d.mode === "creation" && incomplete) {
        entry.completed = false;
        entry.studiedDays = partial;
      }
      const offered = educationOffer(d, course, topic);
      if (
        offered.same ||
        planCourse(d, entry, educationResult(d).known).duplicate
      )
        throw new Error(
          "Эта программа или специализация уже выбрана. Продолжайте существующее обучение.",
        );
      if (
        d.mode === "creation" &&
        educationResult({ ...d, education: [...d.education, entry] })
          .remaining < 0
      )
        throw new Error("Недостаточно времени начального образования.");
      d.education.push(entry);
    });
  return (
    <>
      <Section
        title="Образование"
        aside={<button onClick={() => setCustom(true)}>Свой курс</button>}
      >
        {c.mode === "creation" ? (
          <div className="ledger">
            <span>
              Бюджет <b>{fmtDays(education.budget.total)}</b>
            </span>
            <span>
              Занято <b>{fmtDays(education.spent)}</b>
            </span>
            <span className={education.remaining < 0 ? "danger" : ""}>
              Осталось <b>{fmtDays(education.remaining)}</b>
            </span>
          </div>
        ) : (
          <p className="hint">
            Начальное образование завершено. Новые курсы проходят в игровом
            времени; остаток начального бюджета не используется.
          </p>
        )}
        <div className="fields two">
          <Field label="Поиск курса" value={query} onChange={setQuery} />
          <Select
            label="Раздел образования"
            value={category}
            onChange={setCategory}
            options={[
              { value: "", label: "Все разделы" },
              ...options(categories),
            ]}
          />
        </div>
        <Select
          label="Курс или профессия"
          value={courseId}
          onChange={(s) => {
            setCourseId(s);
            setTopic(
              s === "engineer"
                ? "Гражданская"
                : s === "soldier-bow"
                  ? "shortbow"
                  : ["literacy", "sorcery", "merchant"].includes(s)
                    ? c.identity.nativeLanguage
                    : "",
            );
          }}
          options={
            courses.some((x) => x.id === courseId)
              ? courses.map((x) => ({ value: x.id, label: x.name }))
              : [
                  { value: course.id, label: course.name },
                  ...courses.map((x) => ({ value: x.id, label: x.name })),
                ]
          }
        />
        <div className="course-preview">
          <div className="course-title">
            <h3>{course.name}</h3>
            <span>{fmtDays(plan.days)}</span>
          </div>
          <p>
            Обычный срок: {fmtDays(course.days)}. {plan.reason}.{" "}
            {course.intellectual && (
              <>Поправка Ума ×{intellectMultiplier(permanentScores(c).mind)}.</>
            )}
          </p>
          <p className="micro">
            {course.method}. Требования: {course.requirements}
          </p>
          <p>{courseSummary(course)}</p>
          <ReferenceButton
            title={
              course.weapon
                ? "Владение оружием"
                : "Формальное и неформальное обучение"
            }
          >
            Правила обучения
          </ReferenceButton>
        </div>
        {!["soldier-bow", "engineer"].includes(courseId) && (
          <Field
            label={educationTopicLabel(courseId)}
            value={topic}
            onChange={setTopic}
            placeholder="Уточните значимую для курса область"
          />
        )}
        {courseId === "engineer" && (
          <Select
            label="Инженерная область"
            value={topic}
            onChange={setTopic}
            options={[
              { value: "Гражданская", label: "Гражданская" },
              { value: "Военная", label: "Военная" },
            ]}
          />
        )}
        {courseId === "soldier-bow" && (
          <Select
            label="Вид лука в военной программе"
            value={topic}
            onChange={setTopic}
            options={[
              { value: "shortbow", label: "Лук, короткий" },
              { value: "longbow", label: "Лук, длинный" },
              { value: "compositebow", label: "Лук, составной" },
            ]}
          />
        )}
        <Check
          label="Наставник, практика и требования курса согласованы"
          value={confirmed}
          onChange={setConfirmed}
        />
        {c.mode === "creation" && (
          <>
            <Check
              label="Незавершённое обучение"
              value={incomplete}
              onChange={setIncomplete}
            />
            {incomplete && (
              <Num
                label="Пройдено дней"
                value={partial}
                min={0}
                max={plan.days}
                step="any"
                onChange={setPartial}
              />
            )}
          </>
        )}
        <div className="toolbar">
          <button
            className="primary"
            disabled={
              !confirmed ||
              previewOffer.same ||
              plan.duplicate ||
              (c.mode === "creation" &&
                (incomplete ? partial : plan.days) > education.remaining)
            }
            onClick={add}
          >
            {c.mode === "creation"
              ? "Добавить к начальному образованию"
              : "Начать обучение"}
          </button>
          {plan.duplicate && (
            <span className="hint">
              Уже освоено; повторная оплата и преимущества не начисляются.
            </span>
          )}
        </div>
        {c.education.length > 0 && (
          <div className="education-list">
            {education.entries.map(
              ({ entry, course, plan, progress, complete, errors }) => (
                <article key={entry.id} className="education-row">
                  <div className="row-main">
                    <button
                      className="text-button"
                      onClick={() =>
                        setExpanded(expanded === entry.id ? "" : entry.id)
                      }
                      aria-expanded={expanded === entry.id}
                    >
                      {course.name}
                      {studyTopic(entry) && (
                        <small> · {studyTopic(entry)}</small>
                      )}
                    </button>
                    <span>
                      {errors.length
                        ? "Проверьте условия"
                        : complete
                          ? "Освоено"
                          : `${fmtDays(progress)} / ${fmtDays(plan.days)}`}
                    </span>
                    <b>
                      {fmtDays(
                        c.mode === "creation"
                          ? complete
                            ? plan.days
                            : entry.studiedDays
                          : entry.assignedDays,
                      )}
                    </b>
                    <button
                      className="icon-button"
                      aria-label={`Удалить курс ${course.name}`}
                      onClick={() => {
                        if (
                          c.mode === "creation" ||
                          confirm("Удалить запись об обучении?")
                        )
                          change((d) => {
                            d.education = d.education.filter(
                              (x) => x.id !== entry.id,
                            );
                          });
                      }}
                    >
                      ×
                    </button>
                  </div>
                  {previewOffer.same && (
                    <p className="hint">
                      Эта программа или специализация уже выбрана. Продолжайте
                      существующее обучение.
                    </p>
                  )}
                  {expanded === entry.id && (
                    <div className="row-detail">
                      <p className="hint">{plan.reason}</p>
                      <div className="fields two">
                        {entry.courseId === "soldier-bow" ? (
                          <Select
                            label="Вид лука освоенной программы"
                            value={entry.topic}
                            options={[
                              "shortbow",
                              "longbow",
                              "compositebow",
                            ].map((id) => ({
                              value: id,
                              label: gearById[id].name,
                            }))}
                            onChange={(s) =>
                              change((d) => {
                                d.education.find(
                                  (x) => x.id === entry.id,
                                )!.topic = s;
                              })
                            }
                          />
                        ) : (
                          <Field
                            label="Уточнение курса"
                            value={entry.topic}
                            onChange={(s) =>
                              change((d) => {
                                d.education.find(
                                  (x) => x.id === entry.id,
                                )!.topic = s;
                              })
                            }
                          />
                        )}
                        <Field
                          label="Наставник"
                          value={entry.mentor}
                          onChange={(s) =>
                            change((d) => {
                              d.education.find(
                                (x) => x.id === entry.id,
                              )!.mentor = s;
                            })
                          }
                        />
                        <Num
                          label="Пройденное учебное время, дней"
                          value={entry.studiedDays}
                          min={0}
                          step="any"
                          onChange={(n) =>
                            change((d) => {
                              const x = d.education.find(
                                (x) => x.id === entry.id,
                              )!;
                              x.studiedDays = n;
                              if (d.mode === "creation") x.completed = false;
                            })
                          }
                        />
                        <Num
                          label="Оплата обучения, бронзовых"
                          value={entry.tuitionBronze}
                          min={0}
                          onChange={(n) =>
                            change((d) => {
                              d.education.find(
                                (x) => x.id === entry.id,
                              )!.tuitionBronze = n;
                            })
                          }
                        />
                      </div>
                      <Check
                        label="Требования курса выполнены"
                        value={entry.requirementsConfirmed}
                        onChange={(v) =>
                          change((d) => {
                            d.education.find(
                              (x) => x.id === entry.id,
                            )!.requirementsConfirmed = v;
                          })
                        }
                      />
                      {entry.courseId === "sorcery" && (
                        <Field
                          label="Дополнительный язык, которому действительно обучал наставник"
                          value={entry.extraLanguage}
                          onChange={(s) =>
                            change((d) => {
                              d.education.find(
                                (x) => x.id === entry.id,
                              )!.extraLanguage = s;
                            })
                          }
                        />
                      )}
                      {c.mode === "creation" ? (
                        <Check
                          label="Полный курс освоен"
                          value={entry.completed}
                          onChange={(v) =>
                            change((d) => {
                              d.education.find(
                                (x) => x.id === entry.id,
                              )!.completed = v;
                            })
                          }
                        />
                      ) : (
                        !entry.completed && (
                          <button
                            onClick={() =>
                              change((d) => {
                                completeStudy(d, entry.id);
                                syncArts(d);
                              })
                            }
                          >
                            Завершить обучение
                          </button>
                        )
                      )}
                      <details>
                        <summary>Зачёт и согласованный срок</summary>
                        <p className="hint">
                          Зачёт пройденной части и ускоренное новое обучение
                          учитываются раздельно. Для профессии без числовой
                          разбивки зачёт согласует Рефери.
                        </p>
                        <div className="fields two">
                          <Num
                            label="Зачтено дней из того же курса"
                            value={entry.creditDays}
                            min={0}
                            disabled={entry.courseId === "sorcery"}
                            onChange={(n) =>
                              change((d) => {
                                d.education.find(
                                  (x) => x.id === entry.id,
                                )!.creditDays = n;
                              })
                            }
                          />
                          <Check
                            label="Особый срок согласован"
                            value={entry.agreedDays !== null}
                            disabled={entry.courseId === "sorcery"}
                            onChange={(v) =>
                              change((d) => {
                                d.education.find(
                                  (x) => x.id === entry.id,
                                )!.agreedDays = v ? plan.days : null;
                              })
                            }
                          />
                          {entry.agreedDays !== null && (
                            <Num
                              label="Согласованный полный срок, дней"
                              value={entry.agreedDays}
                              min={0}
                              onChange={(n) =>
                                change((d) => {
                                  const e = d.education.find(
                                    (x) => x.id === entry.id,
                                  )!;
                                  e.agreedDays = n;
                                  if (d.mode === "campaign") e.assignedDays = n;
                                })
                              }
                            />
                          )}
                          <Field
                            label="Основание зачёта или особого срока"
                            value={entry.reason}
                            onChange={(s) =>
                              change((d) => {
                                d.education.find(
                                  (x) => x.id === entry.id,
                                )!.reason = s;
                              })
                            }
                          />
                        </div>
                      </details>
                      {!complete && course.category === "Профессии" && (
                        <details>
                          <summary>
                            Фактическая оружейная часть незавершённой профессии
                          </summary>
                          <p className="hint">
                            Половина всей профессии не означает половины каждого
                            оружейного курса.
                          </p>
                          <div className="fields three">
                            {catalogs.courses
                              .filter(
                                (x) =>
                                  x.weapon &&
                                  (["ranger"].includes(entry.courseId)
                                    ? x.weapon === "handaxe"
                                    : [
                                          "sailor",
                                          "soldier-spear",
                                          "soldier-crossbow",
                                          "soldier-bow",
                                        ].includes(entry.courseId)
                                      ? [
                                          "dagger",
                                          "spear",
                                          "crossbow",
                                          "shortbow",
                                          "longbow",
                                          "compositebow",
                                        ].includes(x.weapon)
                                      : false),
                              )
                              .map((x) => (
                                <Num
                                  key={x.id}
                                  label={`${x.name}, дней`}
                                  value={entry.weaponProgress[x.weapon!] ?? 0}
                                  min={0}
                                  max={entry.studiedDays}
                                  onChange={(n) =>
                                    change((d) => {
                                      d.education.find(
                                        (e) => e.id === entry.id,
                                      )!.weaponProgress[x.weapon!] = n;
                                    })
                                  }
                                />
                              ))}
                          </div>
                        </details>
                      )}
                      {!complete && c.mode === "campaign" && (
                        <StudyBreak id={entry.id} {...{ c, change, notice }} />
                      )}
                      {entry.breaks.length > 0 && (
                        <p className="micro">
                          Перерывы:{" "}
                          {entry.breaks
                            .map(
                              (x) =>
                                `${dayText(x.days)}, потеря ${fmtDays(x.loss)}`,
                            )
                            .join("; ")}
                        </p>
                      )}
                      <Field
                        label="Условия и заметки об обучении"
                        value={entry.notes}
                        multiline
                        onChange={(s) =>
                          change((d) => {
                            d.education.find((x) => x.id === entry.id)!.notes =
                              s;
                          })
                        }
                      />
                      <p className="hint">
                        {courseSummary(resolveCourse(entry))}
                      </p>
                      <ReferenceButton
                        title={
                          resolveCourse(entry).weapon
                            ? "Владение оружием"
                            : "Формальное и неформальное обучение"
                        }
                      >
                        Правила обучения
                      </ReferenceButton>
                      <Errors errors={errors} />
                    </div>
                  )}
                </article>
              ),
            )}
          </div>
        )}
        <Errors
          errors={
            education.remaining < 0
              ? ["Бюджет начального образования превышен."]
              : []
          }
        />
        <Errors errors={education.errors} />
      </Section>
      <Section title="Языки и грамотность">
        <div className="language-tags">
          {languageList(c).map((x) => (
            <span key={x.name}>
              {x.name} <small>{x.literate ? "речь и письмо" : "устно"}</small>
            </span>
          ))}
        </div>
        {c.mode === "campaign" && (
          <button
            onClick={() =>
              change((d) => {
                d.languages.push({
                  name: "Новый язык",
                  spoken: true,
                  literate: false,
                  reason: "Согласованное обучение",
                });
              })
            }
          >
            Добавить язык вручную
          </button>
        )}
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
      {c.mode === "campaign" && (
        <Section title="Совершенствование Черт">
          <p>
            Ориентир повышения Силы на 1 при текущей Силе{" "}
            {permanentScores(c).strength}:{" "}
            {traitTrainingDays(permanentScores(c).strength) === null
              ? "обычный рост завершён"
              : fmtDays(traitTrainingDays(permanentScores(c).strength)!)}
            .
          </p>
          <p className="hint">
            Подготовку записывают отдельным согласованным курсом. После её
            завершения постоянную поправку Черты меняют в общих сведениях.
            Начальное образование для этого не расходуется.
          </p>
        </Section>
      )}
      {custom && (
        <Modal
          title="Собственный курс по решению Рефери"
          close={() => setCustom(false)}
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
            disabled={!customName.trim() || !customBody.trim()}
            onClick={() => {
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
                const entry = makeStudy(d, definition.id, "", definition);
                entry.requirementsConfirmed = true;
                entry.reason = customBody;
                d.education.push(entry);
              });
              setCustom(false);
            }}
          >
            Добавить согласованный курс
          </button>
        </Modal>
      )}
    </>
  );
}
function StudyBreak({ id, c, change }: ScreenProps & { id: string }) {
  const [start, setStart] = useState(Math.floor(c.magic.timeHours / 24)),
    [days, setDays] = useState(1);
  return (
    <details>
      <summary>Учесть перерыв</summary>
      <div className="fields two">
        <Num
          label="Личный день начала перерыва"
          value={start}
          min={0}
          onChange={setStart}
        />
        <Num
          label="Длительность перерыва, дней"
          value={days}
          min={1}
          onChange={setDays}
        />
      </div>
      <button onClick={() => change((d) => addStudyBreak(d, id, start, days))}>
        Записать перерыв и применить последствия
      </button>
    </details>
  );
}
