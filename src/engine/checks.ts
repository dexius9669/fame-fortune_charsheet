import type { Character } from "../model/character";
import { healthModifier, scores } from "./core";
import { activeItems, itemDefinition } from "./equipment/items";
import { savingBonus } from "./magic-items";

/** Base morale/sanity modifier from Courage (source: Мораль, Рассудок). */
export function courageModifier(courage: number) {
  return courage <= 2
    ? -2
    : courage <= 4
      ? -1
      : courage <= 9
        ? 0
        : courage <= 11
          ? 1
          : 2;
}

/** Armour penalty to avoidance saves: none +1, light/medium 0, heavy −1. */
export function armorSaveModifier(c: Character) {
  const armor = activeItems(c).find(
    (x) => itemDefinition(x).category === "armor",
  );
  if (!armor) return 1;
  const defense = itemDefinition(armor).defense ?? 0;
  return defense >= 3 ? -1 : 0;
}

export function checkModifiers(c: Character) {
  const health = healthModifier(scores(c).health);
  const courage = courageModifier(scores(c).courage);
  return {
    saveArmor: armorSaveModifier(c),
    saveHealth: health as number | null,
    saveMagic: savingBonus(c, "magic").bonus,
    morale: courage,
    sanity: courage,
  };
}

export function moraleOutcome(total: number) {
  return total >= 12
    ? "Контратака"
    : total >= 10
      ? "Строй держится, бой идёт как шёл"
      : total >= 7
        ? "Активная оборона"
        : total >= 5
          ? "Отряд сломлен"
          : "Паника: индивидуальные реакции по к6";
}

export function sanityOutcome(total: number) {
  return total >= 8 ? "Рассудок сохранён" : "Временно теряет рассудок";
}

/** Compulsory reaction after Morale 4 or less (source: Паника). */
export function panicOutcome(roll: number) {
  return roll <= 1
    ? "Бегство"
    : roll <= 4
      ? "Страх или оцепенение"
      : roll === 5
        ? "Ярость берсерка"
        : "Проверка Рассудка";
}

/** k6 result at the end of a temporary loss of reason (source: Формы Безумия). */
export function madnessForm(roll: number) {
  return roll >= 5
    ? "Нервное потрясение"
    : roll === 4
      ? "Помрачение рассудка"
      : roll === 3
        ? "Мания преследования"
        : roll === 2
          ? "Амнезия"
          : "Галлюцинации";
}
