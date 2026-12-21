import raw from "./catalogs.json" with { type: "json" };

export type SpellGroup =
  | "common"
  | "special"
  | "light"
  | "dark"
  | "song"
  | "rune";
export type Availability =
  | "common"
  | "uncommon"
  | "rare"
  | "very-rare"
  | "unavailable";
export interface Spell {
  id: string;
  name: string;
  group: SpellGroup;
  order: number;
  line: number;
  modes: { cost: number; rounds: number; save: number | null }[];
  distance: string;
  duration: string;
  body: string;
}
export interface Gear {
  [key: string]: unknown;
  id: string;
  name: string;
  category: string;
  priceBronze: number | null;
  packSize: number;
  load: number | null;
  /** Table dash: one item is free; each started pair occupies one load item. */
  loadDash?: boolean;
  loadGroup: string;
  line: number;
  body: string;
  grade?: number;
  defense?: number;
  training?: string;
  ranges?: number[] | null;
  twoHanded?: boolean;
  ranged?: boolean;
  piercing?: boolean;
  rate?: string;
  availability?: Availability;
  heavyVsArmor?: "superheavy";
  heavyWhenTwoHands?: boolean;
  capacity?: number;
  speed?: number;
  feed?: number;
  water?: number;
  armorLoad?: number;
  loadText?: string;
}
export interface Course {
  [key: string]: unknown;
  id: string;
  name: string;
  days: number;
  intellectual: boolean;
  method: string;
  requirements: string;
  body: string;
  line: number;
  category: string;
  weapon?: string;
}
export interface NaturalMaterial {
  id: string;
  name: string;
  category: "plant" | "animal" | "mineral";
  availability: {
    unawakened: string;
    awakened: string;
  } | null;
  awakeningRequired: boolean;
  body: string;
  line: number;
}
export interface MagicDefinition {
  id: string;
  name: string;
  category: string;
  body: string;
  line: number;
}
export interface Tradition {
  id: string;
  name: string;
  songs: string;
  runes: string;
  body: string;
  line: number;
}
export const catalogs = raw as unknown as {
  version: string;
  sourceHeader: string;
  sourceSha256: string;
  spells: Spell[];
  gear: Gear[];
  courses: Course[];
  magicItems: MagicDefinition[];
  inheritanceSwordBody: string;
  traditions: Tradition[];
  naturalMaterials: NaturalMaterial[];
};
export const gearById = Object.fromEntries(catalogs.gear.map((x) => [x.id, x]));
export const courseById = Object.fromEntries(
  catalogs.courses.map((x) => [x.id, x]),
);
export const spellById = Object.fromEntries(
  catalogs.spells.map((x) => [x.id, x]),
);
export const naturalMaterialById = Object.fromEntries(
  catalogs.naturalMaterials.map((x) => [x.id, x]),
);
export const groupNames: Record<SpellGroup, string> = {
  common: "Общие Чары",
  special: "Особые Чары",
  light: "Чары Света",
  dark: "Чары Тьмы",
  song: "Песни фэйри",
  rune: "Руны фэйри",
};
export const categoryNames: Record<string, string> = {
  weapon: "Оружие",
  armor: "Доспехи",
  shield: "Щиты",
  clothing: "Одежда",
  gear: "Снаряжение",
  provisions: "Припасы",
  service: "Услуги",
  tools: "Инструменты",
  animal: "Животные",
  transport: "Транспорт",
  "animal-armor": "Броня животных",
  amulet: "Амулеты",
  talisman: "Талисманы",
  "natural-material": "Природные материалы",
};
