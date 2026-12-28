import { catalogs, courseById, type Course } from "../data";
import type { Character } from "../model/character";
import { creationEducationReady } from "../engine/core";
import {
  courseNeedsTopic,
  educationResult,
  languageList,
  makeStudy,
  planCourse,
} from "../engine/education";

const summaries: Record<string, string> = {
  smith: "Кузнечное ремесло, изготовление и ремонт изделий из металла",
  armorer: "Изготовление и ремонт оружия и доспехов",
  healer: "Лечение ранений, уход за больными и лечебная практика",
  breeder: "Содержание и разведение знакомых животных",
  miner: "Работа в выработках и горное дело",
  jeweler: "Работа с драгоценными металлами и камнями",
  lore: "Знание выбранной области и исследование источников",
  "shield-training": "Прикрытие щитом и работа в строю",
  cavalry: "Бой верхом и верховая езда",
  wrestling: "Захваты, броски и удержания",
  unarmed: "Удары руками, ногами, локтями и коленями",
  veterinary: "Уход и лечение животных знакомого вида",
  "animal-training": "Дрессировка животных выбранного вида и обучение командам",
  "ship-role": "Выбранная роль в управлении судном",
  ranger: "Охота, следопытство, добыча пропитания, ручной топор",
  sailor: "Судовая практика, кинжал, плавание и язык морского общения",
  merchant: "Торговля, арифметика, грамотность на одном известном языке",
  engineer: "Инженерное дело выбранной области, арифметика, грамотность.",
  "craft:каменщик":
    "Каменная кладка, кирпич, раствор и оценка состояния кладки",
  "craft:кораблестроитель":
    "Судовое снаряжение, ремонт и постройка деревянных судов по проекту",
  "craft:контрабандист":
    "Тайники, сокрытие и маскировка грузов, обнаружение спрятанного",
  "craft:слежка": "Скрытное наблюдение и преследование в поселениях",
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
  if (course.weapon) {
    const use = ["dagger", "spear", "handaxe"].includes(course.weapon)
      ? "Ближний бой и метание. "
      : course.weapon === "javelin"
        ? "Метание. "
        : "";
    return use + "Полный курс даёт +1 к БА, половина курса — 0.";
  }
  return (
    course.body
      .replace(/[#*_>|]/g, "")
      .split(/\n|(?<=[.!?])\s/)
      .find((x) => x.trim() && !x.startsWith("- "))
      ?.slice(0, 170) || course.requirements
  );
}
export const educationCategories = [
  "Все",
  "Профессии",
  "Оружие",
  "Умения",
  "Ремёсла",
  "Языки",
  "Магия",
];
export function matchesCourseCategory(course: Course, category: string) {
  return (
    category === "Все" ||
    (category === "Языки" && ["literacy", "language"].includes(course.id)) ||
    (category === "Ремёсла" && course.category === "Ремёсла и занятия") ||
    (category === "Умения" &&
      ["Общее образование", "Физическая и военная подготовка"].includes(
        course.category,
      )) ||
    course.category === category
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
export const needsTopic = courseNeedsTopic;
export function courseTopics(c: Character, id: string) {
  if (id === "engineer")
    return ["Гражданская", "Военная", "Морская гражданская", "Морская военная"];
  if (id === "soldier-bow") return ["shortbow", "longbow", "compositebow"];
  if (id === "literacy" || id === "merchant")
    return languageList(c)
      .filter((x) => x.spoken)
      .map((x) => x.name);
  return null; // An open specialization is entered by the player, never invented.
}
export interface EducationOptions {
  familiar?: boolean;
  agreedDays?: number | null;
  studiedDays?: number;
}
export function educationOffer(
  c: Character,
  course: Course,
  topic = defaultTopic(c, course.id),
  partial = false,
  options: EducationOptions = {},
) {
  const education = educationResult(c);
  const ready = creationEducationReady(c);
  // A trained military archer learns another bow via the existing weapon
  // course, rather than repeating military service and the dagger training.
  const target =
    course.id === "soldier-bow" && education.known.has("soldier-bow")
      ? (courseById["weapon:" + topic] ?? course)
      : course;
  const entry = makeStudy(c, target.id, topic);
  if (options.familiar !== undefined) entry.familiar = options.familiar;
  if (options.agreedDays !== undefined) entry.agreedDays = options.agreedDays;
  const plan = planCourse(c, entry, education.known);
  entry.assignedDays = plan.days;
  const same = c.education.some(
    (x) =>
      x.courseId === target.id &&
      (!needsTopic(target.id) ||
        x.topic.trim().toLocaleLowerCase("ru") ===
          topic.trim().toLocaleLowerCase("ru")),
  );
  // Half of the assigned course includes same-course credits, not half of the
  // historical full course. This mirrors educationResult's proficiency rule.
  const half = Math.max(
    0,
    (plan.days + Math.min(entry.creditDays, plan.fullDays)) / 2 -
      Math.min(entry.creditDays, plan.fullDays),
  );
  const time = partial ? half : (options.studiedDays ?? plan.days);
  if (c.mode === "creation" || partial) {
    entry.studiedDays = time;
    entry.completed = time === plan.days;
  }
  const simulation = { ...c, education: [...c.education, entry] };
  // Requirements confirmation is a campaign completion gate, not a blocker for
  // offering/adding a course; the stored entry keeps its real flag value.
  const result = educationResult(simulation).entries.at(-1)!;
  const errors = result.issues
    .filter((issue) => issue.code !== "requirements_unconfirmed")
    .map((issue) => issue.message);
  const acquired =
    c.mode === "campaign" && !partial
      ? educationResult({
          ...c,
          education: [...c.education, { ...entry, completed: true }],
        }).entries.at(-1)!
      : result;
  const budgetError = c.mode === "creation" && time > education.remaining;
  const topicRequired = needsTopic(target.id) && !topic.trim();
  const topicErrors = errors.filter(
    (x) =>
      !/Укажите (?:тему, язык, область или специальность курса|язык)|сначала необходимо знать устный язык/.test(
        x,
      ),
  );
  const reason = same
    ? "Уже выбрано"
    : plan.duplicate
      ? "Входит в освоенную подготовку"
      : !ready
        ? "Сначала определите происхождение и возраст."
        : errors.length
          ? errors.join(" ")
          : topicRequired
            ? "Укажите тему, язык, область или специальность курса."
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
    topicRequired,
    gains: acquired.grants.filter((id) => !education.known.has(id)),
    weaponModifiers: acquired.weaponModifiers,
    configurable:
      ready &&
      topicRequired &&
      !same &&
      !plan.duplicate &&
      !topicErrors.length &&
      !budgetError,
    available:
      ready &&
      !topicRequired &&
      !same &&
      !plan.duplicate &&
      !errors.length &&
      !budgetError,
  };
}
/** Aggregate only actual finite choices, or an unfilled open-topic preview. */
export function educationAvailability(
  c: Character,
  course: Course,
  partial = false,
  options: EducationOptions = {},
) {
  const topics = courseTopics(c, course.id);
  const offers = (topics ?? [defaultTopic(c, course.id)]).map((topic) => ({
    topic,
    offer: educationOffer(c, course, topic, partial, options),
  }));
  const chosen =
    offers.find((x) => x.offer.available || x.offer.configurable) ?? offers[0];
  return {
    offers,
    selected: chosen,
    available: offers.some((x) => x.offer.available || x.offer.configurable),
    varying:
      new Set(
        offers
          .filter((x) => !x.offer.same && !x.offer.plan.duplicate)
          .map((x) => x.offer.time),
      ).size > 1,
  };
}
export function includedTraining(c: Character) {
  const known = educationResult(c).known;
  return [...known].map(trainingName);
}
export function weaponName(id: string) {
  if (id === "javelin") return "Дротик";
  if (id === "unarmed") return catalogs.courses.find((x) => x.id === id)!.name;
  return (
    catalogs.gear.find((g) => g.id === id && g.category === "weapon")?.name ||
    catalogs.gear
      .filter((g) => g.training === id)
      .map((g) => g.name)
      .join(" / ") ||
    catalogs.courses
      .find((x) => x.weapon === id)
      ?.name.replace(/^Владение:\s*/, "") ||
    "Оружейная подготовка"
  );
}
export function studyTopic(entry: Character["education"][number]) {
  if (entry.courseId === "soldier-bow")
    return weaponName(entry.topic || "shortbow");
  if (entry.courseId === "engineer") return entry.topic;
  return needsTopic(entry.courseId) || entry.custom ? entry.topic : "";
}
/** The topic an education program asks for, named by the rules of that program. */
export function educationTopicLabel(id: string) {
  if (["literacy", "merchant", "sorcery"].includes(id))
    return "Язык грамотности";
  if (id === "engineer") return "Инженерная область";
  if (id === "soldier-bow") return "Вид лука";
  if (id === "language") return "Изучаемый язык";
  if (id === "riding" || id === "animal-training") return "Вид животного";
  if (id === "lore") return "Область знаний";
  if (id === "sailor") return "Язык морского общения";
  return "Область подготовки";
}
export function trainingName(id: string): string {
  if (id.startsWith("weapon:")) return weaponName(id.slice(7));
  const direct = catalogs.courses.find((x) => x.id === id);
  if (direct) return direct.name;
  if (id.startsWith("language:")) return "Язык: " + id.slice(9);
  if (id.startsWith("literacy:")) return "Грамотность: " + id.slice(9);
  const specialized = catalogs.courses.find(
    (x) => needsTopic(x.id) && id.startsWith(x.id + ":"),
  );
  if (specialized)
    return specialized.name + ": " + id.slice(specialized.id.length + 1);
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
