import { catalogs, groupNames, spellById } from "../data";
import {
  creationEducationReady,
  educationReadinessHint,
  fmtDays,
  permanentScores,
} from "../engine/core";
import { educationResult, languageList, makeStudy } from "../engine/education";
import {
  arts,
  faeSequence,
  formulaLearningErrors,
  knownSpells,
  starterFormulas,
  strainLimit,
} from "../engine/magic";
import {
  Check,
  Errors,
  Field,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import { FormulaCard } from "./FormulaCard";

export function InitialMagic({
  c,
  change,
  showFae,
}: ScreenProps & { showFae: boolean }) {
  const sorcery = arts(c).some((x) => x.id === "sorcery"),
    known = knownSpells(c);
  if (c.mode !== "creation") return null;
  if (!sorcery && !showFae) return null;
  const ready = creationEducationReady(c);
  if (permanentScores(c).mind < 10)
    return (
      <Section title="Сверхъестественное обучение">
        <p>
          Для первого освоения нужен Ум 10; сейчас {permanentScores(c).mind}.
          Доступность наставника и условия определяет Рефери.
        </p>
      </Section>
    );
  const initial = c.magic.known.filter(
    (id) => spellById[id]?.group === "common",
  );
  return (
    <Section title="Начальное сверхъестественное обучение">
      {sorcery && (
        <>
          <h3>Выберите три Общие формулы · {initial.length} / 3</h3>
          <p>
            Колдовское ученичество завершено. Предел Напряжения:{" "}
            <b>{strainLimit(c)}</b>. Показаны формулы с допустимым начальным
            режимом.
          </p>
          <div className="fields two">
            <Select
              label="Колдовской путь"
              value={c.magic.path}
              onChange={(s) =>
                change((d) => {
                  d.magic.path = s as typeof d.magic.path;
                })
              }
              options={[
                { value: "undecided", label: "Пока не определён" },
                { value: "independent", label: "Независимый" },
                { value: "light", label: "Свет" },
                { value: "dark", label: "Тьма" },
              ]}
            />
            {c.magic.path === "independent" && (
              <Select
                label="Дополнительная традиция независимого пути"
                value={c.magic.additional}
                onChange={(s) =>
                  change((d) => {
                    d.magic.additional = s as typeof d.magic.additional;
                  })
                }
                options={[
                  { value: "", label: "Не выбрана" },
                  { value: "light", label: "Свет" },
                  { value: "dark", label: "Тьма" },
                ]}
              />
            )}
          </div>
          <p className="hint">
            Общие Чары стоят обычно. Особые для Света и Тьмы стоят вдвое.
            Независимый путь может освоить одну из традиций Света или Тьмы с
            двойным Напряжением. Время подготовки и спасбросок сохраняются по
            базовой стоимости.
          </p>
          <div className="initial-formulas">
            {starterFormulas(c).map((s) => (
              <FormulaCard
                key={s.id}
                spell={s}
                c={c}
                personal
                defaultOpen
              >
                <Check
                  label={s.name}
                  value={initial.includes(s.id)}
                  disabled={!initial.includes(s.id) && initial.length >= 3}
                  onChange={(v) =>
                    change((d) => {
                      d.magic.known = v
                        ? [...new Set([...d.magic.known, s.id])]
                        : d.magic.known.filter((id) => id !== s.id);
                    })
                  }
                />
              </FormulaCard>
            ))}
          </div>
        </>
      )}
      {showFae && (
        <>
          <h3>Песни и Руны фэйри</h3>
          <p className="hint">
            Нужны язык традиции, наставник и соответствующая музыкальная или
            ремесленная подготовка. Последовательности Песен и Рун независимы.
          </p>
          <div className="fields two">
            <Select
              label="Народная традиция фэйри"
              value={c.magic.tradition}
              onChange={(s) =>
                change((d) => {
                  d.magic.tradition = s;
                })
              }
              options={[
                { value: "", label: "Выберите традицию" },
                ...catalogs.traditions.map((x) => ({
                  value: x.id,
                  label: x.name,
                })),
              ]}
            />
            <Select
              label="Язык традиции фэйри"
              value={c.magic.faeLanguage}
              onChange={(s) =>
                change((d) => {
                  d.magic.faeLanguage = s;
                })
              }
              options={[
                { value: "", label: "Выберите известный язык" },
                ...languageList(c)
                  .filter((x) => x.spoken)
                  .map((x) => ({ value: x.name, label: x.name })),
              ]}
            />
            <Field
              label="Наставник искусства фэйри"
              value={c.magic.mentor}
              onChange={(s) =>
                change((d) => {
                  d.magic.mentor = s;
                })
              }
            />
            <Select
              label="Основание доступа человека"
              value={c.magic.access}
              onChange={(s) =>
                change((d) => {
                  d.magic.access = s as typeof d.magic.access;
                })
              }
              options={[
                { value: "ordinary", label: "Обычное: 3 Песни / 4 Руны" },
                {
                  value: "raised",
                  label: "Воспитание фэйри: 10 Песен / 5 Рун",
                },
                {
                  value: "druid",
                  label:
                    "Посвящение друида: 6 Песен / все допустимые Руны",
                },
              ]}
            />
          </div>
          <Check
            label="Язык, наставник и соответствующая подготовка согласованы с Рефери"
            value={c.magic.prerequisitesConfirmed}
            onChange={(v) =>
              change((d) => {
                d.magic.prerequisitesConfirmed = v;
              })
            }
          />
          {(["song", "rune"] as const).map((group) => {
            const next = faeSequence(c, group).find(
              (s) => !known.includes(s.id),
            );
            if (!next) return null;
            const errors = formulaLearningErrors(c, next),
              entry = makeStudy(c, "formula:" + next.id),
              enough =
                ready && entry.assignedDays <= educationResult(c).remaining;
            return (
              <div key={group} className="fae-next">
                <h4>
                  {groupNames[group]} · следующая: {next.name}
                </h4>
                <FormulaCard spell={next} c={c} personal defaultOpen>
                  <p>
                    {fmtDays(entry.assignedDays)} непрерывно.{" "}
                    {!ready
                      ? "Начальное образование пока недоступно."
                      : enough
                        ? ""
                        : "Недостаточно начального образования."}
                  </p>
                  <Errors errors={errors} title="Условия обучения" />
                  <button
                    disabled={errors.length > 0 || !enough}
                    onClick={() =>
                      change((d) => {
                        if (!creationEducationReady(d))
                          throw new Error(educationReadinessHint);
                        const errors = formulaLearningErrors(d, next);
                        if (errors.length) throw new Error(errors[0]);
                        const e = makeStudy(d, "formula:" + next.id);
                        if (e.assignedDays > educationResult(d).remaining)
                          throw new Error("Недостаточно времени.");
                        e.requirementsConfirmed =
                          d.generation.educationApproved;
                        e.mentor = d.magic.mentor;
                        d.education.push(e);
                      })
                    }
                  >
                    Изучить: {next.name}
                  </button>
                </FormulaCard>
              </div>
            );
          })}
        </>
      )}
    </Section>
  );
}
