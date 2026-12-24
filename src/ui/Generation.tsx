import { TraitRollHistory } from "./TraitRollHistory";
export { TraitRollHistory } from "./TraitRollHistory";
import { useState } from "react";
import {
  origins,
  physicalTraits,
  traits,
  traitNames,
  type Origin,
  type Trait,
} from "../model/character";
import {
  ageDetermined,
  ageLockedHint,
  ageLossAllocationValid,
  ageLossRequired,
  creationAgeLocked,
  doubleAge,
  educationTerm,
  initialStrainLimit,
  inheritanceAgeMismatch,
  inheritanceAgeMismatchMessage,
  missingTraits,
  originDetermined,
  quality,
  restoreInheritanceAge,
  rollAge,
  rollOrigin,
  rollTraits,
  rolledTraits,
  setCreationAge,
  strengthCategory,
  strengthNames,
  sum,
  woundLimit,
} from "../engine/core";
import { scores } from "../engine/equipment";
import { Identity } from "./Identity";
import { Inheritance } from "./Inheritance";
import { Check, Field, Num, Section, Select, type ScreenProps } from "./shared";
import {
  ageText,
  dayText,
  monthText,
  numberText,
  plural,
} from "./text";

/** Склонение «потеря N пункта/пунктов» на шаге «Происхождение». */
export function lossPlural(n: number) {
  return plural(n, "пункта", "пункта", "пунктов", "пункта");
}

export function TraitStep(props: ScreenProps) {
  const { c, change } = props,
    current = scores(c);
  const rolled = rolledTraits(c),
    missing = missingTraits(c),
    manual = c.generation.manual,
    // C01: an incomplete set keeps the manual adjudication path visible.
    openManual = rolled.length > 0 && missing.length > 0 && !manual;
  const describe = (t: Trait, value: number) => {
    const base = quality(value);
    if (base === "Выдающееся")
      return t === "mind"
        ? "Выдающийся"
        : t === "health"
          ? "Выдающееся"
          : "Выдающаяся";
    if (t === "health") return base;
    if (t === "mind")
      return base.endsWith("кое")
        ? `${base.slice(0, -3)}кий`
        : `${base.slice(0, -2)}ый`;
    return base.replace(/ое$/, "ая");
  };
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
                              <span className="trait-roll">
                                {`${roll.join(" + ")} = `}
                              </span>
                              <b className="trait-total">{sum(roll)}</b>
                              {c.traits.base[t] !== current[t] ? (
                                <small>
                                  Принято {c.traits.base[t]} → {current[t]}
                                </small>
                              ) : c.traits.base[t] !== sum(roll) ? (
                                <small>Принято {c.traits.base[t]}</small>
                              ) : null}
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
    <div
      className="preview-stats"
      role="group"
      aria-label="Предварительные показатели"
    >
      <span>
        <span className="preview-stat-label">Предел ранений</span>
        <b>{woundLimit(c)}</b>
      </span>
      <span>
        <span className="preview-stat-label">Вместимость</span>
        <b>{current.strength + 4}</b>
      </span>
      <span>
        <span className="preview-stat-label">Категория Силы</span>
        <b>{strengthNames[strengthCategory(current.strength)]}</b>
      </span>
      <span>
        <span className="preview-stat-label">
          Сверхъестественное обучение
        </span>
        <b>
          {current.mind >= 10
            ? `Доступно: Предел ${initialStrainLimit(current.mind)}`
            : "Недоступно: Ум ниже 10"}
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
  const ready = ageDetermined(c) && originDetermined(c);
  const required = ageLossRequired(c),
    allocated = sum(physicalTraits.map((t) => c.traits.ageLoss[t]));
  const validLosses = ageLossAllocationValid(c),
    ageLocked = creationAgeLocked(c),
    ageMismatch = inheritanceAgeMismatch(c);
  const term = educationTerm(c);
  const formatTerm = (x: { months: number; restDays: number }) =>
    monthText(x.months) + (x.restDays ? " " + dayText(x.restDays) : "");
  const termText = formatTerm(term);
  const originValue = originDetermined(c) ? c.generation.origin : "";
  const originOptions = [
    ...(!c.generation.manual &&
    !c.generation.originRoll &&
    !c.generation.ageRoll
      ? [{ value: "", label: "Бросить 2к6" }]
      : []),
    ...Object.entries(origins).map(([value, x]) => ({
      value,
      label: `${x.name} · ${monthText(x.months)}`,
    })),
  ];
  const doubled = { ...c, age: c.generation.baseAge * 2 };
  const doubledLoss = ageLossRequired(doubled);
  const training = (c.generation.strengthTraining?.levels ?? 0) > 0;
  const courseChosen = c.education.length > 0;
  const canDouble = c.mode === "creation" && !training && !courseChosen;
  const doubleBlocked = training
    ? "Сначала отмените повышение Силы за счёт начального образования."
    : courseChosen
      ? "Удвоение возраста недоступно после выбора обучения."
      : undefined;
  return (
    <>
      <Section title="Происхождение и прожитые годы">
        <Select
          label="Происхождение"
          value={originValue}
          options={originOptions}
          onChange={(v) =>
            change((d) => {
              if (v) {
                d.generation.origin = v as Origin;
                d.generation.originChosen = true;
              } else {
                d.generation.originChosen = false;
              }
            })
          }
          disabled={c.generation.originRoll !== null && !c.generation.manual}
        />
        {!c.generation.manual && !ageDetermined(c) && !c.generation.doubled && (
          <button
            className="primary"
            onClick={() =>
              change((d) => {
                if (originValue) {
                  d.generation.origin = originValue as Origin;
                  d.generation.originChosen = true;
                  rollAge(d);
                } else rollOrigin(d);
              })
            }
          >
            Бросить 2к6
          </button>
        )}
        {c.generation.doubled && !ageDetermined(c) && !c.generation.manual && (
          <p className="hint">
            Возраст удвоен без броска. Включите ручной режим на шаге 1, чтобы
            задать возраст, или начните лист заново.
          </p>
        )}
        {ready && (
          <p className="origin-result">
            <b>{origins[c.generation.origin].name}</b>
            {" · "}
            {ageText(c.age)}
            {" · "}
            {termText}
          </p>
        )}
        {ready && term.deduction > 0 && (
          <p className="hint">
            Вычет за недоступное для обучения время: {dayText(term.deduction)}
          </p>
        )}
        {ready && !c.generation.doubled && (
          <>
            <button
              disabled={!canDouble}
              title={canDouble ? undefined : doubleBlocked}
              onClick={() => change((d) => doubleAge(d))}
            >
              Удвоить возраст
            </button>
            {canDouble ? (
              <p className="hint">
                {`${ageText(c.generation.baseAge * 2)} · ${formatTerm(
                  educationTerm(doubled),
                )} · потеря ${numberText(doubledLoss)} ${lossPlural(
                  doubledLoss,
                )} · проверка наследства`}
              </p>
            ) : (
              doubleBlocked && <p className="hint">{doubleBlocked}</p>
            )}
          </>
        )}
        {c.generation.manual && (
          <Num
            label={
              c.generation.doubled
                ? "Возраст до удвоения, лет"
                : "Возраст, лет"
            }
            value={c.generation.baseAge}
            min={0}
            step="any"
            disabled={ageLocked}
            onChange={(n) =>
              change((d) => {
                setCreationAge(d, n);
              })
            }
          />
        )}
        {ageLocked && <p className="hint">{ageLockedHint}</p>}
        {ageMismatch && (
          <div className="warning">
            <p>{inheritanceAgeMismatchMessage(c)}</p>
            <button
              onClick={() =>
                change((d) => {
                  restoreInheritanceAge(d);
                })
              }
            >
              Вернуть возраст проверки
            </button>
          </div>
        )}
        {ageDetermined(c) && (required > 0 || allocated > 0) && (
          <div className="age-loss">
            <h3>Распределите возрастные потери</h3>
            {required - allocated > 0 ? (
              <p role="status">
                Осталось распределить: <b>{required - allocated}</b>
              </p>
            ) : allocated > required ? (
              <p role="status">
                Лишние пункты: <b>{allocated - required}</b>
              </p>
            ) : (
              <p role="status">
                Осталось распределить: <b>0</b>
              </p>
            )}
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
        {c.generation.doubled && ageDetermined(c) && !validLosses && (
          <p className="warning">
            Наследство проверяется после распределения потерь.
          </p>
        )}
      </Section>
      {c.generation.doubled &&
        ageDetermined(c) &&
        validLosses && <Inheritance {...props} />}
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
