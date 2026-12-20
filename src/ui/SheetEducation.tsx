import { useEffect, useRef, useState } from "react";
import { catalogs, courseById, type Course } from "../data";
import { permanentScores } from "../engine/core";
import {
  addCustomEducationRecord,
  addEducationRecord,
  campaignEducation,
  completeStudy,
  educationTopicError,
  hasEducationRecord,
  languageList,
  startSorceryStudy,
  type CampaignEducationEntry,
} from "../engine/education";
import { syncArts } from "../engine/magic";
import type { Study } from "../model/character";
import {
  courseTopics,
  defaultTopic,
  educationTopicLabel,
  needsTopic,
  studyTopic,
  trainingName,
  weaponName,
} from "../presentation/education";
import { proficiencyLabel } from "../presentation/shop";
import { courseMatchesQuery } from "./CreationEducation";
import { MagicLearning } from "./MagicLearning";
import { Field, Modal, Num, Section, Select, type ScreenProps } from "./shared";
import { dayText } from "./text";

const stageOptions = [
  { value: "-1", label: "Без подготовки −1" },
  { value: "0", label: "Подготовка 0 (половина)" },
  { value: "1", label: "Владение +1" },
];

const isLanguageCourse = (id: string) => id === "language" || id === "literacy";

const courseHasStage = (course: Course, courseId = course.id) =>
  !!course.weapon || courseId === "unarmed";

function duplicateCustomName(c: ScreenProps["c"], name: string, exceptId = "") {
  const key = name.trim().toLocaleLowerCase("ru");
  if (!key) return false;
  return c.education.some((x) => {
    if (x.id === exceptId) return false;
    const other = x.custom
      ? x.custom.name
      : (courseById[x.courseId]?.name ?? "");
    return other.toLocaleLowerCase("ru") === key;
  });
}

export function SheetEducation(props: ScreenProps & { openMagic?: boolean }) {
  const { c, change, notice, openMagic } = props;
  const education = campaignEducation(c);
  const { entries, known } = education;
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [configure, setConfigure] = useState<Course | null>(null);
  const [topic, setTopic] = useState("");
  const [stage, setStage] = useState("1");
  const [customName, setCustomName] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editTopic, setEditTopic] = useState("");
  const [editName, setEditName] = useState("");
  const [magicOpen, setMagicOpen] = useState(openMagic ?? false);
  const magicRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMagic) return;
    setMagicOpen(true);
    if (typeof requestAnimationFrame !== "function") return;
    const frame = requestAnimationFrame(() => {
      magicRef.current?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [openMagic]);

  const professions = entries.filter(
    (row) => row.course.category === "Профессии",
  );
  const languageEntries = entries.filter((row) =>
    isLanguageCourse(row.entry.courseId),
  );
  const skillEntries = entries.filter(
    (row) =>
      row.course.category !== "Профессии" &&
      !isLanguageCourse(row.entry.courseId),
  );
  const ownKeys = new Set(entries.map((row) => row.ownKey));
  const derivedLabels = [
    ...new Set(
      [...known]
        .filter(
          (key) =>
            !key.startsWith("language:") &&
            !key.startsWith("literacy:") &&
            !ownKeys.has(key),
        )
        .map((key) =>
          key.startsWith("weapon:")
            ? `${trainingName(key)} · ${proficiencyLabel(1)}`
            : trainingName(key),
        ),
    ),
  ].sort((a, b) => a.localeCompare(b, "ru"));

  const searching = query.trim() !== "";
  const rows = searching
    ? catalogs.courses.filter((course) => courseMatchesQuery(course, query))
    : [];

  const topicSelectOptions = (courseId: string, current: string) => {
    const options = (courseTopics(c, courseId) ?? []).map((value) => ({
      value,
      label: courseId === "soldier-bow" ? weaponName(value) : value,
    }));
    if (current && !options.some((option) => option.value === current))
      options.push({
        value: current,
        label: courseId === "soldier-bow" ? weaponName(current) : current,
      });
    return options;
  };

  const openAdd = () => {
    setQuery("");
    setConfigure(null);
    setTopic("");
    setStage("1");
    setCustomName("");
    setAddOpen(true);
  };

  const markMastered = (id: string) => {
    change((d) => {
      completeStudy(d, id);
      syncArts(d);
    });
  };

  const removeEntry = (id: string) => {
    change((d) => {
      d.education = d.education.filter((x) => x.id !== id);
    });
  };

  const addSimple = (course: Course) => {
    const value = defaultTopic(c, course.id);
    if (hasEducationRecord(c, course.id, value)) return;
    if (course.id === "sorcery" && permanentScores(c).mind < 10) return;
    change((d) => {
      addEducationRecord(d, course.id, defaultTopic(d, course.id));
      syncArts(d);
    });
    setAddOpen(false);
    notice(`Добавлено: ${course.name}.`);
  };

  const chooseCourse = (course: Course) => {
    if (!needsTopic(course.id) && !courseHasStage(course)) {
      addSimple(course);
      return;
    }
    setConfigure(course);
    setTopic(defaultTopic(c, course.id));
    setStage("1");
  };

  const configureTopic = configure
    ? needsTopic(configure.id)
      ? topic
      : defaultTopic(c, configure.id)
    : "";
  const configureDuplicate =
    !!configure && hasEducationRecord(c, configure.id, configureTopic);
  const configureTopicIssue = configure
    ? educationTopicError(configure.id, configureTopic)
    : "";
  const configureBlocked =
    !configure || !!configureTopicIssue || configureDuplicate;

  const addConfigured = () => {
    if (!configure || configureBlocked) return;
    const course = configure;
    const stageValue = Number(stage);
    change((d) => {
      addEducationRecord(
        d,
        course.id,
        needsTopic(course.id) ? configureTopic : defaultTopic(d, course.id),
        courseHasStage(course) ? stageValue : undefined,
      );
      syncArts(d);
    });
    setConfigure(null);
    setAddOpen(false);
    notice(`Добавлено: ${course.name}.`);
  };

  const addCustom = (name: string) => {
    const clean = name.trim();
    if (!clean || duplicateCustomName(c, clean)) return;
    change((d) => {
      addCustomEducationRecord(d, clean);
      syncArts(d);
    });
    setCustomName("");
    setConfigure(null);
    setAddOpen(false);
    notice(`Добавлено: ${clean}.`);
  };

  const updateEditing = (fn: (entry: Study) => void) => {
    if (!editingId) return;
    change((d) => {
      const target = d.education.find((x) => x.id === editingId);
      if (target) fn(target);
    });
  };

  const openEdit = (row: CampaignEducationEntry) => {
    setEditingId(row.entry.id);
    setEditTopic(row.entry.topic);
    setEditName(row.entry.custom?.name ?? "");
  };

  const renderEntry = (row: CampaignEducationEntry) => {
    const { entry, course, complete, stage: currentStage } = row;
    const special = studyTopic(entry);
    const showStage = courseHasStage(course, entry.courseId);
    const partialStage =
      !complete &&
      entry.stage !== undefined &&
      entry.stage < 1 &&
      entry.studiedDays === 0 &&
      entry.assignedDays === 0;
    let line: string;
    if (!complete) {
      line = partialStage
        ? `${course.name}${special ? " · " + special : ""} · ${proficiencyLabel(entry.stage!)}`
        : `${course.name}${special ? " · " + special : ""} · изучается · пройдено ${dayText(entry.studiedDays)}`;
    } else {
      line = `${course.name}${special ? " · " + special : ""}${
        showStage && currentStage !== null
          ? ` · ${proficiencyLabel(currentStage)}`
          : ""
      }`;
    }
    return (
      <article
        className="sheet-education-row"
        data-study={entry.id}
        data-course={entry.courseId}
        key={entry.id}
      >
        <span className="sheet-education-line">{line}</span>
        <div className="sheet-education-actions">
          {!complete && (
            <button onClick={() => markMastered(entry.id)}>
              Отметить освоенным
            </button>
          )}
          <button onClick={() => openEdit(row)}>Изменить</button>
        </div>
      </article>
    );
  };

  const editingRow =
    entries.find((row) => row.entry.id === editingId) ?? null;
  const editTopicEditable =
    !!editingRow &&
    !editingRow.entry.custom &&
    !courseHasStage(editingRow.course, editingRow.entry.courseId) &&
    (needsTopic(editingRow.entry.courseId) ||
      editingRow.entry.courseId === "sorcery" ||
      editingRow.entry.topic.trim() !== "");
  const editTopicDuplicate =
    !!editingRow &&
    editTopicEditable &&
    hasEducationRecord(
      c,
      editingRow.entry.courseId,
      editTopic,
      editingRow.entry.id,
    );
  const editTopicIssue = editingRow
    ? editTopicEditable
      ? educationTopicError(editingRow.entry.courseId, editTopic) ||
        (editTopicDuplicate ? "Уже записано" : "")
      : ""
    : "";
  const editNameIssue = editingRow?.entry.custom
    ? !editName.trim()
      ? "Укажите название."
      : duplicateCustomName(c, editName, editingRow.entry.id)
        ? "Уже записано"
        : ""
    : "";
  const weaponPractice =
    editingRow &&
    !editingRow.complete &&
    editingRow.course.category === "Профессии"
      ? catalogs.courses.filter((x) => {
          if (!x.weapon) return false;
          if (editingRow.entry.courseId === "ranger")
            return x.weapon === "handaxe";
          if (
            [
              "sailor",
              "soldier-spear",
              "soldier-crossbow",
              "soldier-bow",
            ].includes(editingRow.entry.courseId)
          )
            return [
              "dagger",
              "spear",
              "crossbow",
              "shortbow",
              "longbow",
              "compositebow",
            ].includes(x.weapon);
          return false;
        })
      : [];

  return (
    <>
      <Section
        title="Образование"
        aside={
          <button className="text-button" onClick={openAdd}>
            Добавить
          </button>
        }
      >
        {entries.length === 0 && (
          <p className="hint">
            Записей об образовании пока нет. Добавьте профессию, умение или
            язык кнопкой «Добавить».
          </p>
        )}
        <div className="sheet-education-group">
          <h3>Профессии</h3>
          {professions.length > 0 ? (
            <div className="sheet-education-rows">
              {professions.map(renderEntry)}
            </div>
          ) : (
            <p className="hint">Профессии не записаны.</p>
          )}
        </div>
        <div className="sheet-education-group">
          <h3>Умения</h3>
          {skillEntries.length > 0 && (
            <div className="sheet-education-rows">
              {skillEntries.map(renderEntry)}
            </div>
          )}
          {derivedLabels.length > 0 && (
            <ul
              className="sheet-education-derived"
              aria-label="Умения, полученные по программам"
            >
              {derivedLabels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          )}
          {skillEntries.length === 0 && derivedLabels.length === 0 && (
            <p className="hint">Умения не записаны.</p>
          )}
        </div>
        <div className="sheet-education-group">
          <h3>Языки</h3>
          <div className="language-tags sheet-education-tags">
            {languageList(c).map((language) => (
              <span key={language.name}>
                {language.name}{" "}
                <small>
                  {language.literate ? "речь и письмо" : "устно"}
                </small>
              </span>
            ))}
          </div>
          {languageEntries.length > 0 && (
            <div className="sheet-education-rows">
              {languageEntries.map(renderEntry)}
            </div>
          )}
        </div>
        <div className="sheet-education-magic-toggle">
          <button
            className="text-button"
            aria-expanded={magicOpen}
            onClick={() => setMagicOpen(!magicOpen)}
          >
            Сверхъестественное обучение
          </button>
        </div>
        {magicOpen && (
          <div className="sheet-education-magic" ref={magicRef}>
            <MagicLearning
              c={c}
              change={change}
              notice={notice}
              onStartSorcery={() =>
                change((d) => {
                  startSorceryStudy(d);
                })
              }
              sorceryAvailable={permanentScores(c).mind >= 10}
            />
          </div>
        )}
      </Section>
      {addOpen && (
        <Modal title="Добавить запись" close={() => setAddOpen(false)}>
          <Field
            label="Поиск обучения"
            value={query}
            placeholder="Плавание, егерь, кинжал…"
            onChange={(value) => {
              setQuery(value);
              setConfigure(null);
            }}
          />
          {configure ? (
            <div className="sheet-education-config">
              <h3>{configure.name}</h3>
              {needsTopic(configure.id) &&
                (courseTopics(c, configure.id) ? (
                  <Select
                    label={educationTopicLabel(configure.id)}
                    value={topic}
                    onChange={setTopic}
                    options={topicSelectOptions(configure.id, topic)}
                  />
                ) : (
                  <Field
                    label={educationTopicLabel(configure.id)}
                    value={topic}
                    onChange={setTopic}
                  />
                ))}
              {courseHasStage(configure) && (
                <Select
                  label="Ступень подготовки"
                  value={stage}
                  onChange={setStage}
                  options={stageOptions}
                />
              )}
              {configureTopicIssue && (
                <p className="hint">{configureTopicIssue}</p>
              )}
              {configureDuplicate && <p className="hint">Уже записано</p>}
              <div className="toolbar">
                <button
                  className="primary"
                  disabled={configureBlocked}
                  onClick={addConfigured}
                >
                  Добавить запись
                </button>
                <button onClick={() => setConfigure(null)}>Назад</button>
              </div>
            </div>
          ) : searching ? (
            <div className="sheet-education-search-results">
              {rows.map((course) => {
                const simpleDuplicate =
                  !needsTopic(course.id) &&
                  !courseHasStage(course) &&
                  hasEducationRecord(c, course.id, defaultTopic(c, course.id));
                const mindBlocked =
                  course.id === "sorcery" && permanentScores(c).mind < 10;
                const simpleBlocked = simpleDuplicate || mindBlocked;
                return (
                  <div
                    className="sheet-education-search-row"
                    key={course.id}
                    data-course={course.id}
                  >
                    <div className="sheet-education-search-name">
                      <b>{course.name}</b>
                      {simpleDuplicate && <small>Уже записано</small>}
                      {mindBlocked && <small>Нужен Ум 10 или выше</small>}
                    </div>
                    <button
                      disabled={simpleBlocked}
                      onClick={() => chooseCourse(course)}
                    >
                      Добавить: {course.name}
                    </button>
                  </div>
                );
              })}
              {rows.length === 0 && (
                <>
                  {duplicateCustomName(c, query.trim()) && (
                    <p className="hint">Уже записано</p>
                  )}
                  <button
                    disabled={
                      !query.trim() || duplicateCustomName(c, query.trim())
                    }
                    onClick={() => addCustom(query.trim())}
                  >
                    Добавить свою запись: {query.trim()}
                  </button>
                </>
              )}
            </div>
          ) : (
            <p className="hint">
              Введите название обучения, чтобы найти его в каталоге.
            </p>
          )}
          <details className="sheet-education-custom">
            <summary>Своя запись</summary>
            <Field
              label="Название записи"
              value={customName}
              onChange={setCustomName}
            />
            {duplicateCustomName(c, customName) && (
              <p className="hint">Уже записано</p>
            )}
            <button
              className="primary"
              disabled={
                !customName.trim() || duplicateCustomName(c, customName)
              }
              onClick={() => addCustom(customName)}
            >
              Добавить запись
            </button>
          </details>
        </Modal>
      )}
      {editingRow && (
        <Modal title="Изменить запись" close={() => setEditingId("")}>
          <h3 className="sheet-education-edit-title">
            {editingRow.course.name}
            {studyTopic(editingRow.entry)
              ? ` · ${studyTopic(editingRow.entry)}`
              : ""}
          </h3>
          <div className="fields">
            {editingRow.entry.custom && (
              <>
                <Field
                  label="Название"
                  value={editName}
                  onChange={(value) => {
                    setEditName(value);
                    const clean = value.trim();
                    if (
                      !clean ||
                      duplicateCustomName(c, clean, editingRow.entry.id)
                    )
                      return;
                    updateEditing((entry) => {
                      if (entry.custom) entry.custom.name = clean;
                    });
                  }}
                />
                {editNameIssue && <p className="hint">{editNameIssue}</p>}
              </>
            )}
            {editTopicEditable && (
              <>
                {courseTopics(c, editingRow.entry.courseId) ? (
                  <Select
                    label={educationTopicLabel(editingRow.entry.courseId)}
                    value={editTopic}
                    onChange={(value) => {
                      setEditTopic(value);
                      if (
                        educationTopicError(
                          editingRow.entry.courseId,
                          value,
                        ) ||
                        hasEducationRecord(
                          c,
                          editingRow.entry.courseId,
                          value,
                          editingRow.entry.id,
                        )
                      )
                        return;
                      updateEditing((entry) => {
                        entry.topic = value;
                      });
                    }}
                    options={topicSelectOptions(
                      editingRow.entry.courseId,
                      editTopic,
                    )}
                  />
                ) : (
                  <Field
                    label={educationTopicLabel(editingRow.entry.courseId)}
                    value={editTopic}
                    onChange={(value) => {
                      setEditTopic(value);
                      if (
                        educationTopicError(
                          editingRow.entry.courseId,
                          value,
                        ) ||
                        hasEducationRecord(
                          c,
                          editingRow.entry.courseId,
                          value,
                          editingRow.entry.id,
                        )
                      )
                        return;
                      updateEditing((entry) => {
                        entry.topic = value;
                      });
                    }}
                  />
                )}
                {editTopicIssue && <p className="hint">{editTopicIssue}</p>}
              </>
            )}
            {courseHasStage(editingRow.course, editingRow.entry.courseId) && (
              <Select
                label="Ступень подготовки"
                value={String(editingRow.stage ?? 1)}
                onChange={(value) =>
                  updateEditing((entry) => {
                    const next = Number(value);
                    entry.stage = next;
                    entry.completed = next >= 1;
                  })
                }
                options={stageOptions}
              />
            )}
            {!editingRow.complete && (
              <Num
                label="Пройдено, дней"
                value={editingRow.entry.studiedDays}
                min={0}
                step="any"
                onChange={(value) =>
                  updateEditing((entry) => {
                    entry.studiedDays = value;
                  })
                }
              />
            )}
            {weaponPractice.length > 0 && (
              <div className="sheet-education-weapon-practice">
                <h4>Оружейная практика</h4>
                <div className="fields three">
                  {weaponPractice.map((x) => (
                    <Num
                      key={x.id}
                      label={`${x.name}, дней`}
                      value={editingRow.entry.weaponProgress[x.weapon!] ?? 0}
                      min={0}
                      max={editingRow.entry.studiedDays}
                      onChange={(value) =>
                        updateEditing((entry) => {
                          entry.weaponProgress[x.weapon!] = value;
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            )}
            <Field
              label="Заметки об обучении"
              value={editingRow.entry.notes}
              multiline
              onChange={(value) =>
                updateEditing((entry) => {
                  entry.notes = value;
                })
              }
            />
          </div>
          <div className="toolbar">
            {!editingRow.complete && (
              <button
                onClick={() => {
                  markMastered(editingRow.entry.id);
                  setEditingId("");
                }}
              >
                Отметить освоенным
              </button>
            )}
            <button
              className="danger-button"
              onClick={() => {
                removeEntry(editingRow.entry.id);
                setEditingId("");
              }}
            >
              Удалить запись
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
