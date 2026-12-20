import { TraitRollHistory } from "./TraitRollHistory";
export { TraitRollHistory } from "./TraitRollHistory";
import { useState } from "react";
import {
  origins,
  physicalTraits,
  traits,
  traitNames,
  type Trait,
} from "../model/character";
import {
  ageLossRequired,
  ageRow,
  doubleAge,
  educationBudget,
  fmtDays,
  initialStrainLimit,
  missingTraits,
  originDetermined,
  quality,
  rollOrigin,
  rollTraits,
  rolledTraits,
  strengthCategory,
  strengthNames,
  sum,
  woundLimit,
} from "../engine/core";
import { scores } from "../engine/equipment";
import { inheritanceProbability } from "../engine/inheritance";
import { Identity, OriginScreen } from "./Identity";
import { Inheritance } from "./Inheritance";
import { StrengthTraining } from "./StrengthTraining";
import { Check, Field, Num, Section, type ScreenProps } from "./shared";
import { ageText } from "./text";

export function TraitStep(props: ScreenProps) {
  const { c, change } = props,
    current = scores(c);
  const rolled = rolledTraits(c),
    missing = missingTraits(c),
    manual = c.generation.manual,
    // C01: an incomplete set keeps the manual adjudication path visible.
    openManual = rolled.length > 0 && missing.length > 0 && !manual;
  const describe = (t: Trait, value: number) =>
    quality(value)
      .replace(/ое$/, t === "mind" ? "ый" : t === "health" ? "ое" : "ая")
      .replace(
        "Выдающееся",
        t === "mind"
          ? "Выдающийся"
          : t === "health"
            ? "Выдающееся"
            : "Выдающаяся",
      );
  return (
    <>
      <Section title="С чего начинается искатель приключений">
        {rolled.length === 0 && !manual && (
          <button
            className="primary roll-traits"
            onClick={() => change((d) => rollTraits(d))}
          >
            Бросить Черты
          </button>
        )}
        {(rolled.length > 0 || manual) && (
          <>
            <div className="table-scroll">
              <table className="traits-results">
                <thead>
                  <tr>
                    <th>Черта</th>
                    <th>Значение</th>
                    <th>Оценка</th>
                  </tr>
                </thead>
                <tbody>
                  {traits.map((t) => {
                    const roll = missing.includes(t)
                      ? undefined
                      : c.generation.traitRolls[t];
                    return (
                      <tr key={t}>
                        <th scope="row">{traitNames[t]}</th>
                        <td className="numeric">
                          {manual ? (
                            <>
                              <div className="trait-table">
                                <Num
                                  label={traitNames[t]}
                                  value={c.traits.base[t]}
                                  min={0}
                                  max={999}
                                  onChange={(n) =>
                                    change((d) => {
                                      d.traits.base[t] = n;
                                    })
                                  }
                                />
                              </div>
                              {current[t] !== c.traits.base[t] && (
                                <small>
                                  {c.traits.base[t]} → {current[t]}
                                </small>
                              )}
                            </>
                          ) : roll ? (
                            <>
                              {`${roll.join(" + ")} = ${sum(roll)}`}
                              {current[t] !== sum(roll) && (
                                <small>Принято {current[t]}</small>
                              )}
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          {manual || roll ? describe(t, current[t]) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Preview c={c} />
          </>
        )}
      </Section>
      <details className="section details" open={openManual}>
        <summary>Дополнительно: ручной ввод и броски</summary>
        <Check
          label="Ручной режим всего создания по решению Рефери"
          value={c.generation.manual}
          onChange={(v) =>
            change((d) => {
              d.generation.manual = v;
            })
          }
        />
        {c.generation.manual && (
          <>
            <Field
              label="Примечание к ручному вводу (необязательно)"
              value={c.generation.manualReason}
              onChange={(s) =>
                change((d) => {
                  d.generation.manualReason = s;
                })
              }
            />
          </>
        )}
        <TraitRollHistory c={c} />
      </details>
    </>
  );
}
function Preview({ c }: Pick<ScreenProps, "c">) {
  const current = scores(c);
  return (
    <div className="preview-stats" aria-label="Предварительные показатели">
      <span>
        Предел ранений <b>{woundLimit(c)}</b>
      </span>
      <span>
        Вместимость <b>{current.strength + 4}</b>
      </span>
      <span>
        Категория Силы{" "}
        <b>{strengthNames[strengthCategory(current.strength)]}</b>
      </span>
      <span>
        Сверхъестественное обучение{" "}
        <b>
          {current.mind >= 10
            ? `возможно, начальный Предел ${initialStrainLimit(current.mind)}`
            : "Ум ниже 10"}
        </b>
      </span>
      <small>
        Предварительно: возрастные потери могут изменить физические показатели.
      </small>
    </div>
  );
}
export function OriginStep(props: ScreenProps) {
  const { c, change } = props;
  const ready = originDetermined(c);
  const old = { ...c, age: c.generation.baseAge },
    older = { ...c, age: c.generation.baseAge * 2 };
  const required = ageLossRequired(c),
    allocated = sum(physicalTraits.map((t) => c.traits.ageLoss[t]));
  const chance = inheritanceProbability(older.age);
  const descriptions = {
    poor: "Время ранней подготовки ограничено жизнью и трудом семьи.",
    common: "Обычная подготовка в семье, хозяйстве или у наставников.",
    wealthy: "Больше времени на обучение и профессиональную подготовку.",
    noble: "Продолжительное образование благодаря положению семьи.",
  };
  return (
    <>
      <Section title="Происхождение и прожитые годы">
        {!ready ? (
          <button
            className="primary"
            onClick={() => change((d) => rollOrigin(d))}
          >
            Определить происхождение и возраст
          </button>
        ) : (
          <>
            <p className="origin-result">
              <b>{origins[c.generation.origin].name} происхождение</b> ·{" "}
              {ageText(c.age)}
            </p>
            <p>{descriptions[c.generation.origin]}</p>
            <p>
              Начальное образование: <b>{fmtDays(educationBudget(c).total)}</b>.
              Происхождение определяет время подготовки; конкретные возможности
              обучения согласуются с Рефери.
            </p>
            <StrengthTraining {...props} compact />
            {!c.generation.doubled && (
              <div className="age-comparison">
                <div>
                  <h3>Сохранить возраст</h3>
                  <dl>
                    <dt>Возраст</dt>
                    <dd>{ageText(old.age)}</dd>
                    <dt>Образование</dt>
                    <dd>{fmtDays(educationBudget(old).total)}</dd>
                    <dt>Потеря физических Черт</dt>
                    <dd>{ageRow(old.age)?.loss ?? "Рефери"}</dd>
                    <dt>Наследство</dt>
                    <dd>Проверки нет</dd>
                  </dl>
                  <button
                    className={c.generation.ageChoiceMade ? "" : "primary"}
                    onClick={() =>
                      change((d) => {
                        d.generation.ageChoiceMade = true;
                      })
                    }
                  >
                    {c.generation.ageChoiceMade
                      ? "Возраст сохранён ✓"
                      : "Сохранить возраст"}
                  </button>
                </div>
                <div>
                  <h3>Удвоить возраст</h3>
                  <dl>
                    <dt>Возраст</dt>
                    <dd>{ageText(older.age)}</dd>
                    <dt>Образование</dt>
                    <dd>{fmtDays(educationBudget(older).total)}</dd>
                    <dt>Потеря физических Черт</dt>
                    <dd>{ageLossRequired(older)} пункта</dd>
                    <dt>Шанс наследства</dt>
                    <dd>
                      {chance === null
                        ? "Решение Рефери для этого возраста"
                        : `≈ ${Math.round(chance * 100)}%`}
                    </dd>
                  </dl>
                  <button
                    disabled={
                      (c.generation.strengthTraining?.levels ?? 0) > 0
                    }
                    title={
                      (c.generation.strengthTraining?.levels ?? 0) > 0
                        ? "Сначала отмените повышение Силы за счёт начального образования."
                        : undefined
                    }
                    onClick={() =>
                      change((d) => {
                        doubleAge(d);
                        d.generation.ageChoiceMade = true;
                      })
                    }
                  >
                    Удвоить возраст
                  </button>
                  {(c.generation.strengthTraining?.levels ?? 0) > 0 && (
                    <p className="hint">
                      Сначала отмените повышение Силы за счёт начального
                      образования.
                    </p>
                  )}
                </div>
              </div>
            )}
            {required > 0 && (
              <div className="age-loss">
                <h3>Распределите возрастные потери</h3>
                <p role="status">
                  Осталось распределить: <b>{required - allocated}</b>
                </p>
                {physicalTraits.map((t) => (
                  <div className="stepper-row" key={t}>
                    <span>
                      {traitNames[t]} <b>{scores(c)[t]}</b>
                      <small>Потеря {c.traits.ageLoss[t]}</small>
                    </span>
                    <div className="stepper">
                      <button
                        aria-label={`Вернуть пункт: ${traitNames[t]}`}
                        disabled={!c.traits.ageLoss[t]}
                        onClick={() =>
                          change((d) => {
                            d.traits.ageLoss[t]--;
                          })
                        }
                      >
                        −
                      </button>
                      <span>{c.traits.ageLoss[t]}</span>
                      <button
                        aria-label={`Снизить: ${traitNames[t]}`}
                        disabled={allocated >= required || scores(c)[t] <= 2}
                        onClick={() =>
                          change((d) => {
                            d.traits.ageLoss[t]++;
                          })
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {c.generation.doubled && allocated !== required && (
              <p className="warning">
                Наследство проверяется после распределения потерь.
              </p>
            )}
          </>
        )}
      </Section>
      {c.generation.doubled && allocated === required && (
        <Inheritance {...props} />
      )}
      <details className="section details">
        <summary>
          Дополнительно: происхождение, возраст и недоступное для обучения время
        </summary>
        <Check
          label="Ручной выбор происхождения и возраста по решению Рефери"
          value={c.generation.manual}
          onChange={(v) =>
            change((d) => {
              d.generation.manual = v;
            })
          }
        />
        {c.generation.manual && (
          <Field
            label="Основание ручного выбора происхождения и возраста"
            value={c.generation.manualReason}
            onChange={(s) =>
              change((d) => {
                d.generation.manualReason = s;
              })
            }
          />
        )}
        <OriginScreen {...props} />
      </details>
    </>
  );
}
export function FinalIdentity({ c, change }: ScreenProps) {
  const edit = (key: keyof typeof c.identity, value: string) =>
    change((d) => {
      d.identity[key] = value;
    });
  return (
    <Section title="Имя и история">
      <div className="fields two">
        <Field
          label="Имя персонажа"
          value={c.identity.name}
          onChange={(s) => edit("name", s)}
        />
        <Field
          label="Народ"
          value={c.identity.people}
          onChange={(s) => edit("people", s)}
        />
        <Field
          label="Сообщество"
          value={c.identity.community}
          onChange={(s) => edit("community", s)}
        />
        <Field
          label="Родной язык"
          value={c.identity.nativeLanguage}
          onChange={(s) => edit("nativeLanguage", s)}
        />
      </div>
      <details>
        <summary>Предыстория, характер и недостатки (по желанию)</summary>
        <div className="fields two">
          {(
            [
              ["background", "Краткая предыстория"],
              ["personality", "Характер"],
              ["weakness", "Недостатки"],
              ["player", "Игрок"],
            ] as const
          ).map(([key, label]) => (
            <Field
              key={key}
              label={label}
              value={c.identity[key]}
              onChange={(s) => edit(key, s)}
              multiline={key !== "player"}
            />
          ))}
        </div>
      </details>
    </Section>
  );
}
export function IdentityOnDemand(props: ScreenProps) {
  const [edit, setEdit] = useState(false);
  return (
    <>
      <button onClick={() => setEdit(!edit)}>
        {edit ? "Закрыть общие сведения" : "Изменить общие сведения"}
      </button>
      {edit && <Identity {...props} />}
    </>
  );
}
export const traitLabel = (t: Trait) => traitNames[t];
