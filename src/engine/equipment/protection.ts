import { type Character, type Item } from "../../model/character";
import type { Gear } from "../../data";
import {
  weaponDefenseContext,
  weaponHoldsTwoHands,
  type DefenseContext,
  type RangeZone,
} from "../combat";
import { activeItems, itemDefinition, owned } from "./items";
import { strengthCategory, scores, modifiers, plus, sum } from "../core";
import { savingBonus } from "../magic-items";
import { movement } from "./load";
import { carrierLoads, personCarrier } from "../logistics";

export type { DefenseContext };
/** Base defense never inherits opponent facts from a saved character. Contextual bonuses require explicit arguments. */
export function defense(
  c: Character,
  context: DefenseContext = "melee",
  weaponId = c.combat.activeWeaponId,
  attackerHasMagic = false,
) {
  const active = activeItems(c),
    str = strengthCategory(scores(c).strength);
  const armor = active.find((x) => itemDefinition(x).category === "armor");
  const shield = active.find((x) => itemDefinition(x).category === "shield");
  const main = owned(c).find(
    (x) =>
      x.location === "self" &&
      (weaponId === undefined ? x.primary : x.id === weaponId),
  );
  const mainDef = main ? itemDefinition(main) : null;
  const twoHands = main && (main.hands === "two" || mainDef?.twoHanded);
  const armorDef = armor ? (itemDefinition(armor).defense ?? 0) : 0;
  const armorApplies =
    !!armor &&
    !c.combat.blind &&
    !c.combat.paralyzed &&
    !(armorDef === 1 && context !== "melee" && context !== "melee-penalty") &&
    !(armorDef === 2 && context === "piercing-close");
  const shieldApplies =
    !!shield &&
    !twoHands &&
    !c.combat.paralyzed &&
    (itemDefinition(shield).grade ?? 0) <= str &&
    !(
      shield.catalogId === "buckler" &&
      ["ranged", "piercing-close"].includes(context)
    );
  const shieldReason = !shield
    ? "Щит не подготовлен"
    : twoHands
      ? "Выбранное оружие требует двух рук"
      : c.combat.paralyzed
        ? "Паралич не позволяет использовать щит"
        : (itemDefinition(shield).grade ?? 0) > str
          ? "Недостаточная Сила для этого щита"
          : !shieldApplies
            ? "Щит не защищает от этого вида атаки"
            : "";
  const equipmentState = {
    armorId: armor?.id,
    shieldId: shield?.id,
    shieldApplies,
    shieldReason,
  };
  const physicalActive = active.filter(
    (x) =>
      (x !== shield || shieldApplies) &&
      (itemDefinition(x).category !== "weapon" || x === main),
  );
  const magicDefenseOf = (x: Item) =>
    x.magic.enchanted
      ? Math.max(
          x.magic.defense,
          attackerHasMagic && x.magic.effectId === "Колокольчики" ? 2 : 0,
        )
      : 0;
  const magicDefense = Math.max(0, ...physicalActive.map(magicDefenseOf));
  const magicalRight = physicalActive.some(
    (x) => x.magic.enchanted && x.magic.grantsDefense,
  );
  const magicSave = savingBonus(c, "magic").bonus;
  if (context === "special-piercing") {
    const magicalArmor = [armor, shieldApplies ? shield : undefined].filter(
      (x): x is Item => !!x && x.magic.enchanted,
    );
    return {
      ...equipmentState,
      components:
        magicDefense > 0
          ? magicalArmor
              .filter(
                (x) =>
                  x.magic.M ===
                  Math.max(0, ...magicalArmor.map((x) => x.magic.M)),
              )
              .map((x) => ({
                name: x.name + " (М)",
                modifier: x.magic.M,
                id: x.id,
              }))
          : [],
      right: magicalArmor.length > 0,
      modifier: Math.max(0, ...magicalArmor.map((x) => x.magic.M)),
      magicSave,
      detail:
        "Особое пробитие: только наибольшая М зачарованного доспеха/щита, включая М 0.",
    };
  }
  const helmet = armorDef >= 3 && !c.combat.closedHelmet ? -1 : 0;
  const right = armorApplies || shieldApplies || magicalRight;
  const penalty =
    right && ["heavy", "piercing-close", "melee-penalty"].includes(context)
      ? -1
      : 0;
  const axe = main?.catalogId === "greataxe" ? -1 : 0;
  const armorBonus = armorApplies ? armorDef + helmet : 0;
  const shieldBonus = shieldApplies
    ? (itemDefinition(shield!).defense ?? 0)
    : 0;
  const components: { name: string; modifier: number; id?: string }[] = [];
  if (armorApplies && armor)
    components.push({ name: armor.name, modifier: armorDef, id: armor.id });
  if (armorApplies && helmet)
    components.push({ name: "Без закрытого шлема", modifier: helmet });
  if (shieldBonus && shield)
    components.push({
      name: shield.name,
      modifier: shieldBonus,
      id: shield.id,
    });
  if (magicDefense) {
    const source = physicalActive.find(
      (x) => magicDefenseOf(x) === magicDefense,
    );
    components.push({
      name: source?.name ?? "Магическая защита",
      modifier: magicDefense,
      id: source?.id,
    });
  }
  if (penalty)
    components.push({
      name:
        context === "heavy"
          ? "Тяжёлое оружие противника"
          : context === "piercing-close"
            ? "Бронебойный выстрел вблизи"
            : "Свойство оружия противника",
      modifier: penalty,
    });
  if (axe) components.push({ name: "Двуручный топор в руках", modifier: axe });
  if (modifiers(c).defense)
    components.push({
      name: "Состояние персонажа",
      modifier: modifiers(c).defense,
    });
  return {
    ...equipmentState,
    components,
    right,
    modifier:
      armorBonus +
      shieldBonus +
      magicDefense +
      penalty +
      axe +
      modifiers(c).defense,
    magicSave,
    detail:
      (components.length
        ? components.map((x) => `${x.name}: ${plus(x.modifier)}`).join("; ") +
          "."
        : "Нет применимых прибавок к защите.") +
      " Ослабление и Усталость не уменьшают БЗ.",
  };
}
export interface DefenseAgainstOptions {
  throwing?: boolean;
  range?: RangeZone;
  attackerHasMagic?: boolean;
  weaponId?: string;
}
/** Resolve the defender's БЗ context from the attacker's actual weapon properties. */
export function defenseAgainst(
  c: Character,
  attacker: Item | Gear,
  options: DefenseAgainstOptions = {},
) {
  const item =
    "catalogId" in attacker && "magic" in attacker
      ? (attacker as Item)
      : undefined;
  const d = item ? itemDefinition(item) : (attacker as Gear);
  const armor = activeItems(c).find(
    (x) => itemDefinition(x).category === "armor",
  );
  const armorDef = armor ? (itemDefinition(armor).defense ?? 0) : 0;
  const targetArmor =
    armorDef >= 4
      ? "superheavy"
      : armorDef === 3
        ? "heavy"
        : armorDef === 2
          ? "medium"
          : armorDef === 1
            ? "light"
            : null;
  const context = weaponDefenseContext(d, {
    item,
    throwing: options.throwing,
    range: options.range,
    targetArmor,
    twoHands: item ? weaponHoldsTwoHands(d, item) : !!d.twoHanded,
  });
  return defense(
    c,
    context,
    options.weaponId,
    options.attackerHasMagic ?? false,
  );
}
export function equipmentWarnings(c: Character) {
  const warnings: string[] = [];
  const category = strengthCategory(scores(c).strength),
    worn = activeItems(c);
  for (const item of worn) {
    const d = itemDefinition(item);
    if ((d.grade ?? 0) > category)
      warnings.push(
        `${item.name}: категория выше допустимой. ${d.category === "weapon" ? "Штраф −1 к БА за каждую лишнюю категорию; особые преимущества недоступны." : d.category === "armor" ? "Защита сохраняется; скорость не выше половины. −2 к действиям, требующим движения, определяет Рефери." : "Обычный БЗ щита недоступен; возможно переносимое укрытие."}`,
      );
  }
  for (const item of owned(c))
    if (item.magic.profilePending)
      warnings.push(
        `${item.name}: конкретный профиль клинка ещё не определён с Рефери.`,
      );
  const primary = worn.find((x) =>
    c.combat.activeWeaponId === undefined
      ? x.primary
      : x.id === c.combat.activeWeaponId,
  );
  if (
    primary &&
    (itemDefinition(primary).twoHanded || primary.hands === "two") &&
    worn.some((x) => itemDefinition(x).category === "shield")
  )
    warnings.push(
      "Двуручный хват занимает обе руки: щит не предоставляет обычной защиты.",
    );
  if (movement(c).unknown.length)
    warnings.push(
      "Не определена Нагрузка: " +
        movement(c).unknown.join(", ") +
        ". Укажите Нагрузку всей строки или условия перевозки.",
    );
  for (const carrier of carrierLoads(c))
    if (carrier.unsafe)
      warnings.push(
        `${carrier.name}: превышена безопасная вместимость транспорта.`,
      );
  if (
    sum(
      c.companions
        .filter((x) => !personCarrier(x.kind))
        .map((x) => (x.rider ? 1 : 0)),
    ) > 1
  )
    warnings.push("Одновременно выбран более чем один скакун для персонажа.");
  return warnings;
}
