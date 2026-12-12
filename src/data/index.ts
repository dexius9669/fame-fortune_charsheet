import raw from "./catalogs.json" with { type: "json" };

export type SpellGroup =
  | "common"
  | "special"
  | "light"
  | "dark"
  | "song"
  | "rune";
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
  capacity?: number;
  speed?: number;
  feed?: number;
  water?: number;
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
export interface RuleSection {
  id: string;
  title: string;
  depth: number;
  line: number;
  body: string;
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
};
export const gearById = Object.fromEntries(catalogs.gear.map((x) => [x.id, x]));
export const courseById = Object.fromEntries(
  catalogs.courses.map((x) => [x.id, x]),
);
export const spellById = Object.fromEntries(
  catalogs.spells.map((x) => [x.id, x]),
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
};
