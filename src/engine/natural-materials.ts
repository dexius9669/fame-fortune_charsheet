import { naturalMaterialById, type Gear, type NaturalMaterial } from "../data";
import {
  magicProperties,
  makeRecord,
  newId,
  traits,
  type Character,
  type Item,
  type Trait,
} from "../model/character";

export const naturalMaterialCatalogPrefix = "natural:";
export const naturalMaterialCatalogId = (id: string) =>
  naturalMaterialCatalogPrefix + id;

export const naturalMaterialCategories: Record<
  NaturalMaterial["category"],
  string
> = {
  plant: "Растения и травы",
  animal: "Животные материалы",
  mineral: "Камни и минералы",
};

export const rosaModes = [
  { value: "", label: "Пассивное свойство не включено" },
  {
    value: "light-fruit",
    label: "Светлый плод: +20% к Силе и Здоровью",
  },
  {
    value: "dark-fruit",
    label: "Тёмный плод: +20% к Уму и Проницательности",
  },
] as const;

/** Descriptive helper only: outcomes and rolls always stay manual. */
export const naturalMaterialPassives: Record<
  string,
  { summary: string; modes?: readonly { value: string; label: string }[] }
> = {
  беитириус: {
    summary: "+3 к спасброскам против магического электричества; бурю записывают вручную.",
  },
  "белый-кремень": {
    summary:
      "Невосприимчивость к сверхъестественному прикосновению астральных трупов и эдимму и к одержимости ими (не общая защита от похищения души).",
  },
  бирюза: {
    summary: "Невосприимчивость к Чарам «Ненависть» и «Злоба».",
  },
  лазурит: {
    summary: "Подавляет Безумие и проклятия, меняющие душевное состояние.",
  },
  "лисья-шкура": {
    summary: "+2 к спасброскам против Очарования, Телепатии и мысленных ударов; слова недоступны, пока повязка на носителе.",
  },
  "лунная-роза": {
    summary: "Явно выбранный плод даёт временную прибавку к Чертам; остальные части и исходы — вручную.",
    modes: rosaModes,
  },
  портулак: {
    summary: "+2 к спасброскам против Очарования, Телепатии, мысленных ударов и Безумия на 24 часа.",
  },
  "пух-птенца-рух": {
    summary: "Невосприимчивость к страху и его последствиям; остальное — вручную.",
  },
  рябина: {
    summary: "Ягоды: +1 к спасброскам против враждебной магии на 48 часов.",
  },
  "сердце-чибиса": {
    summary: "Невосприимчивость к магической потере памяти.",
  },
  "шкура-беитира": {
    summary:
      "До пробуждения +1, после пробуждения +3 к спасброскам против магического жара и холода (при явно включённом свойстве).",
  },
};

export function naturalMaterialPassiveInfo(id: string) {
  return naturalMaterialPassives[id];
}

export function naturalMaterialOf(item: Item): NaturalMaterial | undefined {
  const id =
    item.naturalMaterialId ||
    (item.catalogId.startsWith(naturalMaterialCatalogPrefix)
      ? item.catalogId.slice(naturalMaterialCatalogPrefix.length)
      : "");
  return id && Object.hasOwn(naturalMaterialById, id)
    ? naturalMaterialById[id]
    : undefined;
}

export function isNaturalMaterialItem(item: Item) {
  return !!naturalMaterialOf(item);
}

const gemstoneLoadIds = new Set([
  "бирюза",
  "лазурит",
  "белый-кремень",
  "беитириус",
]);
export function naturalMaterialGear(material: NaturalMaterial): Gear {
  // Ordinary gemstones: each started 12 occupy one load item; large stones
  // use the explicit per-row load override. Other materials need assessment.
  const gemstone = gemstoneLoadIds.has(material.id);
  return {
    id: naturalMaterialCatalogId(material.id),
    name: material.name,
    category: "natural-material",
    priceBronze: null,
    packSize: gemstone ? 12 : 1,
    load: gemstone ? 1 : null,
    // Ordinary gemstones of one carrier share one started-12 group.
    loadGroup: gemstone ? `${naturalMaterialCatalogPrefix}gemstones` : "",
    line: material.line,
    body: material.body,
  };
}

export function makeNaturalMaterialItem(
  materialId: string,
  quantity = 1,
  awakened = false,
): Item {
  const material = naturalMaterialById[materialId];
  if (!material) throw new Error("Природный материал отсутствует в каталоге.");
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000)
    throw new Error("Укажите целое количество доз от 1 до 10 000.");
  return {
    id: newId(),
    catalogId: naturalMaterialCatalogId(material.id),
    name: material.name,
    quantity,
    location: "self",
    equipped: false,
    primary: false,
    hands: "one",
    status: "owned",
    paidBronze: 0,
    purchasePacks: 0,
    containerId: "",
    full: false,
    loadOverride: null,
    magic: magicProperties(),
    notes: "",
    sharedWith: [],
    naturalMaterialId: material.id,
    naturalAwakened: material.awakeningRequired ? !!awakened : false,
    naturalActive: false,
    naturalMode: "",
  };
}

export function naturalMaterialAwakened(item: Item) {
  const material = naturalMaterialOf(item);
  if (!material) return false;
  return !material.awakeningRequired || item.naturalAwakened === true;
}

/** Passive benefits exist only when the Player explicitly enabled them. */
/** Fox pelt headband forbids speech, Songs and word-requiring Charms. */
export function naturalMaterialBlocksSpeech(c: Character) {
  return c.items.some(
    (item) =>
      naturalMaterialEffectActive(item) &&
      naturalMaterialOf(item)?.id === "лисья-шкура",
  );
}

export function naturalMaterialEffectActive(item: Item) {
  const material = naturalMaterialOf(item);
  if (
    !material ||
    item.status !== "owned" ||
    item.quantity <= 0 ||
    item.location !== "self"
  )
    return false;
  if (material.id === "шкура-беитира")
    return item.naturalActive === true || item.equipped;
  if (!naturalMaterialAwakened(item)) return false;
  if (material.id === "лунная-роза")
    return item.naturalMode === "light-fruit" || item.naturalMode === "dark-fruit";
  return item.naturalActive === true;
}

function materialItem(c: Character, id: string) {
  const item = c.items.find((x) => x.id === id);
  if (!item) throw new Error("Предмет отсутствует.");
  const material = naturalMaterialOf(item);
  if (!material) throw new Error("Это не природный магический материал.");
  return { item, material };
}

export function setNaturalMaterialAwakened(
  c: Character,
  id: string,
  value: boolean,
) {
  const { item, material } = materialItem(c, id);
  if (!material.awakeningRequired)
    throw new Error("Этот материал не требует пробуждения.");
  item.naturalAwakened = value;
  if (!value) item.naturalActive = false;
}

export function setNaturalMaterialActive(
  c: Character,
  id: string,
  value: boolean,
) {
  const { item, material } = materialItem(c, id);
  if (
    value &&
    material.awakeningRequired &&
    !naturalMaterialAwakened(item) &&
    material.id !== "шкура-беитира"
  )
    throw new Error("Сначала отметьте пробуждение материала.");
  if (material.id === "лунная-роза")
    throw new Error("Для Лунной розы выберите явный режим плода.");
  if (value && !naturalMaterialPassives[material.id])
    throw new Error("У этого материала нет пассивного свойства.");
  item.naturalActive = value;
}

export function setNaturalMaterialMode(c: Character, id: string, mode: string) {
  const { item, material } = materialItem(c, id);
  if (material.id !== "лунная-роза")
    throw new Error("Режим предусмотрен только для Лунной розы.");
  if (!rosaModes.some((x) => x.value === mode))
    throw new Error("Выберите допустимый режим Лунной розы.");
  item.naturalMode = mode;
}

/** Record a manual use/outcome without rolling dice or mutating traits. */
export function recordNaturalMaterialOutcome(
  c: Character,
  id: string,
  action: string,
  result: string,
) {
  const { item, material } = materialItem(c, id);
  if (!action.trim() && !result.trim())
    throw new Error("Опишите применение материала или его исход.");
  const record = makeRecord(
    "material",
    material.name + (action.trim() ? " · " + action.trim() : ""),
  );
  record.description =
    "Природный магический материал: " +
    material.name +
    (item.quantity ? ` (доз: ${item.quantity}).` : ".");
  record.result = result.trim();
  record.status = "Записано";
  c.records.push(record);
  return record.id;
}

export function naturalMaterialSavingEffect(
  c: Character,
  context: string,
): { bonus: number; immune: boolean; sources: string[] } {
  let bonus = 0,
    immune = false;
  const sources = new Set<string>();
  for (const item of c.items) {
    const material = naturalMaterialOf(item);
    if (
      !material ||
      item.status !== "owned" ||
      item.quantity <= 0 ||
      item.location !== "self"
    )
      continue;
    if (material.id === "шкура-беитира") {
      if (item.naturalActive !== true && !item.equipped) continue;
      if (context === "weather") {
        bonus = Math.max(bonus, naturalMaterialAwakened(item) ? 3 : 1);
        sources.add(material.name);
      }
      continue;
    }
    if (!naturalMaterialEffectActive(item)) continue;
    const id = material.id;
    if (id === "беитириус" && context === "lightning") {
      bonus = Math.max(bonus, 3);
      sources.add(material.name);
    } else if (id === "лисья-шкура" && context === "enchantment") {
      bonus = Math.max(bonus, 2);
      sources.add(material.name);
    } else if (
      id === "портулак" &&
      ["enchantment", "madness"].includes(context)
    ) {
      bonus = Math.max(bonus, 2);
      sources.add(material.name);
    } else if (id === "рябина" && context === "magic") {
      bonus = Math.max(bonus, 1);
      sources.add(material.name);
    } else if (id === "белый-кремень" && context === "possession") {
      immune = true;
      sources.add(material.name);
    } else if (id === "бирюза" && context === "hatred") {
      immune = true;
      sources.add(material.name);
    } else if (id === "лазурит" && ["madness", "hatred"].includes(context)) {
      immune = true;
      sources.add(material.name);
    } else if (id === "сердце-чибиса" && context === "memory") {
      immune = true;
      sources.add(material.name);
    } else if (id === "пух-птенца-рух" && context === "fear") {
      immune = true;
      sources.add(material.name);
    }
  }
  return { bonus, immune, sources: [...sources] };
}
export function activeNaturalMaterialEffects(c: Character) {
  return c.items.flatMap((item) => {
    if (!naturalMaterialEffectActive(item)) return [];
    const material = naturalMaterialOf(item)!;
    const passive = naturalMaterialPassiveInfo(material.id);
    if (!passive) return [];
    const modeLabel = passive.modes?.find(
      (x) => x.value === item.naturalMode,
    )?.label;
    return [
      {
        id: item.id,
        materialId: material.id,
        name: material.name,
        summary: modeLabel ?? passive.summary,
      },
    ];
  });
}

export function naturalMaterialTraitModifiers(
  c: Character,
  permanent: Record<Trait, number>,
): Record<Trait, number> {
  const result = Object.fromEntries(traits.map((t) => [t, 0])) as Record<
    Trait,
    number
  >;
  for (const item of c.items) {
    if (!naturalMaterialEffectActive(item)) continue;
    if (naturalMaterialOf(item)!.id !== "лунная-роза") continue;
    const affected: Trait[] =
      item.naturalMode === "light-fruit"
        ? ["strength", "health"]
        : item.naturalMode === "dark-fruit"
          ? ["mind", "insight"]
          : [];
    for (const trait of affected)
      result[trait] = Math.max(
        result[trait],
        Math.ceil(permanent[trait] * 0.2),
      );
  }
  return result;
}
