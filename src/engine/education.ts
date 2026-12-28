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
/** Only weapons taught by the profession can earn partial credit. */
export function practiceCourses(entry: Study) {
  if (resolveCourse(entry).category !== "Профессии") return [];
  if (
    entry.courseId === "soldier-bow" &&
    educationTopicError(entry.courseId, entry.topic)
  )
    return [];
  const grants = grantsFor(entry, "");
  return catalogs.courses.filter(
    (course): course is Course & { weapon: string } =>
      !!course.weapon && grants.includes(course.id),
  );
}

// Пока сумма превышает срок, дни остаются в форме, но не дают владения.
function applyPractice(
  entry: Study,
  complete: boolean,
  known: Set<string>,
  training: Record<string, number>,
  modifiers: Record<string, number>,
) {
  const courses = complete
    ? []
    : practiceCourses(entry).filter((x) => !known.has(x.id));
  const used = sum(courses.map((x) => entry.weaponProgress[x.weapon] ?? 0));
  const remaining = entry.studiedDays - used;
  const error =
    remaining < 0
      ? `На оружейную практику записано ${used} дн. из ${entry.studiedDays}. Исправьте распределение дней.`
      : "";
  if (!error) {
    for (const { weapon, days } of courses) {
      const progress = entry.weaponProgress[weapon];
      if (progress === undefined) continue;
      const stage = progress >= days ? 1 : progress >= days / 2 ? 0 : -1;
      training[weapon] = stage;
      modifiers[weapon] = Math.max(modifiers[weapon] ?? -1, stage);
      if (stage === 1) known.add("weapon:" + weapon);
    }
  }
  return {
    error,
    courses: courses.map(({ id, name, weapon }) => ({
      id,
      name,
      weapon,
      max: Math.max(0, remaining + (entry.weaponProgress[weapon] ?? 0)),
    })),
  };
}

const clampStage = (stage: number) =>
  Math.max(-1, Math.min(1, Math.round(stage)));

/**
 * Explicit stage recorded for a weapon course wins. Otherwise the stage is
 * derived from the recorded days and credits: half of the full course gives 0,
 * less gives −1. Campaign records imported from the generator store the net
 * assigned term; older campaign records store the full term.
 */
function derivedStage(entry: Study, mode: Character["mode"] = "campaign") {
  if (entry.stage !== undefined) return clampStage(entry.stage);
  const credit = entry.creditDays;
  const assigned = entry.assignedDays;
  const full =
    mode === "campaign" && entry.initial
      ? assigned + credit
      : assigned > 0
        ? assigned
        : credit;
  if (full <= 0) return -1;
  const progress = Math.min(entry.studiedDays, assigned || entry.studiedDays);
  return progress + Math.min(credit, full) >= full / 2 ? 0 : -1;
}

/** A record is mastered by its completed flag; an explicit partial stage keeps it unfinished. */
function recordComplete(entry: Study, assignedDays = entry.assignedDays) {
  if (entry.stage !== undefined) return entry.stage >= 1;
  return entry.completed || assignedDays === 0;
}

// Сохраняем лучшую запись целиком, без сложения двух сроков.
export function normalizeThrowingCourses(c: Character) {
  for (const weapon of ["dagger", "spear", "handaxe", "javelin"]) {
    const legacy = "weapon:throw-" + weapon;
    if (!c.education.some((x) => !x.custom && x.courseId === legacy)) continue;
    const id = "weapon:" + weapon;
    const rows = c.education.filter(
      (x) => !x.custom && (x.courseId === id || x.courseId === legacy),
    );
    const rank = (x: Study) =>
      x.stage ?? (x.completed ? 1 : derivedStage(x, c.mode));
    const best = rows.reduce((a, b) =>
      rank(b) > rank(a) ||
      (rank(b) === rank(a) && b.studiedDays > a.studiedDays)
        ? b
        : a,
    );
    // Смена программы не должна завершить старый черновик за счёт льготы Егеря.
    if (best.courseId === legacy && c.mode === "creation" && !best.completed) {
      if (best.assignedDays > 0)
        best.agreedDays ??= best.assignedDays + best.creditDays;
      if (best.studiedDays === best.assignedDays)
        best.stage ??= derivedStage(best, c.mode);
    }
    best.courseId = id;
    c.education = c.education.filter((x) => !rows.includes(x) || x === best);
  }
}

export function educationTopicError(courseId: string, topic: string) {
  if (courseNeedsTopic(courseId) && !topic.trim())
    return "Укажите тему, язык, область или специальность курса.";
  if (
    courseId === "engineer" &&
    !validEngineerTopics.includes(normalized(topic))
  )
    return "Выберите инженерную область: гражданская, военная, морская гражданская или морская военная.";
  if (
    courseId === "soldier-bow" &&
    !["shortbow", "longbow", "compositebow"].includes(topic || "shortbow")
  )
    return "Выберите вид лука из программы Лучника.";
  return "";
}

/** Sheet derivation treats a completed record as authoritative and never checks order. */
function campaignTopicBlocked(entry: Study) {
  return !!educationTopicError(entry.courseId, entry.topic);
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
  practice: ReturnType<typeof applyPractice>;
}
function initialKnown(c: Character) {
  const known = new Set<string>([
    topicKey("language", "Общий"),
    topicKey("language", c.identity.nativeLanguage),
  ]);
  for (const language of c.languages) {
    if (language.spoken || language.literate)
      known.add(topicKey("language", language.name));
    if (language.literate) known.add(topicKey("literacy", language.name));
  }
  return known;
}

export function educationResult(c: Character) {
  const known = initialKnown(c);
  const weaponModifiers: Record<string, number> = {};
  const entries: EducationEntry[] = [];
  for (const entry of c.education) {
    const grants: string[] = [],
      training: Record<string, number> = {};
    const course = resolveCourse(entry),
      plan = planCourse(c, entry, known);
    const assigned =
      c.mode === "creation" && entry.initial ? plan.days : entry.assignedDays;
    const complete =
      recordComplete(entry, assigned) ||
      (c.mode === "creation" &&
        entry.initial &&
        entry.stage === undefined &&
        course.category !== "Магия" &&
        entry.studiedDays === assigned);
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
      const mod = complete
        ? 1
        : entry.stage !== undefined
          ? clampStage(entry.stage)
          : progressSame >= denom / 2
            ? 0
            : -1;
      training[course.weapon] = mod;
      weaponModifiers[course.weapon] = Math.max(
        weaponModifiers[course.weapon] ?? -1,
        mod,
      );
    }
    if (entry.courseId === "unarmed")
      training.unarmed = weaponModifiers.unarmed = complete
        ? 1
        : entry.stage !== undefined
          ? clampStage(entry.stage)
          : progress >= assigned / 2
            ? 0
            : -1;
    const practice = applyPractice(
      entry,
      complete,
      known,
      training,
      weaponModifiers,
    );
    if (practice.error)
      issues.push({
        code: "weapon_progress_exceeded",
        message: practice.error,
      });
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
      practice,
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
export interface CampaignEducationEntry {
  entry: Study;
  course: Course;
  complete: boolean;
  grants: string[];
  ownKey: string;
  stage: number | null;
  weaponModifiers: Record<string, number>;
  practice: ReturnType<typeof applyPractice>;
}
export interface CampaignEducation {
  known: Set<string>;
  weaponModifiers: Record<string, number>;
  entries: CampaignEducationEntry[];
}
/**
 * Lightweight sheet view of education. It never selects course terms or checks
 * the order of initial courses; it derives what the character actually knows
 * and the recorded weapon stage from stored records only.
 */
export function campaignEducation(c: Character): CampaignEducation {
  const known = initialKnown(c);
  const weaponModifiers: Record<string, number> = {};
  const entries: CampaignEducationEntry[] = [];
  for (const entry of c.education) {
    const course = resolveCourse(entry);
    const complete = recordComplete(entry, entry.assignedDays);
    const grants: string[] = [];
    const training: Record<string, number> = {};
    if (complete && !campaignTopicBlocked(entry))
      for (const grant of grantsFor(entry, c.identity.nativeLanguage)) {
        known.add(grant);
        grants.push(grant);
        if (grant.startsWith("weapon:")) training[grant.slice(7)] = 1;
      }
    let stage: number | null = null;
    if (course.weapon) {
      stage = complete ? 1 : derivedStage(entry, c.mode);
      training[course.weapon] = stage;
      weaponModifiers[course.weapon] = Math.max(
        weaponModifiers[course.weapon] ?? -1,
        stage,
      );
      if (stage === 1) known.add("weapon:" + course.weapon);
    }
    if (entry.courseId === "unarmed") {
      stage = complete ? 1 : derivedStage(entry, c.mode);
      training.unarmed = stage;
      weaponModifiers.unarmed = Math.max(
        weaponModifiers.unarmed ?? -1,
        stage,
      );
      if (stage === 1) known.add("unarmed");
    }
    const practice = applyPractice(
      entry,
      complete,
      known,
      training,
      weaponModifiers,
    );
    entries.push({
      entry,
      course,
      complete,
      grants,
      ownKey: studyKey(entry.courseId, entry.topic),
      stage,
      weaponModifiers: training,
      practice,
    });
  }
  for (const key of known)
    if (key.startsWith("weapon:")) weaponModifiers[key.slice(7)] = 1;
  return { known, weaponModifiers, entries };
}
export function recordKey(courseId: string, topic: string) {
  return courseNeedsTopic(courseId)
    ? topicKey(courseId, topic)
    : courseId;
}
export function hasEducationRecord(
  c: Character,
  courseId: string,
  topic = "",
  exceptId = "",
) {
  const key = recordKey(courseId, topic);
  return c.education.some(
    (x) =>
      x.id !== exceptId &&
      !x.courseId.startsWith("custom:") &&
      recordKey(x.courseId, x.topic) === key,
  );
}
function baseRecord(
  courseId: string,
  topic: string,
  custom?: Course,
): Study {
  return {
    id: newId(),
    courseId,
    custom,
    topic,
    initial: false,
    initialDays: null,
    completed: true,
    assignedDays: 0,
    studiedDays: 0,
    creditDays: 0,
    agreedDays: null,
    reason: "",
    requirementsConfirmed: false,
    familiar: false,
    mentor: "",
    method: custom?.method ?? courseById[courseId]?.method ?? "Запись результата",
    notes: "",
    tuitionBronze: 0,
    weaponProgress: {},
    breaks: [],
    extraLanguage: "",
  };
}
/** Record a mastered known course, or a chosen partial weapon stage. */
export function addEducationRecord(
  c: Character,
  courseId: string,
  topic = "",
  stage?: number,
) {
  const course = courseById[courseId];
  if (!course) throw new Error("Неизвестный курс: " + courseId);
  const topicError = educationTopicError(courseId, topic);
  if (topicError) throw new Error(topicError);
  if (courseId === "sorcery" && permanentScores(c).mind < 10)
    throw new Error("Для первого освоения искусства требуется Ум 10 или выше.");
  if (hasEducationRecord(c, courseId, topic))
    throw new Error("Такая запись уже есть: " + course.name + ".");
  const entry = baseRecord(courseId, topic);
  if (
    stage !== undefined &&
    (course.weapon || courseId === "unarmed")
  ) {
    const value = clampStage(stage);
    entry.stage = value;
    entry.completed = value >= 1;
  }
  c.education.push(entry);
  return entry;
}
/** Record a custom skill by its name only. */
export function addCustomEducationRecord(c: Character, name: string) {
  const clean = name.trim();
  if (!clean) throw new Error("Укажите название записи.");
  const key = normalized(clean);
  if (
    c.education.some((x) => {
      if (x.custom) return normalized(x.custom.name) === key;
      const course = courseById[x.courseId];
      return !!course && normalized(course.name) === key;
    })
  )
    throw new Error("Такая запись уже есть: " + clean + ".");
  const definition: Course = {
    id: "custom:" + newId(),
    name: clean,
    days: 0,
    intellectual: false,
    method: "Запись результата",
    requirements: "",
    body: "",
    line: 0,
    category: "Своя запись",
  };
  const entry = baseRecord(definition.id, "", definition);
  c.education.push(entry);
  return entry;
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
/** Starts the sorcery apprenticeship as an unfinished magical study. */
export function startSorceryStudy(c: Character) {
  if (
    c.education.some((x) => x.courseId === "sorcery") ||
    c.magic.arts.some((x) => x.id === "sorcery")
  )
    return null;
  if (permanentScores(c).mind < 10)
    throw new Error("Для первого освоения искусства требуется Ум 10 или выше.");
  const entry = makeStudy(c, "sorcery", c.identity.nativeLanguage);
  c.education.push(entry);
  return entry;
}
/**
 * Mark a recorded study as mastered by a table decision. Ordinary records need
 * no day counter or confirmation; magical courses keep their Mind rule.
 */
export function completeStudy(c: Character, id: string) {
  const entry = c.education.find((x) => x.id === id);
  if (!entry) return;
  if (
    (entry.courseId === "sorcery" || entry.courseId.startsWith("formula:")) &&
    permanentScores(c).mind < 10
  )
    throw new Error("Магическое обучение при Уме ниже 10 прерывается.");
  if (entry.initial && entry.initialDays === null)
    entry.initialDays = entry.studiedDays;
  entry.completed = true;
  if (entry.stage !== undefined) entry.stage = 1;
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
  // Keep the player's spelling of a recorded language instead of the normalized key.
  for (const entry of c.education) {
    if (!recordComplete(entry) || !entry.topic.trim()) continue;
    if (entry.courseId === "language") set(entry.topic, true, false);
    if (entry.courseId === "literacy") set(entry.topic, true, true);
  }
  for (const key of campaignEducation(c).known) {
    if (key.startsWith("language:")) set(key.slice(9), true, false);
    if (key.startsWith("literacy:")) set(key.slice(9), true, true);
  }
  return [...map.values()];
}
