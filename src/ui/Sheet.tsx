import { numberText } from "./text";
import { useEffect, useRef, useState } from "react";
import { newId, recordRuling, type Character } from "../model/character";
import {
  canRaiseWounds,
  raiseNaturalWounds,
  weakenedActive,
  woundLimit,
} from "../engine/core";
import { healthStatus, movement } from "../engine/equipment";
import { arts, strainLimit } from "../engine/magic";
import {
  Check,
  Help,
  Field,
  Num,
  Section,
  Select,
  type ScreenProps,
} from "./shared";

function StrainInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) {
  const [raw, setRaw] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setRaw(String(value));
  }, [value]);
  return (
    <input
      className="summary-strain-input"
      type="number"
      inputMode="numeric"
      min={0}
      step={1}
      aria-label="Текущее Напряжение"
      value={raw}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        setRaw(e.target.value);
        if (
          e.target.value !== "" &&
          e.currentTarget.checkValidity() &&
          Number.isFinite(Number(e.target.value))
        )
          onChange(Number(e.target.value));
      }}
      onBlur={(e) => {
        focused.current = false;
        if (
          raw !== "" &&
          e.currentTarget.checkValidity() &&
          Number.isFinite(Number(raw))
        )
          onChange(Number(raw));
        else {
          setRaw(String(value));
          e.currentTarget.reportValidity();
        }
      }}
    />
  );
}
export function Summary({
  c,
  change,
}: {
  c: Character;
  change: (fn: (draft: Character) => void) => void;
  notice?: (text: string) => void;
}) {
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
          {weakenedActive(c) && state !== "Погиб" ? " · Ослаблен" : ""}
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
            <StrainInput
              value={c.magic.strain}
              onChange={(n) =>
                change((d) => {
                  d.magic.strain = n;
                })
              }
            />{" "}
            <i>/ {strainLimit(c)}</i>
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
  const hasStrainLimit = arts(c).length > 0;
  return (
    <Section
      title={
        hasStrainLimit
          ? "Особые изменения пределов"
          : "Особое изменение предела ранений"
      }
    >
      {canRaiseWounds(c) && (
        <button onClick={() => change((d) => raiseNaturalWounds(d))}>
          Естественное повышение 2 → 3
        </button>
      )}
      <Field
        label="Причина изменения"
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
        {hasStrainLimit && (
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
  view = "rest",
  conditionId,
  onEditingDone,
}: ScreenProps & {
  view?: "rest" | "conditions";
  conditionId?: string;
  /** Завершение инлайн-правки выбранного состояния: лист остаётся без модалов. */
  onEditingDone?: () => void;
}) {
  const [condition, setCondition] = useState("injury");
  const conditionsRef = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  const editing = Boolean(
    conditionId && c.vitals.conditions.some((x) => x.id === conditionId),
  );
  // Инлайн-правка без модала: при открытии ведём фокус к полям редактора,
  // а после «Готово»/удаления возвращаем его к выбору нового состояния.
  useEffect(() => {
    const box = conditionsRef.current;
    if (!box || view === "rest") return;
    if (editing) {
      box.querySelector<HTMLElement>("input, select, textarea")?.focus();
    } else if (wasEditing.current) {
      box.querySelector<HTMLElement>("select")?.focus();
    }
    wasEditing.current = editing;
  }, [conditionId, editing, view]);
  const selectedCondition = combatConditions.some(
    (x) => x.key === condition && c.combat[x.key],
  )
    ? "injury"
    : condition;
  const [restOpen, setRestOpen] = useState(false);
  const [conditionsOpen, setConditionsOpen] = useState(false);
  const fatigueLabel = {
    rested: "Отдохнувший",
    tired: "Утомлённый",
    exhausted: "Изнурённый",
  }[c.vitals.fatigue];
  const specialConditions =
    c.vitals.conditions.filter((x) => x.active).length +
    combatConditions.filter((x) => c.combat[x.key]).length;
  // «Изменить» у активного состояния раскрывает секцию даже после «Готово».
  useEffect(() => {
    if (view !== "rest" && editing) setConditionsOpen(true);
  }, [editing, view]);
  return (
    <>
      {view !== "conditions" && (
        <>
          <details
            className="section details"
            open={restOpen}
            onToggle={(e) => setRestOpen(e.currentTarget.open)}
          >
            <summary>
              <h2>Усталость · {fatigueLabel}</h2>
            </summary>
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
          </details>
        </>
      )}
      {view !== "rest" && (
        <>
          <details
            id="special-conditions"
            className="section details"
            open={conditionsOpen || editing}
            onToggle={(e) => {
              if (editing && !e.currentTarget.open) {
                e.currentTarget.open = true;
                setConditionsOpen(true);
                return;
              }
              setConditionsOpen(e.currentTarget.open);
            }}
          >
            <summary>
              <h2>
                Особые состояния ·{" "}
                {specialConditions > 0 ? specialConditions : "нет"}
              </h2>
            </summary>
            <div ref={conditionsRef}>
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
                <h3>Изменение состояния: {x.name}</h3>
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
                    label="Магия недоступна по состоянию"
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
                  onClick={() => {
                    change((d) => {
                      d.vitals.conditions = d.vitals.conditions.filter(
                        (v) => v.id !== x.id,
                      );
                    });
                    onEditingDone?.();
                  }}
                >
                  Удалить запись о состоянии
                </button>
              </div>
            ))}
          {conditionId && onEditingDone && (
            <div className="toolbar">
              <button onClick={onEditingDone}>Готово</button>
            </div>
          )}
          </div>
          </details>
        </>
      )}
    </>
  );
}
