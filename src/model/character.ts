import { preparationStates, preparationReasons } from "./preparation";
import { z } from "zod";

export const traits = [
  "strength",
  "dexterity",
  "health",
  "mind",
  "insight",
  "courage",
  "appearance",
] as const;
export const creationStages = [
  "traits",
  "origin",
  "education",
  "equipment",
  "review",
] as const;
export type CreationStage = (typeof creationStages)[number];
export type Trait = (typeof traits)[number];
export const traitNames: Record<Trait, string> = {
  strength: "Сила",
  dexterity: "Ловкость",
  health: "Здоровье",
  mind: "Ум",
  insight: "Проницательность",
  courage: "Храбрость",
  appearance: "Внешность",
};
export const physicalTraits = ["strength", "dexterity", "health"] as const;
export type Dice = [number, number];
export type Origin = "poor" | "common" | "wealthy" | "noble";
export const origins: Record<Origin, { name: string; months: number }> = {
  poor: { name: "Бедное", months: 48 },
  common: { name: "Простонародное", months: 60 },
  wealthy: { name: "Состоятельное", months: 84 },
  noble: { name: "Знатное", months: 108 },
};
const finite = z.number().finite();
const nonnegative = finite.nonnegative();
const integer = nonnegative.int().max(1000000000);
const string = z.string().max(250000);
const dictionary = z.object(
  Object.fromEntries(traits.map((t) => [t, finite])) as Record<
    Trait,
    typeof finite
  >,
);
const dice = z.tuple([
  z.number().int().min(1).max(6),
  z.number().int().min(1).max(6),
]);
const gearSchema = z
  .object({
    id: string,
    name: string,
    category: string,
    priceBronze: integer.nullable(),
    packSize: finite.positive(),
    load: nonnegative.nullable(),
    loadGroup: string,
    line: integer,
    body: string,
    grade: nonnegative.optional(),
    defense: finite.optional(),
    training: string.optional(),
    ranges: z.array(nonnegative).nullable().optional(),
    twoHanded: z.boolean().optional(),
    ranged: z.boolean().optional(),
    piercing: z.boolean().optional(),
    rate: string.optional(),
    availability: z
      .enum(["common", "uncommon", "rare", "very-rare", "unavailable"])
      .optional(),
    heavyVsArmor: z.literal("superheavy").optional(),
    heavyWhenTwoHands: z.boolean().optional(),
    capacity: nonnegative.optional(),
    speed: nonnegative.optional(),
    feed: nonnegative.optional(),
    water: nonnegative.optional(),
    armorLoad: nonnegative.optional(),
    loadText: string.optional(),
  })
  .passthrough();
const courseSchema = z
  .object({
    id: string,
    name: string,
    days: nonnegative,
    intellectual: z.boolean(),
    method: string,
    requirements: string,
    body: string,
    line: integer,
    category: string,
    weapon: string.optional(),
  })
  .passthrough();
const coinSchema = z
  .object({ gold: integer, silver: integer, bronze: integer })
  .passthrough();
export type Coins = z.infer<typeof coinSchema>;
export const magicPropertiesSchema = z
  .object({
    enchanted: z.boolean().default(false),
    B: finite.default(0),
    M: finite.default(0),
    attack: finite.default(0),
    defense: finite.default(0),
    save: finite.default(0),
    grantsDefense: z.boolean().default(false),
    intelligence: integer.default(0),
    gift: string.default(""),
    giftPower: integer.default(0),
    material: string.default(""),
    affiliation: string.default(""),
    ban: string.default(""),
    will: finite.default(0),
    owner: string.default(""),
    purpose: string.default(""),
    notes: string.default(""),
    poolKind: z
      .enum(["none", "fixed", "half", "fifth", "tenth", "lotus"])
      .default("none"),
    poolFixed: nonnegative.default(0),
    poolUsed: nonnegative.default(0),
    usesMax: integer.default(0),
    usesLeft: integer.default(0),
    absorbs: nonnegative.default(3),
    formulaIds: z.array(string).default([]),
    formulaModes: z.record(nonnegative).default({}),
    activeMode: string.default(""),
    remainingRounds: nonnegative.default(0),
    effectId: string.default(""),
    useKind: z
      .enum([
        "passive",
        "support",
        "potion",
        "scroll",
        "talisman",
        "renewable",
        "ward",
      ])
      .default("passive"),
    lastUsedHour: nonnegative.nullable().default(null),
    profitHistory: z
      .array(z.object({ hour: nonnegative, silver: nonnegative }))
      .optional(),
    resistanceHistory: z
      .array(
        z.object({
          target: string,
          property: string,
          untilHour: nonnegative.nullable(),
          result: string,
        }),
      )
      .optional(),
    profilePending: z.boolean().default(false),
    dedicationTarget: z.string().optional(),
    household: z.string().optional(),
    householdWater: z.boolean().optional(),
  })
  .passthrough();
export type MagicProperties = z.infer<typeof magicPropertiesSchema>;
export const itemSchema = z
  .object({
    id: string,
    catalogId: string,
    custom: gearSchema.optional(),
    name: string,
    quantity: nonnegative,
    location: string,
    equipped: z.boolean(),
    primary: z.boolean(),
    hands: z.enum(["one", "two"]).default("one"),
    status: z.enum(["owned", "used", "lost", "given", "destroyed"]),
    paidBronze: integer,
    purchasePacks: nonnegative,
    carrierIds: z.array(string).optional(),
    purchaseId: string.optional(),
    purchaseAltered: z.boolean().optional(),
    containerId: string.optional(),
    waterLevel: z.number().min(0).max(1).optional(),
    naturalMaterialId: string.optional(),
    naturalAwakened: z.boolean().optional(),
    naturalActive: z.boolean().optional(),
    naturalMode: string.optional(),
    feedFor: string.optional(),
    full: z.boolean(),
    loadOverride: nonnegative.nullable(),
    magic: magicPropertiesSchema,
    notes: string,
    sharedWith: z.array(string).default([]),
  })
  .passthrough();
export type Item = z.infer<typeof itemSchema>;
export const studySchema = z
  .object({
    id: string,
    courseId: string,
    custom: courseSchema.optional(),
    topic: string,
    initial: z.boolean(),
    initialDays: nonnegative.nullable().default(null),
    completed: z.boolean(),
    assignedDays: nonnegative,
    studiedDays: nonnegative,
    creditDays: nonnegative,
    agreedDays: nonnegative.nullable(),
    reason: string,
    requirementsConfirmed: z.boolean(),
    mentor: string,
    method: string,
    notes: string,
    tuitionBronze: integer,
    weaponProgress: z.record(nonnegative),
    breaks: z.array(
      z.object({ start: nonnegative, days: nonnegative, loss: nonnegative }),
    ),
    extraLanguage: string.default(""),
  })
  .passthrough();
export type Study = z.infer<typeof studySchema>;
const recordSchema = z
  .object({
    id: string,
    kind: string,
    name: string,
    description: string,
    status: string,
    obligations: string,
    reward: string,
    result: string,
    at: string,
  })
  .passthrough();
export type NoteRecord = z.infer<typeof recordSchema>;
const companionSchema = z
  .object({
    id: string,
    name: string,
    kind: string,
    capacity: nonnegative,
    speed: nonnegative,
    roundSpeed: nonnegative,
    feed: nonnegative,
    water: nonnegative,
    presence: z.enum(["party", "camp", "away"]).optional(),
    assignment: z.enum(["pack", "mount", "draft"]).optional(),
    draftFor: string.optional(),
    armorLoad: nonnegative.optional(),
    upstream: z.boolean().optional(),
    rider: z.boolean(),
    passengers: nonnegative,
    coins: coinSchema,
    notes: string,
  })
  .passthrough();
export type Companion = z.infer<typeof companionSchema>;
export const characterSchema = z
  .object({
    schemaVersion: z.literal(3),
    rulesVersion: string,
    id: string.min(1),
    createdAt: string,
    updatedAt: string,
    revision: integer,
    mode: z.enum(["creation", "campaign"]),
    step: integer.max(5),
    creationStage: z.enum(creationStages),
    identity: z
      .object({
        name: string,
        player: string,
        people: string,
        community: string,
        originPlace: string,
        description: string,
        personality: string,
        background: string,
        weakness: string,
        notes: string,
        nativeLanguage: string,
      })
      .passthrough(),
    generation: z
      .object({
        traitRolls: z.record(dice),
        originRoll: dice.nullable(),
        ageRoll: dice.nullable(),
        capitalRoll: dice.nullable(),
        baseAge: nonnegative,
        doubled: z.boolean(),
        origin: z.enum(["poor", "common", "wealthy", "noble"]),
        manual: z.boolean(),
        ageChoiceMade: z.boolean().default(false),
        educationApproved: z.boolean().default(false),
        manualReason: string,
        unavailableDays: nonnegative,
        strengthTraining: z
          .object({
            levels: nonnegative.int().max(12).default(0),
            days: nonnegative.default(0),
            /** Fixed at finishCreation; later trait changes never rewrite history. */
            startStrength: finite.optional(),
          })
          .passthrough()
          .optional(),
        inheritance: z
          .object({
            itemIds: z.array(string).default([]),
            checked: z.boolean(),
            age: nonnegative,
            rolls: z.array(z.object({ label: string, dice: z.array(integer) })),
            received: z.boolean(),
            category: integer.nullable(),
            owner: string,
            circumstances: string,
            pending: string,
            resolution: string,
          })
          .passthrough(),
      })
      .passthrough(),
    age: nonnegative,
    traits: z
      .object({
        base: dictionary,
        permanent: dictionary,
        temporary: dictionary,
        ageLoss: dictionary,
      })
      .passthrough(),
    vitals: z
      .object({
        initialWoundLimit: nonnegative.nullable(),
        naturalRaised: z.boolean(),
        woundAdjustment: finite,
        wounds: nonnegative,
        fatigue: z.enum(["rested", "tired", "exhausted"]),
        fatigueReason: string,
        foodLackHours: nonnegative,
        waterLackHours: nonnegative,
        foodRate: z.enum(["full", "half", "none"]),
        waterRate: z.enum(["full", "half", "none"]),
        foodDamageApplied: nonnegative,
        waterDamageApplied: nonnegative,
        foodFactor: z.number().min(1).max(2).default(1),
        waterFactor: z.number().min(1).max(2).default(1),
        lifeSaviorTriggered: z.boolean(),
        dead: z.boolean(),
        effortKind: z.enum(["heavy", "combat"]).default("heavy"),
        effortElapsed: nonnegative.default(0),
        conditions: z.array(
          z
            .object({
              id: string,
              name: string,
              kind: string,
              notes: string,
              action: finite,
              physical: finite,
              ranged: finite,
              defense: finite,
              speed: nonnegative.max(1),
              blocksMagic: z.boolean(),
              active: z.boolean(),
            })
            .passthrough(),
        ),
      })
      .passthrough(),
    education: z.array(studySchema).max(5000),
    languages: z
      .array(
        z.object({
          name: string,
          spoken: z.boolean(),
          literate: z.boolean(),
          reason: string,
        }),
      )
      .max(5000),
    money: coinSchema,
    moneyLocation: string,
    coinPiles: z
      .array(z.object({ id: string, location: string, coins: coinSchema }))
      .optional(),
    items: z.array(itemSchema).max(10000),
    combat: z
      .object({
        activeWeaponId: string.optional(),
        weaponModes: z.record(z.enum(["melee", "throw"])).optional(),
        weaponRanges: z.record(z.enum(["close", "medium", "far"])).optional(),
        attackerHasMagic: z.boolean().optional(),
        inEncounter: z.boolean().optional(),
        closedHelmet: z.boolean(),
        knockedDown: z.boolean(),
        blind: z.boolean(),
        paralyzed: z.boolean(),
      })
      .passthrough(),
    magic: z
      .object({
        arts: z.array(
          z.object({
            id: z.enum(["sorcery", "fae"]),
            initialLimit: nonnegative,
            acquiredMind: finite,
            at: string,
          }),
        ),
        path: z.enum(["undecided", "independent", "light", "dark"]),
        additional: z.enum(["", "light", "dark"]),
        tradition: string,
        access: z.enum(["ordinary", "raised", "druid"]),
        faeLanguage: string,
        mentor: string,
        prerequisitesConfirmed: z.boolean(),
        known: z.array(string),
        strain: nonnegative,
        increases: z.array(
          z.object({
            id: string,
            amount: nonnegative,
            effective: z.boolean(),
            reason: string,
            at: string,
          }),
        ),
        adjustment: finite,
        timeHours: nonnegative,
        lastRestHour: nonnegative.nullable(),
        preparation: z
          .object({
            formulaId: string,
            baseCost: nonnegative,
            actualCost: nonnegative,
            ownCost: nonnegative,
            saveModifier: finite.default(0),
            rounds: nonnegative,
            remaining: nonnegative,
            target: string,
            // Retained only as historical input from the old preparation format.
            status: string.optional(),
            state: z.enum(preparationStates).optional(),
            reason: z.enum(preparationReasons).optional(),
            reasonText: string.optional(),
            itemId: string.optional(),
            property: string.optional(),
            effectCreated: z.boolean().optional(),
            applicationTarget: string.optional(),
            application: z.enum(["combat", "sails"]).optional(),
            carrierId: string.optional(),
            completedHour: nonnegative.optional(),
            timingVersion: z.literal(1).optional(),
            reviewRequired: z.boolean().optional(),
            restoreEffectId: string.optional(),
            targetCount: integer.min(1).optional(),
            /** Concrete "Оживление мёртвых" records selected for subjugation. */
            animationIds: z.array(string).optional(),
            kind: z
              .enum([
                "formula",
                "scroll",
                "talisman",
                "renewable",
                "restoration",
              ])
              .default("formula"),
          })
          .passthrough()
          .nullable(),
        effects: z.array(
          z
            .object({
              id: string,
              name: string,
              formulaId: string,
              baseCost: nonnegative,
              nextDueHour: nonnegative,
              active: z.boolean(),
              notes: string,
              durationKind: z
                .enum([
                  "rounds",
                  "minutes",
                  "hours",
                  "days",
                  "encounter",
                  "concentration",
                  "condition",
                  "permanent",
                  "instant",
                ])
                .optional(),
              remaining: nonnegative.optional(),
              target: string.optional(),
              sourceItemId: string.optional(),
              property: string.optional(),
              status: z
                .enum([
                  "pending",
                  "active",
                  "ended",
                  "resisted",
                  "suspended",
                  "due",
                ])
                .optional(),
              result: string.optional(),
              contact: z.boolean().optional(),
              maintenancePerRound: nonnegative.optional(),
              canEnd: z.boolean().optional(),
              timingVersion: z.literal(1).optional(),
              carrierId: string.optional(),
              onsetHour: nonnegative.optional(),
              application: z.enum(["combat", "sails"]).optional(),
              maintenance: z
                .object({
                  cost: nonnegative,
                  intervalHours: finite.positive(),
                  failure: z.enum(["end", "suspend"]),
                  choice: z.enum(["ask", "continue", "stop"]),
                  pending: z.boolean().optional(),
                  supportId: string.optional(),
                  order: finite.optional(),
                })
                .optional(),
              linkState: z.enum(["active", "suspended", "broken"]).optional(),
              resistance: z
                .object({
                  intervalHours: finite.positive(),
                  nextDueHour: nonnegative,
                  failures: integer,
                  permanentAfter: integer,
                  permanent: z.boolean(),
                  pending: z.boolean().optional(),
                })
                .optional(),
              reviewRequired: z.array(string).optional(),
              /** Legacy single animation link; new records use undeadTargets. */
              animationEffectId: string.optional(),
              /** Each controlled undead keeps its own animation link and payment due. */
              undeadTargets: z
                .array(
                  z.object({
                    id: string,
                    animationEffectId: string.optional(),
                    nextDueHour: nonnegative,
                  }),
                )
                .optional(),
              /** Number of undead under one "Управление мёртвыми" effect. */
              targetCount: integer.min(1).optional(),
              legacyTiming: z.record(z.unknown()).optional(),
            })
            .passthrough(),
        ),
        methods: z.array(recordSchema),
        enchantments: z.array(
          z.object({
            id: string,
            name: string,
            kind: string,
            cost: nonnegative,
            completionDay: nonnegative,
            active: z.boolean(),
            notes: string,
            pattern: string,
          }),
        ),
        animalPatron: z
          .object({
            species: string.default(""),
            active: z.boolean().default(false),
            activity: string.default(""),
            obligations: string.default(""),
            abilities: string.default(""),
            call: string.default(""),
            loss: string.default(""),
            notes: string.default(""),
            /** Explicit Referee exception allowing a patron without sorcery. */
            refereeException: string.default(""),
          })
          .passthrough()
          .optional(),
      })
      .passthrough(),
    companions: z.array(companionSchema).max(5000),
    records: z.array(recordSchema).max(10000),
    rulings: z.array(
      z.object({ id: string, field: string, reason: string, at: string }),
    ),
  })
  .passthrough();
export type Character = z.infer<typeof characterSchema>;

export function newId(): string {
  return crypto.randomUUID();
}
export function blankTraits(value = 0): Record<Trait, number> {
  return Object.fromEntries(traits.map((t) => [t, value])) as Record<
    Trait,
    number
  >;
}
export function magicProperties(): MagicProperties {
  return magicPropertiesSchema.parse({});
}
export function createCharacter(manual = false): Character {
  const at = new Date().toISOString();
  return {
    schemaVersion: 3,
    rulesVersion: "3.3.22",
    id: newId(),
    createdAt: at,
    updatedAt: at,
    revision: 0,
    mode: manual ? "campaign" : "creation",
    step: 0,
    creationStage: "traits",
    identity: {
      name: "",
      player: "",
      people: "Человек",
      community: "",
      originPlace: "",
      description: "",
      personality: "",
      background: "",
      weakness: "",
      notes: "",
      nativeLanguage: "Общий",
    },
    generation: {
      traitRolls: {},
      originRoll: null,
      ageRoll: null,
      capitalRoll: null,
      baseAge: 20,
      doubled: false,
      origin: "poor",
      manual,
      ageChoiceMade: false,
      educationApproved: false,
      manualReason: manual ? "Перенос существующего персонажа" : "",
      unavailableDays: 0,
      strengthTraining: { levels: 0, days: 0 },
      inheritance: {
        itemIds: [],
        checked: false,
        age: 0,
        rolls: [],
        received: false,
        category: null,
        owner: "",
        circumstances: "",
        pending: "",
        resolution: "",
      },
    },
    age: 20,
    traits: {
      base: blankTraits(7),
      permanent: blankTraits(),
      temporary: blankTraits(),
      ageLoss: blankTraits(),
    },
    vitals: {
      initialWoundLimit: manual ? 3 : null,
      naturalRaised: false,
      woundAdjustment: 0,
      wounds: 0,
      fatigue: "rested",
      fatigueReason: "",
      foodLackHours: 0,
      waterLackHours: 0,
      foodRate: "full",
      waterRate: "full",
      foodDamageApplied: 0,
      waterDamageApplied: 0,
      foodFactor: 1,
      waterFactor: 1,
      lifeSaviorTriggered: false,
      dead: false,
      effortKind: "heavy",
      effortElapsed: 0,
      conditions: [],
    },
    education: [],
    languages: [],
    money: { gold: 0, silver: 0, bronze: 0 },
    moneyLocation: "self",
    items: [],
    combat: {
      inEncounter: false,
      closedHelmet: false,
      knockedDown: false,
      blind: false,
      paralyzed: false,
    },
    magic: {
      arts: [],
      path: "undecided",
      additional: "",
      tradition: "",
      access: "ordinary",
      faeLanguage: "",
      mentor: "",
      prerequisitesConfirmed: false,
      known: [],
      strain: 0,
      increases: [],
      adjustment: 0,
      timeHours: 0,
      lastRestHour: null,
      preparation: null,
      effects: [],
      methods: [],
      enchantments: [],
      animalPatron: {
        species: "",
        active: false,
        activity: "",
        obligations: "",
        abilities: "",
        call: "",
        loss: "",
        notes: "",
        refereeException: "",
      },
    },
    companions: [],
    records: [],
    rulings: [],
  };
}
export function makeRecord(kind: string, name = ""): NoteRecord {
  return {
    id: newId(),
    kind,
    name,
    description: "",
    status: "В работе",
    obligations: "",
    reward: "",
    result: "",
    at: new Date().toISOString(),
  };
}
export function recordRuling(c: Character, field: string, reason: string) {
  if (!reason.trim()) throw new Error("Укажите причину решения Рефери.");
  c.rulings.push({ id: newId(), field, reason, at: new Date().toISOString() });
}
