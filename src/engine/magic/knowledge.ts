import type { Character } from "../../model/character";
import { spellById, type SpellGroup, catalogs, type Spell } from "../../data";
import { campaignEducation, languageList, makeStudy } from "../education";
import { initialStrainLimit, permanentScores, sum } from "../core";

export function knownSpells(c: Character) {
  return [
    ...new Set([
      ...c.magic.known,
      ...c.education
        .filter((x) => x.completed && x.courseId.startsWith("formula:"))
        .map((x) => x.courseId.slice(8)),
    ]),
  ].filter((x) => spellById[x]);
}
export function arts(c: Character) {
  const result = [...c.magic.arts];
  if (c.mode === "creation") {
    const known = campaignEducation(c).known;
    for (const id of ["sorcery", "fae"] as const) {
      const available =
        id === "sorcery"
          ? known.has("sorcery")
          : knownSpells(c).some((x) =>
              ["song", "rune"].includes(spellById[x].group),
            );
      if (available && !result.some((x) => x.id === id))
        result.push({
          id,
          initialLimit: initialStrainLimit(permanentScores(c).mind),
          acquiredMind: permanentScores(c).mind,
          at: "При создании",
        });
    }
  }
  return result;
}
export function syncArts(c: Character) {
  const known = campaignEducation(c).known;
  for (const id of ["sorcery", "fae"] as const) {
    const available =
      id === "sorcery"
        ? known.has("sorcery")
        : knownSpells(c).some((x) =>
            ["song", "rune"].includes(spellById[x].group),
          );
    if (available && !c.magic.arts.some((x) => x.id === id)) {
      if (permanentScores(c).mind < 10)
        throw new Error(
          "Для первого освоения искусства требуется Ум 10 или выше.",
        );
      c.magic.arts.push({
        id,
        initialLimit: initialStrainLimit(permanentScores(c).mind),
        acquiredMind: permanentScores(c).mind,
        at: new Date().toISOString(),
      });
    }
  }
}
export function traditionMultiplier(
  c: Character,
  group: SpellGroup,
  path = c.magic.path,
) {
  if (["common", "song", "rune"].includes(group)) return 1;
  if (path === "undecided") return null;
  if (path === "light")
    return group === "dark" ? null : group === "special" ? 2 : 1;
  if (path === "dark")
    return group === "light" ? null : group === "special" ? 2 : 1;
  if (group === "special") return 1;
  return c.magic.additional === group ? 2 : null;
}
export interface PersonalFormulaMode {
  base: number;
  multiplier: number | null;
  cost: number | null;
  rounds: number;
  save: number | null;
}

/** Personal Strain cost from the path multiplier; casting time and save stay base. */
export function personalFormulaCosts(
  c: Character,
  formula: Spell,
): PersonalFormulaMode[] {
  const multiplier = traditionMultiplier(c, formula.group);
  return formula.modes.map((mode) => ({
    base: mode.cost,
    multiplier,
    cost: multiplier === null ? null : mode.cost * multiplier,
    rounds: mode.rounds,
    save: mode.save,
  }));
}
export function faeSequence(c: Character, group: "song" | "rune") {
  const tradition = catalogs.traditions.find((x) => x.id === c.magic.tradition);
  const list = group === "song" ? tradition?.songs : tradition?.runes;
  const all = catalogs.spells.filter((x) => x.group === group);
  if (!list) return [];
  const names = list
    .replace(/\.$/, "")
    .split(",")
    .map((x) => x.trim());
  const prefix = group === "song" ? "Песня " : "Руна ";
  return names
    .map((name) => all.find((x) => x.name === prefix + name))
    .filter((x): x is Spell => !!x);
}
function learningStrainLimit(c: Character) {
  const initial = Math.max(0, ...arts(c).map((x) => x.initialLimit));
  return (
    initial +
    sum(c.magic.increases.filter((x) => x.effective).map((x) => x.amount)) +
    c.magic.adjustment
  );
}
export function formulaLearningErrors(c: Character, formula: Spell) {
  const errors: string[] = [];
  if (knownSpells(c).includes(formula.id)) errors.push("Формула уже известна.");
  const mind = permanentScores(c).mind;
  if (mind < 10) errors.push("Для обучения требуется Ум 10 или выше.");
  const fae = ["song", "rune"].includes(formula.group);
  const hasArt = arts(c).some((x) => x.id === (fae ? "fae" : "sorcery"));
  const limit = hasArt
    ? learningStrainLimit(c)
    : Math.max(learningStrainLimit(c), initialStrainLimit(mind));
  if (fae) {
    if (!c.magic.tradition) errors.push("Выберите народную традицию фэйри.");
    const sequence = faeSequence(c, formula.group as "song" | "rune");
    const position = sequence.findIndex((x) => x.id === formula.id);
    if (position < 0)
      errors.push("Формула отсутствует в репертуаре этой народной традиции.");
    const max =
      c.magic.access === "raised"
        ? formula.group === "song"
          ? 10
          : 5
        : c.magic.access === "druid"
          ? formula.group === "song"
            ? 6
            : sequence.length
          : formula.group === "song"
            ? 3
            : 4;
    if (position >= max)
      errors.push("Формула выходит за пределы доступа по подготовке человека.");
    const next = sequence.find((x) => !knownSpells(c).includes(x.id));
    if (next && next.id !== formula.id)
      errors.push("Сначала необходимо освоить: " + next.name + ".");
    if (
      !c.magic.prerequisitesConfirmed ||
      !c.magic.mentor.trim() ||
      !c.magic.faeLanguage.trim()
    )
      errors.push(
        "Подтвердите наставника, язык традиции и музыкальную или ремесленную подготовку.",
      );
    if (
      c.magic.faeLanguage &&
      !languageList(c).some(
        (x) =>
          x.spoken &&
          x.name.toLocaleLowerCase("ru") ===
            c.magic.faeLanguage.toLocaleLowerCase("ru"),
      )
    )
      errors.push("Не отмечено знание языка традиции.");
    if (Math.min(...formula.modes.map((x) => x.cost)) > limit)
      errors.push("Базовая стоимость превышает личный Предел Напряжения.");
  } else {
    if (!hasArt && !campaignEducation(c).known.has("sorcery"))
      errors.push("Сначала необходимо завершить колдовское ученичество.");
    const multiplier = traditionMultiplier(c, formula.group);
    if (multiplier === null)
      errors.push(
        "Выберите доступный колдовской путь и дополнительную традицию до начала обучения.",
      );
    else if (!formula.modes.some((x) => x.cost * multiplier <= limit))
      errors.push(
        "Фактическая стоимость превышает личный Предел Напряжения. Помощь предметов при обучении не учитывается.",
      );
  }
  return errors;
}
export function formulaLearningDays(formula: Spell) {
  return formula.group === "common"
    ? 14
    : ["song", "rune"].includes(formula.group)
      ? 30
      : 28;
}

export function formulaPending(c: Character, formula: Spell) {
  return c.education.some(
    (x) => x.courseId === "formula:" + formula.id && !x.completed,
  );
}

/** Single availability calculation used by the formula card and learning catalog. */
export function formulaLearningStatus(c: Character, formula: Spell) {
  const learned = knownSpells(c).includes(formula.id);
  const pending = formulaPending(c, formula);
  const errors = learned ? [] : formulaLearningErrors(c, formula);
  return {
    learned,
    pending,
    errors,
    days: formulaLearningDays(formula),
    available: !learned && !pending && errors.length === 0,
  };
}

/** Starts a campaign study for a formula after the shared availability check. */
export function startFormulaStudy(c: Character, formula: Spell) {
  const status = formulaLearningStatus(c, formula);
  if (status.learned) throw new Error("Формула уже известна.");
  if (status.pending) throw new Error("Изучение этой формулы уже начато.");
  if (status.errors.length) throw new Error(status.errors[0]);
  const entry = makeStudy(c, "formula:" + formula.id);
  entry.requirementsConfirmed = true;
  entry.mentor = c.magic.mentor;
  c.education.push(entry);
  if (entry.completed) syncArts(c);
  return entry;
}

export function starterFormulas(c: Character) {
  const limit = initialStrainLimit(permanentScores(c).mind);
  return catalogs.spells.filter(
    (s) =>
      s.group === "common" &&
      s.modes.some((x) => x.cost <= 3 && x.cost <= limit),
  );
}
