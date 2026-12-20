import { catalogs, courseById, spellById, type Course } from "../data";
import { newId, type Character, type Study } from "../model/character";
import {
  educationBudget,
  intellectMultiplier,
  permanentScores,
  strengthTrainingDays,
  sum,
} from "./core";

const normalized = (value: string) => value.trim().toLocaleLowerCase("ru");
const topicKey = (id: string, topic: string) => `${id}:${normalized(topic)}`;
export function resolveCourse(
  entry: Pick<Study, "courseId" | "custom">,
): Course {
  if (entry.custom) return entry.custom;
  if (courseById[entry.courseId]) return courseById[entry.courseId];
  const formula = spellById[entry.courseId.replace(/^formula:/, "")];
  if (formula)
    return {
      id: entry.courseId,
      name: formula.name,
      days:
        formula.group === "common"
          ? 14
          : ["song", "rune"].includes(formula.group)
            ? 30
            : 28,
      intellectual: false,
      method: "Формальное, непрерывное",
      requirements: "Ум 10+, наставник или источник; доступная формула",
      body: formula.body,
      line: formula.line,
      category: "Магия",
    };
  throw new Error("Неизвестный курс: " + entry.courseId);
}
export const openTopicCourses = [
  "language",
  "lore",
  "riding",
  "sailor",
  "veterinary",
  "animal-training",
  "ship-role",
  "breeder",
  "craft:музыкант",
  "craft:художник",
  "craft:оценщик",
];
export function courseNeedsTopic(id: string) {
  return [
    "literacy",
    "merchant",
    "engineer",
    "soldier-bow",
    ...openTopicCourses,
  ].includes(id);
}
export const validEngineerTopics = [
  "гражданская",
  "военная",
  "морская гражданская",
  "морская военная",
];
const topicIssueCodes: EducationIssueCode[] = [
  "topic_required",
  "engineer_topic_invalid",
  "bow_topic_invalid",
];
function studyKey(id: string, topic: string) {
  return ["literacy", "engineer", ...openTopicCourses].includes(id)
    ? topicKey(id, topic)
    : id;
}
function grantsFor(entry: Study, nativeLanguage: string) {
  const id = entry.courseId,
    topic = entry.topic;
  const grants = [studyKey(id, topic)];
  // Keep the existing general prerequisites for related courses. A different
  // species or role is still identified by its own studyKey for duplication.
  if (["riding", "sailor", "breeder"].includes(id)) grants.push(id);
  const include: Record<string, string[]> = {
    ranger: ["weapon:handaxe", "forest"],
    sailor: ["weapon:dagger", "swim", topicKey("language", topic)],
    merchant: ["arithmetic", topicKey("literacy", topic || nativeLanguage)],
    engineer: ["arithmetic", topicKey("literacy", nativeLanguage)],
    sorcery: [
      "arithmetic",
      topicKey("literacy", topic || nativeLanguage),
      topicKey("language", "Магический"),
      topicKey("literacy", "Магический"),
      "magic-signs",
      topicKey("language", entry.extraLanguage),
    ],
    cavalry: ["riding"],
    "soldier-spear": ["weapon:spear", "weapon:dagger", "shield-training"],
    "soldier-crossbow": ["weapon:crossbow", "weapon:dagger"],
    "soldier-bow": ["weapon:" + (topic || "shortbow"), "weapon:dagger"],
    "weapon:greatsword": ["weapon:sword"],
    "weapon:greataxe": ["weapon:battleaxe"],
    "weapon:pike": ["weapon:spear"],
  };
  grants.push(...(include[id] ?? []));
  if (id.startsWith("craft:трубадур")) grants.push("singing");
  if (id.startsWith("craft:певец")) grants.push("singing");
  if (id.startsWith("craft:музыкант")) grants.push("music");
  if (entry.custom?.weapon) grants.push("weapon:" + entry.custom.weapon);
  return grants.filter((x) => !x.endsWith(":"));
}
export type EducationIssueCode =
  | "credit_reason_required"
  | "agreed_duration_reason_required"
  | "magic_mind_required"
  | "spoken_language_required"
  | "topic_required"
  | "engineer_topic_invalid"
  | "bow_topic_invalid"
  | "requirements_unconfirmed"
  | "cavalry_weapon_required"
  | "apothecary_prerequisites_required"
  | "study_progress_exceeded"
  | "weapon_progress_exceeded";
export interface EducationIssue {
  code: EducationIssueCode;
  message: string;
}
export interface CoursePlan {
  days: number;
  fullDays: number;
  credit: number;
  reason: string;
  duplicate: boolean;
  errors: string[];
  issues: EducationIssue[];
}
export function planCourse(
  c: Character,
  entry: Study,
  known: Set<string>,
): CoursePlan {
  const course = resolveCourse(entry),
    id = entry.courseId;
  const duplicate = known.has(studyKey(id, entry.topic));
  if (duplicate)
    return {
      days: 0,
      fullDays: 0,
      credit: 0,
      reason: "Уже входит в освоенную подготовку; повторно не оплачивается.",
      duplicate: true,
      errors: [],
      issues: [],
    };
  let base = course.days,
    reason = "Полный курс",
    credit = 0;
  const has = (id: string) => known.has(id);
  const weapon = id.replace(/^weapon:/, "");
  const relation: Record<string, [string, number, string]> = {
    armorer: ["smith", 900, "После полной профессии кузнеца"],
    veterinary: ["healer", 360, "После подготовки лекаря"],
    "ship-role": [
      "sailor",
      90,
      "Новая роль на знакомом типе судна после подготовки моряка",
    ],
    "weapon:battleaxe": ["weapon:handaxe", 90, "После ручного топора"],
    "weapon:greataxe": [
      "weapon:battleaxe",
      180,
      "После одноручного боевого топора",
    ],
    "weapon:greatsword": ["weapon:sword", 180, "После одноручного меча"],
    "weapon:pike": ["weapon:spear", 180, "После обычного копья"],
    "craft:кораблестроитель": [
      "craft:плотник",
      810,
      "После подготовки плотника",
    ],
    "craft:плотник": [
      "craft:кораблестроитель",
      810,
      "После подготовки кораблестроителя",
    ],
  };
  const related = relation[id];
  if (related && has(related[0])) {
    base = related[1];
    reason = related[2] + "; сокращённый полный курс";
  }
  // A familiar animal species shortens animal training only when the breeder
  // background was mastered earlier in the program; the profession alone does
  // not imply familiarity.
  if (id === "animal-training" && entry.familiar === true && has("breeder")) {
    base = 180;
    reason = "После подготовки животновода; сокращённый полный курс";
  }
  if (
    has("ranger") &&
    ["shortbow", "longbow", "compositebow", "spear", "dagger"].includes(weapon)
  ) {
    base = Math.min(
      base,
      weapon === "spear" ? 120 : weapon === "dagger" ? 90 : 540,
    );
    reason =
      "Родственная подготовка Егеря; половина считается внутри сокращённого срока";
  }
  if (
    ["weapon:shortbow", "weapon:longbow", "weapon:compositebow"].includes(id) &&
    ["weapon:shortbow", "weapon:longbow", "weapon:compositebow"].some(has)
  ) {
    base = 180;
    reason = "Следующий освоенный вид лука";
  }
  if (
    id.startsWith("weapon:throw-") &&
    has("weapon:" + weapon.replace("throw-", ""))
  ) {
    base = 90;
    reason = "Уже освоено обращение в ближнем бою";
  }
  if (
    id === "engineer" &&
    [...known].some(
      (x) =>
        x.startsWith("engineer:") &&
        validEngineerTopics.includes(x.slice("engineer:".length)),
    )
  ) {
    base = 1350;
    reason = "Другая инженерная область";
  }
  if (id === "cavalry" && has("riding")) {
    credit = 42;
    reason = "Зачёт освоенной верховой езды";
  }
  if (id === "ranger" && has("weapon:handaxe")) {
    credit = 360;
    reason = "Зачёт освоенного ручного топора";
  }
  const parts: Record<string, [string, number][]> = {
    "soldier-spear": [
      ["weapon:spear", 240],
      ["weapon:dagger", 180],
      ["shield-training", 180],
    ],
    "soldier-crossbow": [
      ["weapon:crossbow", 360],
      ["weapon:dagger", 180],
    ],
    "soldier-bow": [
      ["weapon:" + (entry.topic || "shortbow"), 1080],
      ["weapon:dagger", 180],
    ],
  };
  if (parts[id])
    credit = sum(parts[id].filter(([key]) => has(key)).map(([, days]) => days));
  const issues: EducationIssue[] = [];
  if (
    entry.creditDays > 0 &&
    !entry.reason.trim() &&
    c.mode !== "creation" &&
    !entry.initial
  )
    issues.push({
      code: "credit_reason_required",
      message: "Для зачёта пройденной части запишите основание.",
    });
  if (entry.agreedDays !== null) {
    if (!entry.reason.trim()) {
      if (c.mode === "creation" || entry.initial) {
        base = entry.agreedDays;
        reason = "Срок указан при выборе курса";
      } else
        issues.push({
          code: "agreed_duration_reason_required",
          message: "Для согласованного срока нужна причина решения Рефери.",
        });
    } else {
      base = entry.agreedDays;
      reason = "Срок согласован: " + entry.reason;
    }
  }
  if (id === "sorcery") {
    base = 1080;
    credit = 0;
    reason =
      "Несократимая программа: 36 месяцев, независимо от Ума и прежних знаний";
  } else credit = Math.min(base, credit + entry.creditDays);
  const agreedApplied =
    entry.agreedDays !== null &&
    id !== "sorcery" &&
    (c.mode === "creation" || entry.initial || !!entry.reason.trim());
  const learningMind = permanentScores(c).mind;
  const multiplier = course.intellectual
    ? intellectMultiplier(learningMind)
    : 1;
  // An agreed duration is the final course length; the Mind correction is not
  // applied to it a second time.
  const fullDays = agreedApplied
    ? Math.ceil(entry.agreedDays!)
    : Math.ceil(base * multiplier);
  const days = agreedApplied
    ? Math.ceil(Math.max(0, entry.agreedDays! - credit))
    : Math.ceil(Math.max(0, base - credit) * multiplier);
  return {
    days,
    fullDays,
    credit,
    reason,
    duplicate: false,
    errors: issues.map((issue) => issue.message),
    issues,
  };
}
export interface EducationEntry {
  entry: Study;
  course: Course;
  plan: CoursePlan;
  spent: number;
  progress: number;
  complete: boolean;
  errors: string[];
  issues: EducationIssue[];
  grants: string[];
  weaponModifiers: Record<string, number>;
}
export function educationResult(c: Character) {
  const known = new Set<string>([
    topicKey("language", "Общий"),
    topicKey("language", c.identity.nativeLanguage),
  ]);
  for (const language of c.languages) {
    if (language.spoken || language.literate)
      known.add(topicKey("language", language.name));
    if (language.literate) known.add(topicKey("literacy", language.name));
  }
  const weaponModifiers: Record<string, number> = {};
  const entries: EducationEntry[] = [];
  for (const entry of c.education) {
    const grants: string[] = [],
      training: Record<string, number> = {};
    const course = resolveCourse(entry),
      plan = planCourse(c, entry, known);
    const assigned =
      c.mode === "creation" && entry.initial ? plan.days : entry.assignedDays;
    const complete = entry.completed || assigned === 0;
    const progress = complete
      ? assigned
      : Math.min(entry.studiedDays, assigned);
    const spent = entry.initial
      ? c.mode === "campaign" && entry.initialDays !== null
        ? entry.initialDays
        : complete
          ? assigned
          : entry.studiedDays
      : 0;
    const issues = [...plan.issues];
    if (
      (entry.courseId === "sorcery" || entry.courseId.startsWith("formula:")) &&
      permanentScores(c).mind < 10 &&
      c.mode === "creation"
    )
      issues.push({
        code: "magic_mind_required",
        message: "Для магического обучения требуется Ум 10 или выше.",
      });
    if (
      entry.courseId === "literacy" &&
      !known.has(topicKey("language", entry.topic))
    )
      issues.push({
        code: "spoken_language_required",
        message: "Для грамотности сначала необходимо знать устный язык.",
      });
    if (courseNeedsTopic(entry.courseId) && !entry.topic.trim())
      issues.push({
        code: "topic_required",
        message: "Укажите тему, язык, область или специальность курса.",
      });
    if (
      entry.courseId === "engineer" &&
      !validEngineerTopics.includes(normalized(entry.topic))
    )
      issues.push({
        code: "engineer_topic_invalid",
        message:
          "Выберите инженерную область: гражданская, военная, морская гражданская или морская военная.",
      });
    if (
      entry.courseId === "soldier-bow" &&
      !["shortbow", "longbow", "compositebow"].includes(
        entry.topic || "shortbow",
      )
    )
      issues.push({
        code: "bow_topic_invalid",
        message: "Выберите вид лука из программы Лучника.",
      });
    if (c.mode !== "creation" && !entry.initial && !entry.requirementsConfirmed)
      issues.push({
        code: "requirements_unconfirmed",
        message: "Подтвердите наличие наставника, практики и требований курса.",
      });
    if (
      entry.courseId === "cavalry" &&
      ![...known].some((x) => x.startsWith("weapon:"))
    )
      issues.push({
        code: "cavalry_weapon_required",
        message:
          "Кавалерийский бой требует завершённого владения используемым оружием.",
      });
    if (
      entry.courseId === "craft:аптекарь" &&
      (!known.has("arithmetic") ||
        ![...known].some((x) => x.startsWith("literacy:")))
    )
      issues.push({
        code: "apothecary_prerequisites_required",
        message:
          "Для обучения аптекаря заранее необходимы грамотность и арифметика.",
      });
    if (entry.initial && entry.studiedDays > assigned && !entry.completed)
      issues.push({
        code: "study_progress_exceeded",
        message: "Пройденное время превышает назначенный срок.",
      });
    if (
      complete &&
      !issues.some(
        (issue) =>
          topicIssueCodes.includes(issue.code) ||
          issue.code === "cavalry_weapon_required",
      )
    )
      for (const grant of grantsFor(entry, c.identity.nativeLanguage)) {
        known.add(grant);
        grants.push(grant);
        if (grant.startsWith("weapon:")) training[grant.slice(7)] = 1;
      }
    if (course.weapon) {
      const progressSame = progress + Math.min(entry.creditDays, plan.fullDays);
      const denom = plan.days + Math.min(entry.creditDays, plan.fullDays);
      const mod = complete ? 1 : progressSame >= denom / 2 ? 0 : -1;
      training[course.weapon] = mod;
      weaponModifiers[course.weapon] = Math.max(
        weaponModifiers[course.weapon] ?? -1,
        mod,
      );
    }
    if (entry.courseId === "unarmed")
      training.unarmed = weaponModifiers.unarmed = complete
        ? 1
        : progress >= assigned / 2
          ? 0
          : -1;
    if (!complete)
      for (const [weapon, days] of Object.entries(entry.weaponProgress)) {
        const target = courseById["weapon:" + weapon];
        if (!target) continue;
        if (days > entry.studiedDays)
          issues.push({
            code: "weapon_progress_exceeded",
            message: `Оружейная практика ${target.name} не может превышать всё пройденное время профессии.`,
          });
        const mod = days >= target.days ? 1 : days >= target.days / 2 ? 0 : -1;
        training[weapon] = mod;
        weaponModifiers[weapon] = Math.max(weaponModifiers[weapon] ?? -1, mod);
        if (mod === 1) known.add("weapon:" + weapon);
      }
    entries.push({
      entry,
      course,
      plan: { ...plan, days: assigned },
      spent,
      progress,
      complete,
      errors: issues.map((issue) => issue.message),
      issues,
      grants,
      weaponModifiers: training,
    });
  }
  for (const key of known)
    if (key.startsWith("weapon:")) weaponModifiers[key.slice(7)] = 1;
  const strengthDays = strengthTrainingDays(c),
    spent = sum(entries.map((x) => x.spent)) + strengthDays,
    budget = educationBudget(c);
  const initialSpent =
    sum(entries.filter((x) => x.entry.initial).map((x) => x.spent)) +
    strengthDays;
  const issues = entries.flatMap((x) =>
    x.issues.map((issue) => ({
      ...issue,
      message: x.course.name + ": " + issue.message,
    })),
  );
  return {
    known,
    weaponModifiers,
    entries,
    spent,
    strengthTrainingDays: strengthDays,
    budget,
    remaining: c.mode === "creation" ? budget.total - spent : 0,
    initialSpent,
    errors: issues.map((issue) => issue.message),
    issues,
  };
}
export function makeStudy(
  c: Character,
  courseId: string,
  topic = "",
  custom?: Course,
): Study {
  const entry: Study = {
    id: newId(),
    courseId,
    custom,
    topic,
    initial: c.mode === "creation",
    initialDays: null,
    completed: c.mode === "creation",
    assignedDays: 0,
    studiedDays: 0,
    creditDays: 0,
    agreedDays: null,
    reason: "",
    requirementsConfirmed: false,
    familiar: false,
    mentor: "",
    method: custom?.method ?? courseById[courseId]?.method ?? "Формальное",
    notes: "",
    tuitionBronze: 0,
    weaponProgress: {},
    breaks: [],
    extraLanguage: "",
  };
  entry.assignedDays = planCourse(c, entry, educationResult(c).known).days;
  if (entry.completed) entry.studiedDays = entry.assignedDays;
  return entry;
}
export function recalculateRemainingCourse(
  c: Character,
  id: string,
  newMind: number,
  oldMind: number,
) {
  const entry = c.education.find((x) => x.id === id);
  if (!entry || entry.completed || !resolveCourse(entry).intellectual) return;
  const fraction = entry.assignedDays
    ? Math.min(1, entry.studiedDays / entry.assignedDays)
    : 1;
  const newTotal = Math.ceil(
    (entry.assignedDays / intellectMultiplier(oldMind)) *
      intellectMultiplier(newMind),
  );
  entry.assignedDays = newTotal;
  entry.studiedDays = fraction * newTotal;
}
export function completeStudy(c: Character, id: string) {
  const entry = c.education.find((x) => x.id === id);
  if (!entry) return;
  if (entry.studiedDays < entry.assignedDays)
    throw new Error("Сначала отметьте весь назначенный срок обучения.");
  if (!entry.requirementsConfirmed)
    throw new Error("Подтвердите выполнение требований и условий курса.");
  if (
    (entry.courseId === "sorcery" || entry.courseId.startsWith("formula:")) &&
    permanentScores(c).mind < 10
  )
    throw new Error("Магическое обучение при Уме ниже 10 прерывается.");
  entry.completed = true;
}
export function addStudyBreak(
  c: Character,
  id: string,
  start: number,
  days: number,
) {
  const entry = c.education.find((x) => x.id === id);
  if (!entry || entry.completed)
    throw new Error("Перерыв относится только к незавершённому обучению.");
  if (days <= 0 || !Number.isFinite(days) || start < 0)
    throw new Error("Укажите начало и положительную длительность перерыва.");
  const last = entry.breaks.at(-1);
  if (last && start < last.start + last.days)
    throw new Error("Перерывы записывают последовательно, без пересечения.");
  let loss = 0;
  if (entry.courseId.startsWith("formula:")) loss = entry.studiedDays;
  else if (entry.courseId === "sorcery" && entry.studiedDays >= 720)
    loss = entry.studiedDays - 720;
  else if (!entry.method.toLowerCase().includes("неформальное")) {
    const overlap = (day: number) =>
      sum(
        entry.breaks.map((x) =>
          Math.max(
            0,
            Math.min(x.start + x.days, day + 1) - Math.max(x.start, day - 364),
          ),
        ),
      );
    let crossed = false,
      wasOver = overlap(start - 1) > 60;
    for (let d = 0; d < Math.min(Math.ceil(days), 366); d++) {
      const day = start + d;
      const over = overlap(day) + Math.min(d + 1, 365) > 60;
      if (over && !wasOver) crossed = true;
      wasOver = over;
    }
    if (days > 14 || crossed) loss = entry.studiedDays / 2;
  }
  entry.studiedDays = Math.max(0, entry.studiedDays - loss);
  entry.breaks.push({ start, days, loss });
}
export function allCourses() {
  return catalogs.courses;
}
export function languageList(c: Character) {
  const map = new Map<
    string,
    { name: string; spoken: boolean; literate: boolean }
  >();
  const set = (name: string, spoken: boolean, literate: boolean) => {
    if (!name.trim()) return;
    const key = normalized(name),
      previous = map.get(key);
    map.set(key, {
      name: previous?.name || name,
      spoken: spoken || !!previous?.spoken,
      literate: literate || !!previous?.literate,
    });
  };
  set("Общий", true, false);
  set(c.identity.nativeLanguage, true, false);
  for (const language of c.languages)
    set(language.name, language.spoken, language.literate);
  for (const key of educationResult(c).known) {
    if (key.startsWith("language:")) set(key.slice(9), true, false);
    if (key.startsWith("literacy:")) set(key.slice(9), true, true);
  }
  return [...map.values()];
}
