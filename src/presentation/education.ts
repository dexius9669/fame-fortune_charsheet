import { catalogs, type Course } from "../data";
import type { Character } from "../model/character";
import { educationResult, makeStudy, planCourse } from "../engine/education";

const summaries: Record<string, string> = {
  smith: "Кузнечное ремесло, изготовление и ремонт изделий из металла",
  armorer: "Изготовление и ремонт оружия и доспехов",
  healer: "Лечение ранений, уход за больными и лечебная практика",
  breeder: "Содержание и разведение знакомых животных",
  miner: "Работа в выработках и горное дело",
  jeweler: "Работа с драгоценными металлами и камнями",
  lore: "Знание выбранной области и исследование источников",
  "shield-training": "Боевое применение щита и упражнения в строю",
  cavalry: "Бой верхом и верховая езда",
  wrestling: "Захваты, броски и удержания",
  unarmed: "Удары руками, ногами, локтями и коленями",
  veterinary: "Уход и лечение животных знакомого вида",
  "animal-training": "Обучение знакомых домашних животных",
  "ship-role": "Выбранная роль в управлении судном",
  ranger: "Охота, следопытство, добыча пропитания, ручной топор",
  sailor: "Судовая практика, кинжал, плавание и язык морского общения",
  merchant: "Торговля, арифметика, грамотность на родном языке",
  engineer: "Строительство, арифметика, грамотность",
  sorcery:
    "Колдовство, грамотность, арифметика, магический язык и три Общие формулы",
  "soldier-spear": "Копьё, кинжал и Владение Щитом",
  "soldier-crossbow": "Арбалет и кинжал",
  "soldier-bow": "Выбранный лук и кинжал",
  literacy: "Чтение и письмо на известном языке",
  arithmetic: "Счёт и хозяйственные расчёты",
  language: "Устная речь на выбранном языке",
  swim: "Плавание и действия в воде",
  riding: "Управление животным выбранного вида",
};
export function courseSummary(course: Course) {
  if (summaries[course.id]) return summaries[course.id];
  if (course.weapon) return "Полный курс: +1 к Броску Атаки; половина: 0";
  return (
    course.body
      .replace(/[#*_>|]/g, "")
      .split(/\n|(?<=[.!?])\s/)
      .find((x) => x.trim() && !x.startsWith("- "))
      ?.slice(0, 170) || course.requirements
  );
}
export function defaultTopic(c: Character, id: string) {
  return ["literacy", "merchant", "sorcery"].includes(id)
    ? c.identity.nativeLanguage
    : id === "engineer"
      ? "Гражданская"
      : id === "soldier-bow"
        ? "shortbow"
        : "";
}
export function needsTopic(id: string) {
  return [
    "literacy",
    "language",
    "lore",
    "riding",
    "sailor",
    "engineer",
    "soldier-bow",
    "veterinary",
    "animal-training",
    "ship-role",
    "breeder",
    "craft:музыкант",
    "craft:оценщик",
  ].includes(id);
}
export function educationOffer(
  c: Character,
  course: Course,
  topic = defaultTopic(c, course.id),
  partial = false,
) {
  const education = educationResult(c),
    entry = makeStudy(c, course.id, topic);
  entry.requirementsConfirmed = true; // Preview only; availability of a teacher is confirmed separately.
  const plan = planCourse(c, entry, education.known);
  const same = c.education.some(
    (x) =>
      x.courseId === course.id &&
      (!needsTopic(course.id) ||
        x.topic.toLocaleLowerCase("ru") === topic.toLocaleLowerCase("ru")),
  );
  // Half of the assigned course includes same-course credits, not half of the
  // historical full course. This mirrors educationResult's proficiency rule.
  const half = Math.max(
    0,
    (plan.days + Math.min(entry.creditDays, plan.fullDays)) / 2 -
      Math.min(entry.creditDays, plan.fullDays),
  );
  if (partial) {
    entry.completed = false;
    entry.studiedDays = half;
  }
  const simulation = { ...c, education: [...c.education, entry] };
  const errors = educationResult(simulation).entries.at(-1)?.errors ?? [];
  const time = partial ? half : plan.days;
  const budgetError = c.mode === "creation" && time > education.remaining;
  const reason = same
    ? "Уже выбрано"
    : plan.duplicate
      ? "Входит в освоенную подготовку"
      : errors.length
        ? errors.join(" ")
        : budgetError
          ? "Недостаточно времени"
          : plan.days < plan.fullDays
            ? plan.reason
            : "Доступно";
  return {
    entry,
    plan,
    half,
    time,
    reason,
    errors,
    same,
    budgetError,
    available: !same && !plan.duplicate && !errors.length && !budgetError,
  };
}
export function includedTraining(c: Character) {
  const known = educationResult(c).known;
  return [...known].map(trainingName);
}
export function weaponName(id: string) {
  if (id === "unarmed") return catalogs.courses.find((x) => x.id === id)!.name;
  return (
    catalogs.gear.find((g) => g.id === id && g.category === "weapon")?.name ||
    catalogs.gear
      .filter((g) => g.training === id)
      .map((g) => g.name)
      .join(" / ") ||
    catalogs.courses.find((x) => x.weapon === id)?.name ||
    "Оружейная подготовка"
  );
}
export function studyTopic(entry: Character["education"][number]) {
  if (entry.courseId === "soldier-bow")
    return weaponName(entry.topic || "shortbow");
  if (entry.courseId === "engineer")
    return entry.topic ? entry.topic + " специализация" : "";
  return needsTopic(entry.courseId) || entry.custom ? entry.topic : "";
}
export function trainingName(id: string): string {
  if (id.startsWith("weapon:")) return weaponName(id.slice(7));
  const direct = catalogs.courses.find((x) => x.id === id);
  if (direct) return direct.name;
  if (id.startsWith("language:")) return "Язык: " + id.slice(9);
  if (id.startsWith("literacy:")) return "Грамотность: " + id.slice(9);
  return (
    (
      {
        forest: "Лесная подготовка",
        "magic-signs": "Магические знаки",
        singing: "Пение",
        music: "Музыка",
      } as Record<string, string>
    )[id] ??
    (id.startsWith("engineer:")
      ? "Инженер: " + id.slice(9)
      : "Подготовка по программе")
  );
}
