import { hourText, numberText } from "./text";
import { useState } from "react";
import { newId, recordRuling, type Character } from "../model/character";
import {
  canRaiseWounds,
  fatigueState,
  healthModifier,
  modifiers,
  permanentScores,
  plus,
  raiseNaturalWounds,
  strengthCategory,
  strengthNames,
  weakened,
  woundLimit,
} from "../engine/core";
import {
  addWounds,
  defense,
  healWounds,
  healthStatus,
  itemDefinition,
  movement,
  owned,
  scores,
  type DefenseContext,
} from "../engine/equipment";
import {
  weaponUse,
  setWeaponMode,
  setWeaponRange,
  type RangeZone,
} from "../engine/combat";
import { educationResult } from "../engine/education";
import { weaponName } from "../presentation/education";
import {
  arts,
  exertion,
  advanceTime,
  rest,
  strainLimit,
  beginEncounter,
  endEncounter,
} from "../engine/magic";
import {
  Check,
  Help,
  Errors,
  Field,
  Num,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import { hexText, itemText, roundText, woundText } from "./text";
import { characterWarnings } from "../engine/character";
import { Checks } from "./Checks";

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
  const t = permanentScores(c),
    limit = woundLimit(c),
    current = scores(c);
  const [reason, setReason] = useState("");
  return (
    <>
      <Section title="Производные показатели">
        <div className="reference-grid">
          <div>
            <h3>Предел ранений · {limit}</h3>
            <p>
              (6 × {t.strength} + 4 × {t.health} + 3 × {t.dexterity}) / 36 ={" "}
              {(6 * t.strength + 4 * t.health + 3 * t.dexterity) / 36}.
              Округление вверх; минимум 2 при создании.
            </p>
            <p>
              Первоначальный:{" "}
              {c.vitals.initialWoundLimit ??
                "будет зафиксирован при завершении"}
              . Естественное повышение: {c.vitals.naturalRaised ? "+1" : "нет"}.
              Особые изменения: {plus(c.vitals.woundAdjustment)}.
            </p>
          </div>
          <div>
            <h3>
              Категория Силы ·{" "}
              {strengthNames[strengthCategory(current.strength)]}
            </h3>
            <p>
              Слабый: Сила 2–4; средний: 5–9; сильный: 10+. Вместимость = Сила +
              4 = {itemText(current.strength + 4)}.
            </p>
          </div>
          <div>
            <h3>Предел Напряжения · {strainLimit(c)}</h3>
            <p>
              Ум 10 / 11 / 12+ даёт 3 / 4 / 5 при первом освоении искусства.
              Используется наибольшая первоначальная составляющая освоенных
              искусств плюс приобретённые повышения.
            </p>
            {arts(c).map((x) => (
              <p key={x.id}>
                {x.id === "sorcery" ? "Колдовство" : "Искусство фэйри"}:
                первоначальный {x.initialLimit}, Ум при освоении{" "}
                {x.acquiredMind}.
              </p>
            ))}
          </div>
          <div>
            <h3>Ослабление</h3>
            <p>
              Ранения &gt; 0 и до текущего предела остаётся не более ⌈{limit}/3⌉
              = {Math.ceil(limit / 3)}. −2 к применимым действиям, движение не
              быстрее половины, после неослабленных в своей фазе.
            </p>
          </div>
        </div>
        <p className="hint">
          В кампании первоначальные пределы сохраняются при изменении Черт.
          Однократное естественное повышение предела 2 → 3 доступно по
          отдельному условию.
        </p>
        {c.mode === "campaign" && (
          <>
            <button
              disabled={!canRaiseWounds(c)}
              onClick={() => change((d) => raiseNaturalWounds(d))}
            >
              Естественное повышение 2 → 3
            </button>
            <details>
              <summary>Изменения пределов по решению Рефери</summary>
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
                      recordRuling(
                        d,
                        "Особое изменение предела ранений",
                        reason,
                      );
                      d.vitals.woundAdjustment = n;
                    })
                  }
                />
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
              </div>
            </details>
          </>
        )}
      </Section>
    </>
  );
}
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
  view = "all",
}: ScreenProps & { view?: "all" | "rest" | "conditions" }) {
  const [hours, setHours] = useState(8),
    [safe, setSafe] = useState(false),
    [healer, setHealer] = useState(false),
    [condition, setCondition] = useState("injury"),
    [effort, setEffort] = useState(1),
    [kind, setKind] = useState<"heavy" | "combat">("heavy");
  const [amount, setAmount] = useState(1),
    state = modifiers(c);
  const [vitalReason, setVitalReason] = useState("");
  return (
    <>
      {view !== "conditions" && (
        <>
          <Section title={view === "rest" ? "Усталость" : "Жизнь и состояние"}>
            {view === "all" && (
              <>
                <div className="health-toolbar">
                  <div className="large-value">
                    {numberText(c.vitals.wounds)}
                    <span> / {woundText(woundLimit(c))}</span>
                  </div>
                  <div className="toolbar">
                    <button
                      className="danger-button"
                      onClick={() => change((d) => addWounds(d, 1))}
                    >
                      Ранение +1
                    </button>
                    <button onClick={() => change((d) => addWounds(d, 0.5))}>
                      +0,5
                    </button>
                    <button onClick={() => change((d) => healWounds(d, 1))}>
                      Лечение −1
                    </button>
                  </div>
                </div>
                <p className={weakened(c) ? "warning" : "hint"}>
                  {healthStatus(c)}
                  {weakened(c)
                    ? " · Ослабление: −2 к применимым действиям; скорость не выше половины."
                    : ""}
                </p>
                <div className="fields three">
                  <Num
                    label="Размер повреждения или лечения"
                    value={amount}
                    min={0}
                    step="any"
                    onChange={setAmount}
                  />
                  <button onClick={() => change((d) => addWounds(d, amount))}>
                    Добавить указанные ранения
                  </button>
                  <button onClick={() => change((d) => healWounds(d, amount))}>
                    Снять указанные ранения
                  </button>
                </div>
              </>
            )}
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
          {view === "all" && (
            <details className="section">
              <summary>
                Перенос или исправление состояния по решению Рефери
              </summary>
              <Field
                label="Основание исправления состояния"
                value={vitalReason}
                onChange={setVitalReason}
              />
              <Num
                label="Текущее число ранений вручную"
                value={c.vitals.wounds}
                min={0}
                step="any"
                disabled={!vitalReason.trim()}
                onChange={(n) =>
                  change((d) => {
                    recordRuling(d, "Число ранений", vitalReason);
                    d.vitals.wounds = n;
                  })
                }
              />
              <Check
                label="Зафиксирована гибель персонажа"
                value={c.vitals.dead}
                disabled={!vitalReason.trim()}
                onChange={(v) =>
                  change((d) => {
                    recordRuling(
                      d,
                      "Гибель или особое возвращение к жизни",
                      vitalReason,
                    );
                    d.vitals.dead = v;
                  })
                }
              />
              <p className="hint">
                Обычное лечение погибшего не воскрешает. Для исправления
                ошибочного ввода сначала восстановите допустимое число ранений,
                затем снимите отметку гибели.
              </p>
            </details>
          )}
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
          <div className="fields two">
            <Select
              label="Добавляемое состояние"
              value={condition}
              onChange={setCondition}
              options={Object.entries(conditionTemplates).map(([value, x]) => ({
                value,
                label: x.name,
              }))}
            />
            <button
              onClick={() =>
                change((d) => {
                  const template = conditionTemplates[condition];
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
          {c.vitals.conditions.map((x) => (
            <details key={x.id} className="condition">
              <summary>
                {x.name}
                {x.active ? " · действует" : " · завершено"}
              </summary>
              <div className="fields two">
                <Field
                  label="Название состояния"
                  value={x.name}
                  onChange={(s) =>
                    change((d) => {
                      d.vitals.conditions.find((v) => v.id === x.id)!.name = s;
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
                          d.vitals.conditions.find((v) => v.id === x.id)![key] =
                            n;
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
            </details>
          ))}
        </Section>
      )}
    </>
  );
}
export function Combat({ c, change }: ScreenProps) {
  const [context, setContext] = useState<DefenseContext>("melee");
  const protection = defense(c, context),
    pace = movement(c),
    weapons = owned(c).filter(
      (x) => itemDefinition(x).category === "weapon" && x.location === "self",
    ),
    education = educationResult(c);
  return (
    <>
      <Section title="Контекст схватки">
        <div
          className="encounter-context"
          data-encounter={
            c.combat.inEncounter === true
              ? "active"
              : c.combat.inEncounter === false
                ? "ended"
                : "unmarked"
          }
        >
          <p>
            Схватка:{" "}
            <b>
              {c.combat.inEncounter === true
                ? "идёт"
                : c.combat.inEncounter === false
                  ? "не идёт"
                  : "не отмечена"}
            </b>
            . Воздействия «до конца схватки» завершаются только явной отметкой
            конца.
          </p>
          <div className="toolbar">
            <button
              disabled={c.combat.inEncounter === true}
              onClick={() => change((d) => beginEncounter(d))}
            >
              Начать схватку
            </button>
            <button
              disabled={c.combat.inEncounter === false}
              onClick={() => change((d) => endEncounter(d))}
            >
              Завершить схватку
            </button>
          </div>
          <p className="hint">
            Раунды подготовки магии отмечаются отдельно и не продвигают время
            действующих воздействий.
          </p>
        </div>
      </Section>
      <Section title="Оружие и боевые показатели">
        <p className="hint">
          БА: 2к6 + поправки на 8+. БЗ: 2к6 + применимая защита на 9+.
          Натуральные 6+6 — критическое попадание без БЗ. Две натуральные
          единицы — критический промах; осложнение определяет Рефери. Б
          увеличивает ранения, М защищает от Чар.
        </p>
        {weapons.map((x) => {
          const d = itemDefinition(x),
            use = weaponUse(c, x),
            range = use.range,
            p = use.profile;
          return (
            <article className="weapon-line" key={x.id}>
              <div className="course-title">
                <h3>
                  {x.name}
                  {x.primary ? " · основное" : ""}
                </h3>
                <b>
                  {p.canAttack
                    ? `БА ${plus(p.modifier)}`
                    : "Атаковать невозможно"}
                </b>
              </div>
              <p>{p.detail}</p>
              {use.throwable && (
                <select
                  className="range-select"
                  aria-label={`Способ применения: ${x.name}`}
                  value={use.mode}
                  onChange={(event) =>
                    change((d) =>
                      setWeaponMode(
                        d,
                        x.id,
                        event.target.value as "melee" | "throw",
                      ),
                    )
                  }
                >
                  <option value="melee">Ближний бой</option>
                  <option value="throw">Метание</option>
                </select>
              )}
              {use.ranged && (
                <select
                  className="range-select"
                  aria-label={`Дистанция: ${x.name}`}
                  value={range}
                  onChange={(e) =>
                    change((d) =>
                      setWeaponRange(d, x.id, e.target.value as RangeZone),
                    )
                  }
                >
                  <option value="close">Ближняя</option>
                  <option value="medium">Средняя −1</option>
                  <option value="far">Предельная −2</option>
                </select>
              )}
              <p>
                {p.wounds === 0
                  ? "Приём без ранений"
                  : `Обычное попадание: ${woundText(p.wounds)}.`}{" "}
                {d.body}
              </p>
              <small>
                {d.twoHanded ? "Две руки. " : ""}
                {d.ranges ? "Дальности " + d.ranges.join(" / ") + " м. " : ""}
                {d.rate}{" "}
                {p.advantages
                  ? "Особые преимущества доступны."
                  : "Без полной подготовки или при избыточной категории особые преимущества могут быть недоступны."}
              </small>
            </article>
          );
        })}
        {!weapons.length && (
          <p className="empty">
            Переносимое оружие появится здесь после добавления в имущество.
          </p>
        )}
        <details>
          <summary>Все оружейные подготовки</summary>
          <div className="language-tags">
            {Object.entries(education.weaponModifiers).map(([key, v]) => (
              <span key={key}>
                {weaponName(key)} <b>{plus(v)}</b>
              </span>
            ))}
          </div>
          <p className="hint">
            Без подготовки −1; на половине назначенного курса 0; после полного
            курса +1.
          </p>
        </details>
      </Section>
      <Section title="Защита">
        {c.items.some(
          (x) =>
            x.magic.effectId === "Колокольчики" &&
            x.equipped &&
            x.location === "self" &&
            x.status === "owned",
        ) && (
          <Check
            label="Атакующее существо владеет магией"
            value={!!c.combat.attackerHasMagic}
            onChange={(v) =>
              change((d) => {
                d.combat.attackerHasMagic = v;
              })
            }
          />
        )}
        <div className="fields two">
          <Select
            label="Контекст входящей атаки"
            value={context}
            onChange={(s) => setContext(s as DefenseContext)}
            options={[
              { value: "melee", label: "Обычное ближнее оружие" },
              { value: "heavy", label: "Тяжёлое ближнее оружие" },
              { value: "ranged", label: "Стрелковое / метательное" },
              {
                value: "piercing-close",
                label: "Бронебойное стрелковое вблизи",
              },
              {
                value: "special-piercing",
                label: "Магическое особое пробитие",
              },
            ]}
          />
          <div className="large-value">
            {protection.right
              ? `БЗ ${plus(protection.modifier)}`
              : "Нет применимого БЗ"}
          </div>
        </div>
        <p>{protection.detail}</p>
        <p>
          Прибавка к спасброскам против Чар: {plus(protection.magicSave)}.
          Поправка Здоровья против обычных ядов и болезней:{" "}
          {healthModifier(scores(c).health) === null
            ? "определяет Рефери"
            : plus(healthModifier(scores(c).health)!)}
          .
        </p>
        <div className="toolbar">
          <Check
            label="Закрытый шлем надет"
            value={c.combat.closedHelmet}
            onChange={(v) =>
              change((d) => {
                d.combat.closedHelmet = v;
              })
            }
          />
          <Check
            label="Сбит с ног"
            value={c.combat.knockedDown}
            onChange={(v) =>
              change((d) => {
                d.combat.knockedDown = v;
              })
            }
          />
          <Check
            label="Полная Слепота"
            value={c.combat.blind}
            onChange={(v) =>
              change((d) => {
                d.combat.blind = v;
              })
            }
          />
          <Check
            label="Паралич"
            value={c.combat.paralyzed}
            onChange={(v) =>
              change((d) => {
                d.combat.paralyzed = v;
              })
            }
          />
        </div>
      </Section>
      <Checks c={c} />
      <Section title="Передвижение">
        <div className="ledger">
          <span>
            Нагрузка{" "}
            <b>
              {pace.load} / {pace.capacity}
            </b>
          </span>
          <span>
            За раунд <b>{pace.round} м</b>
          </span>
          <span>
            Бег <b>{pace.run ?? "невозможен"}</b>
          </span>
          <span>
            По открытой местности <b>{hexText(pace.day)} в день</b>
          </span>
        </div>
        <p className="hint">
          Применяется самое строгое ограничение скорости от Нагрузки, Усталости,
          Ослабления и увечий. Местность учитывают отдельно.
        </p>
        <Errors
          errors={characterWarnings(c)}
          title="Условия использования снаряжения"
        />
      </Section>
    </>
  );
}
