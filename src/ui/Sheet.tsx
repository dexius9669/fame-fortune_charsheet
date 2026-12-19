import { hourText, numberText } from "./text";
import { useState } from "react";
import { newId, recordRuling, type Character } from "../model/character";
import {
  canRaiseWounds,
  fatigueState,
  modifiers,
  plus,
  raiseNaturalWounds,
  weakened,
  woundLimit,
} from "../engine/core";
import { healthStatus, movement } from "../engine/equipment";
import {
  arts,
  exertion,
  advanceTime,
  rest,
  strainLimit,
} from "../engine/magic";
import {
  Check,
  Help,
  Field,
  Num,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import { roundText } from "./text";

export function Summary({ c }: { c: Character }) {
  const pace = movement(c),
    state = healthStatus(c),
    limit = woundLimit(c),
    hasMagic = arts(c).length > 0;
  return (
    <div className="summary-strip" aria-label="Основные показатели">
      <div className={state === "Погиб" ? "danger" : ""}>
        <Help term="Ранения">
          При достижении предела персонаж погибает, если нет особого исключения.
        </Help>
        <strong>
          {numberText(c.vitals.wounds)} <i>/ {limit}</i>
        </strong>
        <small>
          {state}
          {weakened(c) && state !== "Погиб" ? " · Ослаблен" : ""}
        </small>
      </div>
      <div>
        <Help term="Нагрузка">
          Переносимое снаряжение в условных предметах. Вместимость = Сила + 4;
          выше неё движение ограничивается.
        </Help>
        <strong>
          {pace.load} <i>/ {pace.capacity}</i>
        </strong>
        <small>{pace.name}</small>
      </div>
      <div>
        <span className="stat-label">Движение</span>
        <strong>
          {pace.round} <i>м/раунд</i>
        </strong>
        <small>
          {pace.run === null ? "Бег невозможен" : `Бег ${pace.run} м`}
        </small>
      </div>
      {hasMagic && (
        <div>
          <Help term="Напряжение">
            Накопленное усилие при использовании магии. Предел общий для
            освоенных искусств.
          </Help>
          <strong>
            {c.magic.strain} <i>/ {strainLimit(c)}</i>
          </strong>
          <small>
            {c.magic.strain >= strainLimit(c)
              ? "Истощение"
              : "Общее для всех искусств"}
          </small>
        </div>
      )}
    </div>
  );
}
export function Derived({ c, change }: ScreenProps) {
  const [reason, setReason] = useState("");
  return (
    <Section title="Особые изменения пределов">
      {canRaiseWounds(c) && (
        <button onClick={() => change((d) => raiseNaturalWounds(d))}>
          Естественное повышение 2 → 3
        </button>
      )}
      <Field
        label="Причина изменения пределов"
        value={reason}
        onChange={setReason}
      />
      <div className="fields three">
        <Num
          label="Первоначальный естественный предел ранений"
          value={c.vitals.initialWoundLimit ?? 2}
          min={0}
          disabled={!reason.trim()}
          onChange={(n) =>
            change((d) => {
              recordRuling(d, "Первоначальный предел ранений", reason);
              d.vitals.initialWoundLimit = n;
            })
          }
        />
        <Num
          label="Особое изменение предела ранений"
          value={c.vitals.woundAdjustment}
          step="any"
          disabled={!reason.trim()}
          onChange={(n) =>
            change((d) => {
              recordRuling(d, "Особое изменение предела ранений", reason);
              d.vitals.woundAdjustment = n;
            })
          }
        />
        {arts(c).length > 0 && (
          <Num
            label="Особое изменение Предела Напряжения"
            value={c.magic.adjustment}
            disabled={!reason.trim()}
            onChange={(n) =>
              change((d) => {
                recordRuling(d, "Предел Напряжения", reason);
                d.magic.adjustment = n;
              })
            }
          />
        )}
      </div>
    </Section>
  );
}
export const combatConditions = [
  { key: "knockedDown", name: "Сбит с ног" },
  { key: "blind", name: "Полная Слепота" },
  { key: "paralyzed", name: "Паралич" },
] as const;

const conditionTemplates: Record<
  string,
  { name: string; kind: string; blocksMagic: boolean }
> = {
  poison: { name: "Отравление", kind: "poison", blocksMagic: false },
  disease: { name: "Болезнь", kind: "disease", blocksMagic: false },
  injury: { name: "Увечье", kind: "injury", blocksMagic: false },
  shock: { name: "Нервное потрясение", kind: "shock", blocksMagic: false },
  fear: { name: "Страх или оцепенение", kind: "fear", blocksMagic: true },
  berserk: { name: "Ярость берсерка", kind: "berserk", blocksMagic: true },
  flight: { name: "Паника: бегство", kind: "flight", blocksMagic: false },
  sanity: { name: "Нарушение Рассудка", kind: "sanity", blocksMagic: false },
};
export function Health({
  c,
  change,
  notice,
  view = "rest",
  conditionId,
}: ScreenProps & {
  view?: "rest" | "conditions";
  conditionId?: string;
}) {
  const [hours, setHours] = useState(8),
    [safe, setSafe] = useState(false),
    [healer, setHealer] = useState(false),
    [condition, setCondition] = useState("injury"),
    [effort, setEffort] = useState(1),
    [kind, setKind] = useState<"heavy" | "combat">("heavy");
  const state = modifiers(c);
  const selectedCondition = combatConditions.some(
    (x) => x.key === condition && c.combat[x.key],
  )
    ? "injury"
    : condition;
  return (
    <>
      {view !== "conditions" && (
        <>
          <Section title="Усталость">
            <div className="fields two">
              <Select
                label="Обычная физическая усталость"
                value={c.vitals.fatigue}
                options={[
                  { value: "rested", label: "Отдохнувший" },
                  { value: "tired", label: "Утомлённый" },
                  { value: "exhausted", label: "Изнурённый" },
                ]}
                onChange={(s) =>
                  change((d) => {
                    d.vitals.fatigue = s as typeof d.vitals.fatigue;
                  })
                }
              />
              <Field
                label="Причина усталости"
                value={c.vitals.fatigueReason}
                onChange={(s) =>
                  change((d) => {
                    d.vitals.fatigueReason = s;
                  })
                }
              />
            </div>
            <p>
              Итоговая Усталость:{" "}
              {["отдохнувший", "утомлённый", "изнурённый"][fatigueState(c)]}.
              Поправка к физическим действиям с Ослаблением:{" "}
              {plus(state.physical)}. БЗ от Усталости и Ослабления не
              уменьшается.
            </p>
            <details>
              <summary>Непрерывное физическое усилие</summary>
              <div className="fields two">
                <Select
                  label="Вид усилия"
                  value={kind}
                  onChange={(s) => setKind(s as typeof kind)}
                  options={[
                    {
                      value: "heavy",
                      label: "Тяжёлая работа, плавание, карабканье (часы)",
                    },
                    {
                      value: "combat",
                      label: "Бой, бег, предельное усилие (раунды)",
                    },
                  ]}
                />
                <Num
                  label="Продолжительность усилия"
                  value={effort}
                  min={0}
                  step="any"
                  onChange={setEffort}
                />
              </div>
              <p className="micro">
                Уже учтено:{" "}
                {c.vitals.effortKind === "heavy"
                  ? hourText(c.vitals.effortElapsed)
                  : roundText(c.vitals.effortElapsed)}
                . При переноске Нагрузки выше Вместимости интервалы усталости
                сокращаются вдвое.
              </p>
              <button onClick={() => change((d) => exertion(d, kind, effort))}>
                Учесть продолжение усилия
              </button>
            </details>
          </Section>
          <Section title="Отдых и припасы">
            <div className="fields two">
              <Num
                label="Длительность отдыха, часов"
                value={hours}
                min={0}
                step="any"
                onChange={setHours}
              />
              <div>
                <Check
                  label="Безопасность, кров и необходимые условия отдыха"
                  value={safe}
                  onChange={setSafe}
                />
                <Check
                  label="Уход лекаря"
                  value={healer}
                  onChange={setHealer}
                />
                <p className="hint">
                  Уход лекаря и свойство меча «Спаситель жизни» дают
                  одинаковое заживление ×2 за сутки и не сочетаются друг с
                  другом.
                </p>
              </div>
            </div>
            <div className="toolbar">
              <button
                className="primary"
                onClick={() => {
                  let full = false;
                  change((d) => {
                    full = rest(d, hours, safe, healer);
                  });
                  notice(
                    full
                      ? "Полноценный отдых: Напряжение снято; запас предметов восстановлен."
                      : "Время отдыха учтено. Для снятия Напряжения нужны 8 часов в безопасности и 24 часа с предыдущего снятия.",
                  );
                }}
              >
                Учесть отдых
              </button>
              <button onClick={() => change((d) => advanceTime(d, hours))}>
                Пропустить столько часов без отдыха
              </button>
            </div>
            <p className="micro">
              Личное время: {hourText(c.magic.timeHours)}. Последнее снятие
              Напряжения:{" "}
              {c.magic.lastRestHour === null
                ? "ещё не отмечено"
                : hourText(c.magic.lastRestHour)}
              . Суточный вред учитывается перед естественным заживлением.
            </p>
            <div className="fields two">
              <Select
                label="Получаемая суточная норма пищи"
                value={c.vitals.foodRate}
                onChange={(s) =>
                  change((d) => {
                    d.vitals.foodRate = s as typeof d.vitals.foodRate;
                    if (s !== "full")
                      d.vitals.foodFactor = s === "half" ? 2 : 1;
                  })
                }
                options={[
                  { value: "full", label: "Полная" },
                  { value: "half", label: "Не менее половины" },
                  { value: "none", label: "Меньше половины / нет" },
                ]}
              />
              <Select
                label="Получаемая суточная норма воды"
                value={c.vitals.waterRate}
                onChange={(s) =>
                  change((d) => {
                    d.vitals.waterRate = s as typeof d.vitals.waterRate;
                    if (s !== "full")
                      d.vitals.waterFactor = s === "half" ? 2 : 1;
                  })
                }
                options={[
                  { value: "full", label: "Полная" },
                  { value: "half", label: "Не менее половины" },
                  { value: "none", label: "Меньше половины / нет" },
                ]}
              />
              <Num
                label="Часов с полной нормы пищи"
                value={c.vitals.foodLackHours}
                min={0}
                step="any"
                onChange={(n) =>
                  change((d) => {
                    d.vitals.foodLackHours = n;
                  })
                }
              />
              <Num
                label="Часов с полной нормы воды"
                value={c.vitals.waterLackHours}
                min={0}
                step="any"
                onChange={(n) =>
                  change((d) => {
                    d.vitals.waterLackHours = n;
                  })
                }
              />
            </div>
            <p className="hint">
              Человеку нужны 1 рацион и 1 бурдюк в день; в жару вода
              удваивается. Расход переносимых запасов отмечают в имуществе.
              Неполная норма не обнуляет срок лишения.
            </p>
          </Section>
        </>
      )}
      {view !== "rest" && (
        <Section title="Особые состояния">
          {!conditionId && (
            <div className="fields two">
              <Select
                label="Добавляемое состояние"
                value={selectedCondition}
                onChange={setCondition}
                options={[
                  ...combatConditions
                    .filter((x) => !c.combat[x.key])
                    .map((x) => ({ value: x.key, label: x.name })),
                  ...Object.entries(conditionTemplates).map(([value, x]) => ({
                    value,
                    label: x.name,
                  })),
                ]}
              />
              <button
                onClick={() =>
                  change((d) => {
                    const fixed = combatConditions.find(
                      (x) => x.key === selectedCondition,
                    );
                    if (fixed) {
                      d.combat[fixed.key] = true;
                      return;
                    }
                    const template = conditionTemplates[selectedCondition];
                    d.vitals.conditions.push({
                      id: newId(),
                      ...template,
                      notes: "",
                      action: 0,
                      physical: 0,
                      ranged: 0,
                      defense: 0,
                      speed: 1,
                      active: true,
                    });
                  })
                }
              >
                Добавить состояние
              </button>
            </div>
          )}
          {c.vitals.conditions
            .filter((x) => x.id === conditionId)
            .map((x) => (
              <div key={x.id} className="condition">
                <div className="fields two">
                  <Field
                    label="Название состояния"
                    value={x.name}
                    onChange={(s) =>
                      change((d) => {
                        d.vitals.conditions.find((v) => v.id === x.id)!.name =
                          s;
                      })
                    }
                  />
                  <Check
                    label="Состояние действует"
                    value={x.active}
                    onChange={(v) =>
                      change((d) => {
                        d.vitals.conditions.find((e) => e.id === x.id)!.active =
                          v;
                      })
                    }
                  />
                  {(["action", "physical", "ranged", "defense"] as const).map(
                    (key) => (
                      <Num
                        key={key}
                        label={
                          {
                            action: "Поправка к применимым действиям",
                            physical: "Поправка к физическим действиям",
                            ranged: "Поправка к дальним атакам",
                            defense: "Особая поправка к БЗ",
                          }[key]
                        }
                        value={x[key]}
                        onChange={(n) =>
                          change((d) => {
                            d.vitals.conditions.find((v) => v.id === x.id)![
                              key
                            ] = n;
                          })
                        }
                      />
                    ),
                  )}
                  <Select
                    label="Ограничение скорости состоянием"
                    value={String(x.speed)}
                    onChange={(s) =>
                      change((d) => {
                        d.vitals.conditions.find((v) => v.id === x.id)!.speed =
                          Number(s);
                      })
                    }
                    options={[
                      { value: "1", label: "Нет" },
                      { value: "0.5", label: "Не выше половины" },
                      { value: "0.25", label: "Не выше четверти" },
                      { value: "0", label: "Передвижение невозможно" },
                    ]}
                  />
                  <Check
                    label="Не может готовить магию"
                    value={x.blocksMagic}
                    onChange={(v) =>
                      change((d) => {
                        d.vitals.conditions.find(
                          (e) => e.id === x.id,
                        )!.blocksMagic = v;
                      })
                    }
                  />
                </div>
                <Field
                  label="Последствия, источник и срок восстановления"
                  value={x.notes}
                  multiline
                  onChange={(s) =>
                    change((d) => {
                      d.vitals.conditions.find((v) => v.id === x.id)!.notes = s;
                    })
                  }
                />
                <button
                  onClick={() =>
                    change((d) => {
                      d.vitals.conditions = d.vitals.conditions.filter(
                        (v) => v.id !== x.id,
                      );
                    })
                  }
                >
                  Удалить запись о состоянии
                </button>
              </div>
            ))}
        </Section>
      )}
    </>
  );
}
