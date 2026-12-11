import type { Course } from "../data";
import { fmtDays } from "../engine/core";
import { educationResult, type EducationEntry } from "../engine/education";
import {
  studyTopic,
  trainingName,
  weaponName,
} from "../presentation/education";
import { proficiencyLabel } from "../presentation/shop";
import { Markdown, type ScreenProps } from "./shared";

export function CourseDetails({
  course,
  result,
}: {
  course: Course;
  result?: EducationEntry;
}) {
  const actual =
    result?.grants.filter(
      (id) =>
        id !== result.entry.courseId &&
        !id.startsWith("weapon:") &&
        trainingName(id) !== course.name,
    ) ?? [];
  const weapons = Object.entries(result?.weaponModifiers ?? {});
  return (
    <details className="course-more">
      <summary>Подробнее</summary>
      {result && (
        <div className="acquired-training">
          <p>
            <b>
              {result.complete ? "Программа освоена" : "Обучение не завершено"}
            </b>
            {studyTopic(result.entry) ? ` · ${studyTopic(result.entry)}` : ""}.
          </p>
          {!result.complete && (
            <p>
              Пройдено: {fmtDays(result.progress)}. Полный срок:{" "}
              {fmtDays(result.plan.days)}. Возможности полной программы ниже
              доступны после её завершения; отдельная фактическая оружейная
              практика указана отдельно.
            </p>
          )}
          {actual.length > 0 && (
            <p>Приобретено: {actual.map(trainingName).join(" · ")}.</p>
          )}
          {weapons.length > 0 && (
            <ul>
              {weapons.map(([id, n]) => (
                <li key={id}>
                  {weaponName(id)} · {proficiencyLabel(n)}
                </li>
              ))}
            </ul>
          )}
          {!result.complete && !weapons.length && (
            <p>Включённые умения полной программы ещё не приобретены.</p>
          )}
          {result.plan.reason !== "Полный курс" && <p>{result.plan.reason}.</p>}
          {result.entry.extraLanguage && (
            <p>Дополнительный язык: {result.entry.extraLanguage}.</p>
          )}
          {result.entry.notes && <p>{result.entry.notes}</p>}
        </div>
      )}
      <p className="hint">
        {result && !result.complete
          ? "Полная программа и возможности дальнейшего обучения"
          : "Содержание программы и возможности дальнейшего обучения"}
      </p>
      <Markdown>{course.body}</Markdown>
      {course.requirements && !course.body.includes(course.requirements) && (
        <p>Требования: {course.requirements}</p>
      )}
    </details>
  );
}

export function LearnedEducation({
  c,
  change,
  notice,
  heading = true,
}: ScreenProps & { heading?: boolean }) {
  const result = educationResult(c),
    creation = c.mode === "creation";
  const groups = creation
    ? [{ name: "Начальное образование", entries: result.entries }]
    : [
        {
          name: "Освоенное образование",
          entries: result.entries.filter((x) => x.complete),
        },
        {
          name: "В процессе обучения",
          entries: result.entries.filter((x) => !x.complete),
        },
      ];
  return (
    <div className="learned-education">
      {groups.map((group, i) => (
        <div key={group.name}>
          {(heading || i > 0) && group.entries.length > 0 && (
            <h3>
              {group.name} · {group.entries.length}
            </h3>
          )}
          {group.entries.map((row) => (
            <article
              className="selected-course"
              data-study={row.entry.id}
              key={row.entry.id}
            >
              <div>
                <b>{row.course.name}</b>
                <small>
                  {[
                    studyTopic(row.entry),
                    !row.complete ? "Не завершено" : "",
                    fmtDays(creation ? row.spent : row.plan.days),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {row.errors
                  .filter((x) => !x.startsWith("Подтвердите наличие"))
                  .map((x) => (
                    <small className="danger" key={x}>
                      {x}
                    </small>
                  ))}
                <CourseDetails course={row.course} result={row} />
              </div>
              {creation && (
                <button
                  aria-label={`Удалить курс ${row.course.name}`}
                  onClick={() => {
                    change((d) => {
                      d.education = d.education.filter(
                        (x) => x.id !== row.entry.id,
                      );
                      d.generation.educationApproved = false;
                      for (const e of d.education)
                        if (e.initial) e.requirementsConfirmed = false;
                    });
                    notice(
                      "Программа удалена. Сроки зависимых курсов и бюджет пересчитаны; проверьте оставшееся время.",
                    );
                  }}
                >
                  ×
                </button>
              )}
            </article>
          ))}
        </div>
      ))}
    </div>
  );
}
