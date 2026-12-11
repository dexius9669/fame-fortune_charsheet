import type { Course } from "../data";
import { fmtDays } from "../engine/core";
import { educationResult, type EducationEntry } from "../engine/education";
import {
  courseSummary,
  studyTopic,
  trainingName,
  weaponName,
} from "../presentation/education";
import { proficiencyLabel } from "../presentation/shop";
import { ReferenceButton, type ScreenProps } from "./shared";

function referenceFor(course: Course) {
  return course.weapon
    ? "Владение оружием"
    : "Формальное и неформальное обучение";
}

export function CourseDetails({
  course,
  result,
  gained = [],
  weapons = {},
}: {
  course: Course;
  result?: EducationEntry;
  gained?: string[];
  weapons?: Record<string, number>;
}) {
  const ids = result ? result.grants : gained;
  const actual = ids.filter(
    (id) =>
      id !== course.id &&
      !id.startsWith("weapon:") &&
      trainingName(id) !== course.name,
  );
  const weaponRows = Object.entries(result?.weaponModifiers ?? weapons);
  return (
    <div className="course-facts">
      {result ? (
        <>
          <p className="course-gains">
            {result.complete ? "Освоено" : "Обучение не завершено"}.
          </p>
          {!result.complete && (
            <p className="hint">
              Пройдено {fmtDays(result.progress)} из {fmtDays(result.plan.days)}
              . Осталось{" "}
              {fmtDays(Math.max(0, result.plan.days - result.progress))}.
            </p>
          )}
          {weaponRows.map(([id, n]) => (
            <p className="course-benefit" key={id}>
              {weaponName(id)}: {proficiencyLabel(n)}
              {n === 1 ? " к БА" : ""}.
            </p>
          ))}
          {actual.length > 0 && (
            <p className="course-benefit">
              Приобретено: {actual.map(trainingName).join(" · ")}.
            </p>
          )}
          {!weaponRows.length && !actual.length && (
            <p className="hint">
              {result.complete
                ? courseSummary(course)
                : "Умения полной программы появятся после её завершения."}
            </p>
          )}
          {result.plan.reason !== "Полный курс" && (
            <p className="hint">{result.plan.reason}.</p>
          )}
          {result.entry.extraLanguage && (
            <p className="hint">
              Дополнительный язык: {result.entry.extraLanguage}.
            </p>
          )}
          {result.entry.notes && <p className="hint">{result.entry.notes}</p>}
        </>
      ) : (
        <>
          {course.requirements && (
            <p className="micro">Требования: {course.requirements}</p>
          )}
          {weaponRows.map(([id, n]) => (
            <p className="course-benefit" key={id}>
              {weaponName(id)}: {proficiencyLabel(n)}
              {n === 1 ? " к БА" : ""}.
            </p>
          ))}
          {actual.length > 0 && (
            <p className="course-benefit">
              Даёт: {actual.map(trainingName).join(" · ")}.
            </p>
          )}
        </>
      )}
      <ReferenceButton title={referenceFor(course)}>
        {course.weapon
          ? `Правила: ${referenceFor(course)}`
          : "Правила обучения"}
      </ReferenceButton>
    </div>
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
