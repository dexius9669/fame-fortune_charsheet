import { Fragment, useState } from "react";
import {
  weaponUse,
  setWeaponMode,
  setWeaponRange,
  type AttackProfileOptions,
  type DedicationContext,
  type DefenseContext,
  type RangeZone,
} from "../engine/combat";
import { plus } from "../engine/core";
import { weaponDedicationSummary } from "../engine/magic";
import {
  ammunitionType,
  ammunitionVariants,
  activeItems,
  defense,
  editInventoryItem,
  equip,
  itemDefinition,
  owned,
  spendAmmunition,
  useWeapon,
} from "../engine/equipment";
import type { Item } from "../model/character";
import { AmmunitionChoice, AmmunitionReceipt } from "./StockControls";
import { Section, Select, type ScreenProps } from "./shared";
import { numberText } from "./text";

const ammunition = {
  arrows: { one: "стрела", label: "Стрелы" },
  bolts: { one: "болт", label: "Болты" },
  stones: { one: "камень", label: "Камни" },
};

function groupedWeapons(c: ScreenProps["c"], weapons: Item[]) {
  const groups = new Map<
    string,
    { item: Item; quantity: number; held: boolean }
  >();
  for (const item of weapons) {
    // Primary weapon and purchase history describe ownership, not the weapon's properties.
    const properties: Record<string, unknown> = { ...item };
    for (const key of [
      "id",
      "quantity",
      "primary",
      "equipped",
      "paidBronze",
      "purchasePacks",
      "purchaseId",
      "purchaseAltered",
    ])
      delete properties[key];
    const { id, quantity, primary, equipped } = item;
    const use = weaponUse(c, item);
    const key = JSON.stringify([
      properties,
      item.magic.enchanted && equipped,
      use.mode,
      use.ranged ? use.range : null,
    ]);
    const held =
      c.combat.activeWeaponId === undefined
        ? primary
        : c.combat.activeWeaponId === id;
    const existing = groups.get(key);
    groups.set(key, {
      item: held ? item : (existing?.item ?? item),
      quantity: (existing?.quantity ?? 0) + quantity,
      held: held || (existing?.held ?? false),
    });
  }
  return [...groups.values()];
}

const armorOptions = [
  { value: "", label: "Без особого доспеха" },
  { value: "light", label: "Лёгкий доспех" },
  { value: "medium", label: "Средний доспех" },
  { value: "heavy", label: "Тяжёлый доспех" },
  { value: "superheavy", label: "Сверхтяжёлый доспех" },
] as const;
const dedicationOptions = [
  { value: "base", label: "Обычная Б" },
  { value: "favored", label: "Против избранного противника" },
  { value: "other", label: "Против остальных" },
] as const;
const defenseOptions: { value: DefenseContext; label: string }[] = [
  { value: "melee", label: "Обычная ближняя атака" },
  { value: "heavy", label: "Тяжёлое оружие (−1)" },
  { value: "ranged", label: "Дальняя атака" },
  { value: "piercing-close", label: "Бронебойный выстрел вблизи" },
  { value: "special-piercing", label: "Особое пробитие (только М)" },
];
const defenseContextLabel = (context: DefenseContext) =>
  defenseOptions.find((x) => x.value === context)?.label ?? context;

export function Armament(props: ScreenProps) {
  const { c, change } = props;
  const [selected, setSelected] = useState("");
  const [attackContexts, setAttackContexts] = useState<
    Record<string, AttackProfileOptions>
  >({});
  const [defenseContext, setDefenseContext] = useState<DefenseContext>("melee");
  const contextFor = (id: string): AttackProfileOptions =>
    attackContexts[id] ?? {};
  const updateContext = (id: string, patch: AttackProfileOptions) =>
    setAttackContexts((current) => ({
      ...current,
      [id]: { ...(current[id] ?? {}), ...patch },
    }));
  const weapons = owned(c).filter(
    (x) => x.location === "self" && itemDefinition(x).category === "weapon",
  );
  const shields = owned(c).filter(
    (x) => x.location === "self" && itemDefinition(x).category === "shield",
  );
  const groups = groupedWeapons(c, weapons);
  const protection = defense(c, "melee");
  const situational = defense(c, defenseContext);
  const armor = activeItems(c).find(
    (x) => itemDefinition(x).category === "armor",
  );
  const hasHelmet = !!armor && (itemDefinition(armor).defense ?? 0) >= 3;

  return (
    <>
      <Section title="Вооружение">
        {groups.length > 0 ? (
          <table className="weapon-table" aria-label="Вооружение">
            <thead>
              <tr>
                <th scope="col">Оружие</th>
                <th scope="col">БА</th>
                <th scope="col">Ранения</th>
              </tr>
            </thead>
            <tbody>
              {groups.map(({ item, quantity, held }) => {
                const { profile } = weaponUse(c, item, contextFor(item.id));
                const def = itemDefinition(item);
                const open = selected === item.id;
                const grip =
                  def.twoHanded || item.hands === "two"
                    ? " · двуручный хват"
                    : def.heavyWhenTwoHands
                      ? " · одноручный хват"
                      : "";
                return (
                  <Fragment key={item.id}>
                    <tr
                      className="weapon-row"
                      data-weapon={item.id}
                      data-held={held || undefined}
                    >
                      <th scope="row" className="weapon-name">
                        <button
                          className="text-button weapon-choice"
                          aria-expanded={open}
                          aria-controls={open ? "selected-weapon" : undefined}
                          onClick={() => setSelected(open ? "" : item.id)}
                        >
                          <b>
                            {item.name}
                            {quantity > 1 && (
                              <span className="no-wrap">
                                {" "}
                                ×{numberText(quantity)}
                              </span>
                            )}
                          </b>
                          {held && (
                            <span className="weapon-held">В руке{grip}</span>
                          )}
                        </button>
                      </th>
                      <td className="weapon-ba">
                        {profile.canAttack ? plus(profile.modifier) : "—"}
                      </td>
                      <td className="weapon-wounds">
                        {numberText(profile.wounds)}
                      </td>
                    </tr>
                    {open && (
                      <tr className="weapon-detail-row">
                        <td colSpan={3}>
                          <WeaponActions
                            {...props}
                            item={item}
                            held={held}
                            context={contextFor(item.id)}
                            onContext={(patch) => updateContext(item.id, patch)}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="hint">Оружия при себе нет.</p>
        )}
      </Section>

      <Section title="Защита">
        <p className="defense-value">
          <strong>
            {protection.right
              ? `Базовый БЗ ${plus(protection.modifier)}`
              : "Нет применимого БЗ"}
          </strong>
          {protection.right && <span className="no-wrap"> · 2к6 на 9+</span>}
        </p>
        <ul className="defense-sources defense-sources-base">
          {protection.components
            .filter((part) => part.modifier !== 0)
            .map((part, index) => {
              const shield = shields.find((item) => item.id === part.id);
              const first =
                index ===
                protection.components.findIndex(
                  (component) => component.id === part.id,
                );
              return (
                <li key={part.name + index} data-shield={shield?.id}>
                  <span>
                    {part.name} <b className="no-wrap">{plus(part.modifier)}</b>
                  </span>
                  {shield && first && (
                    <button
                      className="text-button"
                      onClick={() => change((d) => equip(d, shield.id, false))}
                    >
                      Убрать щит
                    </button>
                  )}
                </li>
              );
            })}
          {shields
            .filter(
              (item) =>
                !(protection.shieldApplies && protection.shieldId === item.id),
            )
            .map((item) => (
              <li data-shield={item.id} key={item.id}>
                <span>
                  {item.name}
                  {item.equipped && (
                    <small className="hint">
                      {" "}
                      · {protection.shieldReason || "Используется другой щит"}
                    </small>
                  )}
                </span>
                <button
                  className="text-button"
                  onClick={() =>
                    change((d) => equip(d, item.id, !item.equipped))
                  }
                >
                  {item.equipped ? "Убрать щит" : "Подготовить щит"}
                </button>
              </li>
            ))}
        </ul>
        {hasHelmet && (
          <p className="helmet-control">
            Шлем: {c.combat.closedHelmet ? "закрыт" : "открыт"} ·{" "}
            <button
              className="text-button"
              aria-label={
                c.combat.closedHelmet ? "Открыть шлем" : "Закрыть шлем"
              }
              onClick={() =>
                change((d) => {
                  d.combat.closedHelmet = !d.combat.closedHelmet;
                })
              }
            >
              {c.combat.closedHelmet ? "Открыть" : "Закрыть"}
            </button>
          </p>
        )}
        <details>
          <summary>Ситуативные варианты защиты</summary>
          <Select
            label="Контекст защиты"
            value={defenseContext}
            options={defenseOptions}
            onChange={(v) => setDefenseContext(v as DefenseContext)}
          />
          <p role="status">
            {defenseContextLabel(defenseContext)}:{" "}
            {situational.right
              ? `БЗ ${plus(situational.modifier)} · 2к6 на 9+`
              : "нет применимого БЗ"}
            .
          </p>
          <ul className="defense-sources defense-sources-situational">
            {situational.components
              .filter((part) => part.modifier !== 0)
              .map((part, index) => (
                <li key={part.name + index}>
                  {part.name}{" "}
                  <b className="no-wrap">{plus(part.modifier)}</b>
                </li>
              ))}
          </ul>
        </details>
      </Section>
    </>
  );
}

function WeaponActions({
  c,
  change,
  notice,
  item,
  held,
  context,
  onContext,
}: ScreenProps & {
  item: Item;
  held: boolean;
  context: AttackProfileOptions;
  onContext: (patch: AttackProfileOptions) => void;
}) {
  const [received, setReceived] = useState(false);
  const [spend, setSpend] = useState(false);
  const def = itemDefinition(item);
  const use = weaponUse(c, item, context);
  const dedication = weaponDedicationSummary(item);
  const kind = !def.ranged
    ? null
    : def.training === "crossbow"
      ? "bolts"
      : def.training === "sling"
        ? "stones"
        : "arrows";
  const ammo = kind && ammunition[kind];
  const ammoCount = kind
    ? owned(c)
        .filter((x) => x.location === "self" && ammunitionType(x) === kind)
        .reduce((n, x) => n + x.quantity, 0)
    : 0;
  const limit = c.combat.blind
    ? "Полная Слепота: атака недоступна."
    : c.combat.paralyzed
      ? "Паралич: атака недоступна."
      : !use.profile.canAttack
        ? "Уточните профиль оружия."
        : def.body && !use.profile.advantages
          ? "Особые свойства требуют полной подготовки и подходящей Силы."
          : "";
  return (
    <div id="selected-weapon" className="weapon-details">
      {def.body && <p>{def.body}</p>}
      {dedication.baseB > 0 && (
        <p className="hint">
          Годовой учёт прибавки Б: {dedication.annualCost}
          {dedication.dedicated &&
            ` · посвящение против «${dedication.target}»: Б +${dedication.favored}; против остальных: Б +${dedication.other}`}
          .
        </p>
      )}
      {use.ranged && def.ranges && (
        <p>
          {def.ranges.join(" / ")} м{def.rate ? ` · ${def.rate}` : ""}
        </p>
      )}
      <p className="hint">
        Контекст атаки:{" "}
        {use.profile.heavy
          ? "оружие считается тяжёлым для пробития/тяжести."
          : "оружие не считается тяжёлым."}{" "}
        Защита цели: {defenseContextLabel(use.profile.defenseContext)}.
      </p>
      {use.profile.dedication.dedicated && (
        <Select
          label="Посвящение оружия для этой строки"
          ariaLabel={`Посвящение оружия: ${item.name}`}
          value={context.dedication ?? "base"}
          options={[...dedicationOptions]}
          onChange={(v) => onContext({ dedication: v as DedicationContext })}
        />
      )}
      {def.heavyVsArmor === "superheavy" && (
        <Select
          label="Доспех цели для условного тяжёлого пробития"
          ariaLabel={`Доспех цели: ${item.name}`}
          value={context.targetArmor ?? ""}
          options={[...armorOptions]}
          onChange={(v) =>
            onContext({
              targetArmor:
                (v as "" | "light" | "medium" | "heavy" | "superheavy") ||
                null,
            })
          }
        />
      )}
      {limit && <p className="hint">{limit}</p>}
      <div className="toolbar weapon-actions">
        <button
          onClick={() => change((d) => useWeapon(d, held ? "" : item.id))}
        >
          {held ? "Убрать оружие" : "Взять в руку"}
        </button>
        {def.heavyWhenTwoHands && !def.twoHanded && (
          <Select
            label="Хват оружия"
            value={item.hands}
            options={[
              { value: "one", label: "Одна рука" },
              { value: "two", label: "Две руки" },
            ]}
            onChange={(value) =>
              change((d) =>
                editInventoryItem(d, item.id, (x) => {
                  x.hands = value as Item["hands"];
                }),
              )
            }
          />
        )}
        {use.throwable && (
          <Select
            label="Способ применения"
            ariaLabel={`Способ применения: ${item.name}`}
            value={use.mode}
            options={[
              { value: "melee", label: "Ближний бой" },
              { value: "throw", label: "Метание" },
            ]}
            onChange={(value) =>
              change((d) =>
                setWeaponMode(d, item.id, value as "melee" | "throw"),
              )
            }
          />
        )}
        {use.ranged && (
          <Select
            label="Дистанция"
            ariaLabel={`Дистанция: ${item.name}`}
            value={use.range}
            options={[
              { value: "close", label: "Ближняя" },
              { value: "medium", label: "Средняя −1" },
              { value: "far", label: "Предельная −2" },
            ]}
            onChange={(value) =>
              change((d) => setWeaponRange(d, item.id, value as RangeZone))
            }
          />
        )}
        {kind && ammo && (
          <div className="ammo-chip">
            <span>
              {ammo.label} <b>{ammoCount}</b>
            </span>
            <button
              disabled={ammoCount <= 0}
              aria-label={`Израсходовать: ${ammo.one} для ${item.name}`}
              onClick={() => {
                if (ammunitionVariants(c, kind).length > 1) setSpend(true);
                else change((d) => spendAmmunition(d, kind));
              }}
            >
              −
            </button>
            <button
              aria-label={`Записать полученное: ${ammo.label.toLowerCase()} для ${item.name}`}
              onClick={() => setReceived(true)}
            >
              +
            </button>
          </div>
        )}
      </div>
      {spend && kind && (
        <AmmunitionChoice
          {...{ c, change, notice, kind }}
          close={() => setSpend(false)}
        />
      )}
      {received && kind && (
        <AmmunitionReceipt
          {...{ c, change, notice, kind }}
          close={() => setReceived(false)}
        />
      )}
    </div>
  );
}
