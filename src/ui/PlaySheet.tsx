import { MagicItems } from "./MagicItems";
import { ActiveEffects } from "./MagicEffects";
import { formulaText, numberText } from "./text";
import { useState } from "react";
import { traits, traitNames } from "../model/character";
import { fatigueState, modifiers, plus, weakened } from "../engine/core";
import {
  attackProfile,
  weaponUse,
  setWeaponMode,
  setWeaponRange,
  type RangeZone,
} from "../engine/combat";
import {
  addWounds,
  ammunitionType,
  ammunitionVariants,
  containerCapacity,
  containerCount,
  containerType,
  consumeSupply,
  defense,
  equip,
  fillContainer,
  healWounds,
  healthStatus,
  inventoryName,
  itemDefinition,
  owned,
  scores,
  setWater,
  spendAmmunition,
  useWeapon,
  type DefenseContext,
} from "../engine/equipment";
import { arts, knownSpells } from "../engine/magic";
import { Identity } from "./Identity";
import { Checks } from "./Checks";
import { Combat, Derived, Health } from "./Sheet";
import { Check, Errors, Modal, Section, type ScreenProps } from "./shared";
import { LogisticsSummary } from "./Inventory";
import { characterWarnings } from "../engine/character";
import {
  AmmunitionReceipt,
  AmmunitionChoice,
  ReceiveStockButton,
} from "./StockControls";
import { LearnedEducation } from "./EducationDetails";
import { supplyText } from "./text";

const supplies = new Set([
  "torches",
  "oil",
  "ration",
  "ration-tinned",
  "waterskin",
  "arrows",
  "bolts",
  "stones",
  "javelins",
]);

const defenseContexts: { id: DefenseContext; label: string }[] = [
  { id: "melee", label: "Ближняя атака" },
  { id: "heavy", label: "Тяжёлое оружие" },
  { id: "ranged", label: "Стрельба и метание" },
  { id: "piercing-close", label: "Бронебойное вблизи" },
  { id: "special-piercing", label: "Особое пробитие" },
];

const ammoLabels: Record<string, { one: string; many: string; label: string }> =
  {
    arrows: { one: "стрела", many: "стрелы", label: "Стрелы" },
    bolts: { one: "болт", many: "болты", label: "Болты" },
    stones: { one: "камень", many: "камни", label: "Камни" },
  };

function ammoKindFor(training?: string) {
  return training === "crossbow"
    ? "bolts"
    : training === "sling"
      ? "stones"
      : "arrows";
}

function weaponLimitation(
  c: ScreenProps["c"],
  p: ReturnType<typeof attackProfile>,
) {
  if (c.combat.blind) return "Атака недоступна: Полная Слепота.";
  if (c.combat.paralyzed) return "Атака недоступна: Паралич.";
  if (!p.canAttack) return "Атака недоступна: уточните профиль оружия.";
  if (p.training < 1)
    return "Нет полной оружейной подготовки: особые свойства ограничены.";
  if (p.strengthPenalty < 0)
    return `Сила ниже категории оружия: ${p.strengthPenalty} к БА.`;
  return "";
}

export function Overview(
  props: ScreenProps & { openMagic: () => void; openInventory: () => void },
) {
  const { c, change, openMagic, openInventory } = props;
  const [editor, setEditor] = useState(""),
    [expandedWeapon, setExpandedWeapon] = useState(""),
    [receivedAmmo, setReceivedAmmo] = useState(""),
    [spentAmmo, setSpentAmmo] = useState("");
  const values = scores(c);
  const weapons = owned(c).filter(
    (x) => itemDefinition(x).category === "weapon" && x.location === "self",
  );
  const shields = owned(c).filter(
    (x) => x.location === "self" && itemDefinition(x).category === "shield",
  );
  const stock = c.items.filter(
    (x) =>
      x.location === "self" &&
      ["owned", "used"].includes(x.status) &&
      (supplies.has(itemDefinition(x).id) || !!ammunitionType(x)),
  );
  const containers = owned(c).filter(
    (x) => x.location === "self" && containerType(x),
  );
  const activeConditions = c.vitals.conditions.filter((x) => x.active),
    state = modifiers(c);
  const protections = defenseContexts.map((context) => ({
    ...context,
    ...defense(c, context.id),
  }));
  const mainProtection = protections[0];
  const fatigue = ["Отдохнувший", "Утомлённый", "Изнурённый"][fatigueState(c)];

  return (
    <>
      <section className="trait-section" aria-labelledby="traits-heading">
        <div className="section-heading">
          <h2 id="traits-heading">Черты</h2>
          <button
            className="text-button"
            aria-label="Изменить Черты и общие сведения"
            onClick={() => setEditor("identity")}
          >
            Изменить
          </button>
        </div>
        <dl className="trait-table">
          {traits.map((t) => (
            <div className="trait-cell" key={t}>
              <dt className="trait-name">{traitNames[t]}</dt>
              <dd className="trait-value">{values[t]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Section
        title="Состояние"
        aside={
          <button
            className="text-button"
            onClick={() => setEditor("conditions")}
          >
            Добавить состояние
          </button>
        }
      >
        <div className="state-row">
          <p className="state-line">
            <strong>{healthStatus(c)}</strong>
            <span>· {fatigue}</span>
            {weakened(c) && (
              <span>
                · Ослаблен: −2 к применимым действиям, скорость не быстрее
                половины
              </span>
            )}
          </p>
          <div className="context-actions" aria-label="Действия состояния">
            <button
              className="danger-button"
              onClick={() => change((d) => addWounds(d, 1))}
            >
              Ранение +1
            </button>
            <button
              disabled={c.vitals.wounds === 0 || healthStatus(c) === "Погиб"}
              onClick={() => change((d) => healWounds(d, 1))}
            >
              Лечение −1
            </button>
            <button onClick={() => setEditor("rest")}>Отдых и усталость</button>
          </div>
        </div>
        {activeConditions.length > 0 && (
          <ul className="active-conditions">
            {activeConditions.map((x) => (
              <li key={x.id}>
                <b>{x.name}</b>
                {x.notes ? `: ${x.notes}` : ""}
                {x.action ? ` · действия ${plus(x.action)}` : ""}
                {x.physical ? ` · физические ${plus(x.physical)}` : ""}
                {x.defense ? ` · защита ${plus(x.defense)}` : ""}
                {x.speed < 1 ? ` · скорость ×${x.speed}` : ""}
                {x.blocksMagic ? " · подготовка магии недоступна" : ""}
                <button
                  className="text-button"
                  aria-label={`Завершить состояние: ${x.name}`}
                  onClick={() =>
                    change((d) => {
                      d.vitals.conditions.find((v) => v.id === x.id)!.active =
                        false;
                    })
                  }
                >
                  Завершить
                </button>
              </li>
            ))}
          </ul>
        )}
        {state.physical !== 0 && (
          <p className="warning">
            Текущая поправка к физическим действиям: {plus(state.physical)}. Уже
            учтена в Броске Атаки.
          </p>
        )}
      </Section>

      <Section
        title="Вооружение"
        aside={
          <button className="text-button" onClick={() => setEditor("combat")}>
            Подробнее о бое
          </button>
        }
      >
        <p className="hint">
          БА: 2к6 + поправка, успех на 8+. Свойства учитывают подготовку и Силу.
        </p>
        {weapons.length > 0 || shields.length > 0 ? (
          <div className="weapon-table" role="table" aria-label="Вооружение">
            <div className="weapon-head" role="row">
              <span role="columnheader">Оружие</span>
              <span role="columnheader">БА</span>
              <span role="columnheader">Ранения</span>
              <span role="columnheader">Свойства</span>
              <span role="columnheader" aria-label="Действия" />
            </div>
            {weapons.map((x) => {
              const def = itemDefinition(x),
                use = weaponUse(c, x),
                range = use.range,
                p = use.profile,
                active =
                  c.combat.activeWeaponId === undefined
                    ? x.primary
                    : c.combat.activeWeaponId === x.id,
                ammoKind = def.ranged ? ammoKindFor(def.training) : "",
                ammoQuantity = ammoKind
                  ? owned(c)
                      .filter(
                        (v) =>
                          v.location === "self" &&
                          ammunitionType(v) === ammoKind,
                      )
                      .reduce((n, v) => n + v.quantity, 0)
                  : 0,
                limitation = weaponLimitation(c, p),
                detailsOpen = expandedWeapon === x.id;
              return (
                <div className="weapon-row" role="row" key={x.id}>
                  <div className="weapon-name" role="cell">
                    <b>{x.name}</b>
                    <span className="badges">
                      {x.primary && (
                        <span className="badge accent">основное</span>
                      )}
                      {active && <span className="badge">в руке</span>}
                    </span>
                    <small>
                      {def.twoHanded || x.hands === "two"
                        ? "Двуручный хват"
                        : def.id === "bastard"
                          ? "Одна или две руки"
                          : "Одноручный хват"}
                    </small>
                  </div>
                  <div
                    className="weapon-ba"
                    role="cell"
                    data-wounds={numberText(p.wounds)}
                    aria-label={`БА ${p.canAttack ? plus(p.modifier) : "недоступен"}, ранения ${numberText(p.wounds)}`}
                  >
                    {p.canAttack ? plus(p.modifier) : "—"}
                  </div>
                  <div className="weapon-wounds" role="cell">
                    {numberText(p.wounds)}
                  </div>
                  <div className="weapon-props" role="cell">
                    {def.body || "Без особых свойств."}
                    {limitation && (
                      <span className="limitation">{limitation}</span>
                    )}
                  </div>
                  <div className="weapon-actions" role="cell">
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
                            setWeaponRange(
                              d,
                              x.id,
                              e.target.value as RangeZone,
                            ),
                          )
                        }
                      >
                        <option value="close">Ближняя</option>
                        <option value="medium">Средняя −1</option>
                        <option value="far">Предельная −2</option>
                      </select>
                    )}
                    {!active && (
                      <button
                        aria-label={`Взять в руку: ${x.name}`}
                        onClick={() => change((d) => useWeapon(d, x.id))}
                      >
                        Взять в руку
                      </button>
                    )}
                    {ammoKind && (
                      <span
                        className="ammo-chip"
                        aria-label={`${ammoLabels[ammoKind].label}: ${ammoQuantity}`}
                      >
                        <span>{ammoLabels[ammoKind].label}</span>
                        <button
                          className="qty-button"
                          aria-label={`Израсходовать: ${ammoLabels[ammoKind].one} для ${x.name}`}
                          disabled={ammoQuantity <= 0}
                          onClick={() => {
                            if (ammunitionVariants(c, ammoKind).length > 1)
                              setSpentAmmo(ammoKind);
                            else change((d) => spendAmmunition(d, ammoKind));
                          }}
                        >
                          −
                        </button>
                        <b>{ammoQuantity}</b>
                        <button
                          className="qty-button"
                          aria-label={`Записать полученное: ${ammoLabels[ammoKind].many} для ${x.name}`}
                          onClick={() => setReceivedAmmo(ammoKind)}
                        >
                          +
                        </button>
                      </span>
                    )}
                    <button
                      aria-expanded={detailsOpen}
                      aria-controls={`weapon-detail-${x.id}`}
                      onClick={() => setExpandedWeapon(detailsOpen ? "" : x.id)}
                    >
                      Расчёт
                    </button>
                  </div>
                  {detailsOpen && (
                    <div
                      className="weapon-details"
                      id={`weapon-detail-${x.id}`}
                      role="cell"
                    >
                      <p>{p.detail}</p>
                      <p>
                        Хват:{" "}
                        {def.twoHanded || x.hands === "two"
                          ? "две руки"
                          : "одна рука"}
                        . Темп: {def.rate || "по обстоятельствам"}.
                        {def.ranges
                          ? ` Дальность: ${def.ranges.join(" / ")} м.`
                          : ""}
                      </p>
                      <p>
                        {def.body || "Особые свойства в каталоге не указаны."}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
            {shields.map((item) => {
              const inUse =
                mainProtection.shieldId === item.id &&
                mainProtection.shieldApplies;
              return (
                <div
                  className="weapon-row shield-row"
                  role="row"
                  data-shield={item.id}
                  key={item.id}
                >
                  <div className="weapon-name" role="cell">
                    <b>{item.name}</b>
                    <small>
                      {inUse
                        ? "В руке"
                        : item.equipped
                          ? "Подготовлен"
                          : "При себе"}
                    </small>
                  </div>
                  <div
                    className="weapon-ba"
                    role="cell"
                    aria-label="Щит: не является атакой"
                  >
                    —
                  </div>
                  <div className="weapon-wounds" role="cell">
                    —
                  </div>
                  <div className="weapon-props" role="cell">
                    Щит · {plus(itemDefinition(item).defense ?? 0)} к БЗ.
                    {item.equipped && !inUse && (
                      <span className="limitation">
                        Сейчас не применяется:{" "}
                        {mainProtection.shieldReason ||
                          "используется другой щит"}
                        .
                      </span>
                    )}
                  </div>
                  <div className="weapon-actions" role="cell">
                    <button
                      onClick={() =>
                        change((d) => equip(d, item.id, !item.equipped))
                      }
                    >
                      {item.equipped ? "Убрать щит" : "Подготовить щит"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="empty">
            Оружия при себе пока нет. Добавьте или экипируйте его в имуществе.
          </p>
        )}
        <p className="micro">
          0 ранений — приём без ранений. Боеприпасы расходуются из запаса.
        </p>
      </Section>

      <Section title="Защита">
        <p className="defense-sources">
          {mainProtection.components.length
            ? mainProtection.components
                .map((x) => `${x.name} ${plus(x.modifier)}`)
                .join(" · ")
            : "Нет применимых прибавок к защите"}
          {mainProtection.right
            ? ` · Итого БЗ ${plus(mainProtection.modifier)}`
            : " · Нет права на БЗ"}
          .
        </p>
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
        <div className="defense-main">
          <div
            className={`defense-value ${mainProtection.right ? "" : "no-right"}`}
          >
            <span className="stat-label">Бросок Защиты</span>
            <strong>
              {mainProtection.right
                ? `БЗ ${plus(mainProtection.modifier)}`
                : "Нет БЗ"}
            </strong>
            <span className="defense-caption">
              {mainProtection.right
                ? "Ближняя атака · 2к6, успех на 9+"
                : "Нет применимого БЗ для ближней атаки"}
            </span>
          </div>
          <table className="defense-table">
            <thead>
              <tr>
                <th scope="col">Вид входящей атаки</th>
                <th scope="col">БЗ</th>
              </tr>
            </thead>
            <tbody>
              {protections.map((x) => (
                <tr key={x.id}>
                  <td>{x.label}</td>
                  <td>{x.right ? plus(x.modifier) : "Нет БЗ"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details>
          <summary>Условия и расчёт защиты</summary>
          <p>{mainProtection.detail}</p>
          {mainProtection.magicSave > 0 && (
            <p>
              Прибавка к спасброскам против Чар:{" "}
              {plus(mainProtection.magicSave)}.
            </p>
          )}
          <p className="micro">
            БЗ не является постоянным Классом Брони: он зависит от оружия в
            руке, щита, доспеха, хвата и обстоятельств. Итоговое право на защиту
            определяет Рефери.
          </p>
        </details>
      </Section>

      <Checks c={c} />

      <Section
        title="Припасы"
        aside={
          <button className="text-button" onClick={openInventory}>
            Всё имущество
          </button>
        }
      >
        {containers.length > 0 && (
          <div className="supplies-list">
            {containers.map((x) => (
              <div className="supply-row" key={x.id}>
                <span className="supply-name">
                  <b>{x.name}</b>
                  <small>
                    {containerCount(c, x.id)}/{containerCapacity(x)} ·{" "}
                    {containerType(x) === "arrows" ? "стрелы" : "болты"}
                  </small>
                </span>
                <span className="supply-controls">
                  <b className="item-qty">
                    {containerCount(c, x.id)}/{containerCapacity(x)}
                  </b>
                  <button
                    disabled={
                      containerCount(c, x.id) >= containerCapacity(x) ||
                      !owned(c).some(
                        (v) =>
                          v.location === "self" &&
                          !v.containerId &&
                          ammunitionType(v) === containerType(x),
                      )
                    }
                    onClick={() => change((d) => fillContainer(d, x.id))}
                  >
                    Наполнить
                  </button>
                </span>
                <button className="text-button" onClick={openInventory}>
                  Переложить
                </button>
              </div>
            ))}
          </div>
        )}
        {stock.length > 0 ? (
          <div className="supplies-list">
            {stock.map((x) => {
              const water = itemDefinition(x).id === "waterskin",
                available =
                  x.quantity > 0 && x.status === "owned" && (!water || x.full),
                kind =
                  ammunitionType(x) === "bolts"
                    ? "болт"
                    : ammunitionType(x) === "arrows"
                      ? "стрела"
                      : inventoryName(x);
              return (
                <div className="supply-row" key={x.id}>
                  <span className="supply-name">
                    <b>{x.name}</b>
                    <small>
                      {water
                        ? x.full
                          ? `Полных бурдюков: ${x.quantity}`
                          : `Пустых бурдюков: ${x.quantity}`
                        : `${supplyText(x.quantity, ammunitionType(x) || itemDefinition(x).id)} · ${x.containerId ? "в ёмкости" : "при себе"}`}
                    </small>
                  </span>
                  <span className="supply-controls">
                    <button
                      aria-label={
                        water
                          ? "Выпить воду из бурдюка"
                          : `Израсходовать: ${kind}`
                      }
                      disabled={!available}
                      onClick={() => change((d) => consumeSupply(d, x.id))}
                    >
                      −
                    </button>
                    <b className="item-qty">{x.quantity}</b>
                    {water ? (
                      <button
                        aria-label="Наполнить бурдюк"
                        onClick={() => change((d) => setWater(d, x.id, 1))}
                      >
                        +
                      </button>
                    ) : (
                      <ReceiveStockButton c={c} change={change} id={x.id} />
                    )}
                  </span>
                  <button className="text-button" onClick={openInventory}>
                    Переложить
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          !containers.length && (
            <p className="empty">
              Припасов при себе нет. Запас воды, пищи и боеприпасов ведётся в
              имуществе.
            </p>
          )
        )}
        <p className="micro">
          «+» фиксирует фактически полученный предмет, а не покупку. Стоимость
          покупок учитывается в имуществе.
        </p>
      </Section>

      {spentAmmo && (
        <AmmunitionChoice
          {...props}
          kind={spentAmmo}
          close={() => setSpentAmmo("")}
        />
      )}
      {receivedAmmo && (
        <AmmunitionReceipt
          {...props}
          kind={receivedAmmo}
          close={() => setReceivedAmmo("")}
        />
      )}
      <LogisticsSummary c={c} />
      <Errors errors={characterWarnings(c)} title="Условия снаряжения" />

      <MagicItems {...props} />
      <ActiveEffects {...props} />
      <details className="section details">
        <summary>Знания, биография и заметки</summary>
        <p>{c.identity.background || "Предыстория пока не записана."}</p>
        <LearnedEducation {...props} />
        <p>{c.identity.notes}</p>
        <div className="toolbar">
          <button onClick={() => setEditor("identity")}>
            Изменить Черты и биографию
          </button>
          <button onClick={() => setEditor("derived")}>
            Расчёты и особые изменения пределов
          </button>
          {arts(c).length > 0 && (
            <button onClick={openMagic}>
              Магия · {formulaText(knownSpells(c).length)}
            </button>
          )}
        </div>
      </details>

      {editor && (
        <Modal
          title={
            {
              health: "Состояние, ранения и отдых",
              rest: "Отдых и усталость",
              conditions: "Добавить состояние",
              combat: "Боевые показатели и условия",
              identity: "Черты и общие сведения",
              derived: "Расчёты и решения Рефери",
            }[editor] ?? editor
          }
          close={() => setEditor("")}
        >
          {editor === "health" && <Health {...props} />}
          {editor === "rest" && <Health {...props} view="rest" />}
          {editor === "conditions" && <Health {...props} view="conditions" />}
          {editor === "combat" && <Combat {...props} />}
          {editor === "identity" && <Identity {...props} />}
          {editor === "derived" && <Derived {...props} />}
        </Modal>
      )}
    </>
  );
}
