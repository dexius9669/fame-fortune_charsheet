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
  quality,
  rollOrigin,
  rollTraits,
  strengthCategory,
  strengthNames,
  sum,
  woundLimit,
} from "../engine/core";
import { scores } from "../engine/equipment";
import { inheritanceProbability } from "../engine/inheritance";
import { Identity, OriginScreen } from "./Identity";
import { Inheritance } from "./Inheritance";
import { Check, Field, Num, Section, type ScreenProps } from "./shared";
import { ageText } from "./text";

export function TraitStep(props: ScreenProps) {
  const { c, change } = props,
    current = scores(c);
  const rolled =
    Object.keys(c.generation.traitRolls).length === 7 || c.generation.manual;
  return (
    <>
      <Section title="С чего начинается искатель приключений">
        <p className="hint">
          Семь Черт определят физические возможности, обучение и выносливость.
          Имя и предысторию добавим в конце.
        </p>
        {!Object.keys(c.generation.traitRolls).length &&
          !c.generation.manual && (
            <button
              className="primary roll-traits"
              onClick={() => change((d) => rollTraits(d))}
            >
              Бросить Черты
            </button>
          )}
        {rolled && (
          <>
            <table className="traits-results">
              <thead>
                <tr>
                  <th>Черта</th>
                  <th>Значение</th>
                  <th>Описание</th>
                </tr>
              </thead>
              <tbody>
                {traits.map((t) => (
                  <tr key={t}>
                    <th scope="row">{traitNames[t]}</th>
                    <td className="numeric">
                      <b>{current[t]}</b>
                    </td>
                    <td>
                      {quality(current[t])
                        .replace(
                          /ое$/,
                          t === "mind" ? "ый" : t === "health" ? "ое" : "ая",
                        )
                        .replace(
                          "Выдающееся",
                          t === "mind"
                            ? "Выдающийся"
                            : t === "health"
                              ? "Выдающееся"
                              : "Выдающаяся",
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="practical-summary">
              {current.strength >= 10
                ? "Сила позволяет пользоваться тяжёлым оружием без штрафа за категорию и тяжёлыми доспехами без ограничения от Силы."
                : current.strength < 5
                  ? "Оружие выше лёгкой категории получает штраф за Силу; более тяжёлый доспех ограничивает скорость."
                  : "Средняя категория Силы: оружие тяжёлой категории получает штраф; тяжёлый доспех ограничивает скорость."}{" "}
              {current.mind >= 10
                ? "Ум позволяет начать сверхъестественное обучение при наличии наставника и необходимых условий."
                : `Для первого освоения сверхъестественного искусства нужен Ум 10; сейчас ${current.mind}.`}
            </p>
            <Preview c={c} />
          </>
        )}
      </Section>
      <details className="section details">
        <summary>Дополнительно: ручной ввод, броски и формулы</summary>
        <Check
          label="Ручной ввод по решению Рефери"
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
            <h3>Исходные значения Черт</h3>
            <div className="fields three">
              {traits.map((t) => (
                <Num
                  key={t}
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
              ))}
            </div>
          </>
        )}
        <TraitRollHistory c={c} />
        <p>
          Предел ранений: ⌈(6 × Сила + 4 × Здоровье + 3 × Ловкость) / 36⌉,
          минимум 2. Вместимость = Сила + 4.
        </p>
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
  const ready = !!c.generation.originRoll || c.generation.manual;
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
                    onClick={() =>
                      change((d) => {
                        doubleAge(d);
                        d.generation.ageChoiceMade = true;
                      })
                    }
                  >
                    Удвоить возраст
                  </button>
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

export function TraitRollHistory({ c }: { c: ScreenProps["c"] }) {
  return (
    <details className="trait-roll-history">
      <summary>Первоначальные броски</summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Черта</th>
              <th>Первоначальный бросок</th>
              <th>Принятое значение</th>
            </tr>
          </thead>
          <tbody>
            {traits.map((t) => (
              <tr key={t}>
                <th>{traitNames[t]}</th>
                <td>
                  {c.generation.traitRolls[t]
                    ? `${c.generation.traitRolls[t]!.join(" + ")} = ${sum(c.generation.traitRolls[t]!)}`
                    : "Бросок не выполнен"}
                </td>
                <td>{c.traits.base[t]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Принятое исходное значение не включает возрастные потери, постоянные и
        временные поправки.
      </p>
    </details>
  );
}
