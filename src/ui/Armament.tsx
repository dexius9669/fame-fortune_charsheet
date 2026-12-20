import { Fragment, useState } from "react";
import {
  weaponUse,
  setWeaponMode,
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
    // Сохранённая дистанция — предпочтение, а не свойство оружия: в ключ не входит.
    const key = JSON.stringify([
      properties,
      item.magic.enchanted && equipped,
      use.mode,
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

const rangeZones: { zone: RangeZone; label: string }[] = [
  { zone: "close", label: "Ближняя" },
  { zone: "medium", label: "Средняя" },
  { zone: "far", label: "Предельная" },
];
const attackKinds: { context: DefenseContext; title: string }[] = [
  { context: "heavy", title: "Против тяжёлого оружия" },
  { context: "ranged", title: "Против дальней атаки" },
  { context: "piercing-close", title: "Против бронебойного выстрела вблизи" },
];
/**
 * Показываем только исключения надетого комплекта: что перестаёт давать БЗ
 * против других видов входящей атаки. Расчёт полностью из движка защиты.
 */
function kitExceptions(c: ScreenProps["c"]) {
  const base = defense(c, "melee");
  const worn = base.components.filter((part) => part.id && part.modifier > 0);
  const rows: string[] = [];
  for (const { context, title } of attackKinds) {
    const other = defense(c, context);
    const lost = worn.filter(
      (part) =>
        !other.components.some(
          (item) => item.id === part.id && item.name === part.name,
        ),
    );
    if (lost.length)
      rows.push(
        `${title}: ${lost.map((part) => part.name).join(", ")} ${lost.length > 1 ? "не дают" : "не даёт"} БЗ.`,
      );
  }
  return rows;
}

export function Armament(props: ScreenProps) {
  const { c, change } = props;
  const [selected, setSelected] = useState("");
  const weapons = owned(c).filter(
    (x) => x.location === "self" && itemDefinition(x).category === "weapon",
  );
  const shields = owned(c).filter(
    (x) => x.location === "self" && itemDefinition(x).category === "shield",
  );
  const groups = groupedWeapons(c, weapons);
  const protection = defense(c, "melee");
  const exceptions = kitExceptions(c);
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
                const { profile } = weaponUse(c, item);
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
                          <WeaponActions {...props} item={item} held={held} />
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
        {exceptions.length > 0 && (
          <ul className="defense-sources defense-exceptions">
            {exceptions.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

/** Строка раскрытого оружия: подписи свойств, дистанции и быстрые действия. */
export function WeaponActions({
  c,
  change,
  notice,
  item,
  held,
}: ScreenProps & {
  item: Item;
  held: boolean;
}) {
  const [received, setReceived] = useState(false);
  const [spend, setSpend] = useState(false);
  const def = itemDefinition(item);
  const use = weaponUse(c, item);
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
      {use.ranged && (
        <p className="weapon-ranges">
          {use.rangeProfiles.map((profile, index) => (
            <Fragment key={profile.zone}>
              {index > 0 && " · "}
              <span className="no-wrap" data-zone={profile.zone}>
                {rangeZones.find((x) => x.zone === profile.zone)?.label}{" "}
                {profile.meters !== null && `${profile.meters} м `}
                <b>{plus(profile.modifier)}</b>
              </span>
            </Fragment>
          ))}
          {def.rate && <> · {def.rate}</>}
        </p>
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
