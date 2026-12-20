import { type Item, type Character } from "../../model/character";
import {
  ammunitionType,
  canEquip,
  isAccessible,
  itemDefinition,
} from "../../engine/equipment";

export const burdenName = (rank: number, name: string) =>
  rank ? name : "Не обременён";
/**
 * XVIII-09: один результат Нагрузки человека для строки носильщика, сводки,
 * переноса и магазина. Неизвестная Вместимость не показывает «0/0».
 */
export const porterLoadText = (x: {
  load: number;
  capacity: number;
  capacityKnown: boolean;
  rank: number;
  encumbranceName: string;
}) =>
  `Нагрузка ${x.load}` +
  (x.capacityKnown ? `/${x.capacity}` : "") +
  (x.capacityKnown && x.rank > 0 ? ` · ${x.encumbranceName}` : "");
export const inventoryLocations = (c: Character) => [
  { value: "self", label: "При себе" },
  { value: "stashed", label: "Хранилище" },
  ...c.companions.map((x) => ({
    value: x.id,
    label: x.name + (isAccessible(c, x.id) ? "" : " · вне отряда"),
  })),
];
export const inventorySections = [
  { id: "worn", name: "Надето" },
  { id: "weapons", name: "Вооружение" },
  { id: "self", name: "При себе" },
  { id: "materials", name: "Природные материалы" },
  { id: "supplies", name: "Расходные материалы" },
];
export const inventoryGroupFor = (item: Item) =>
  item.location !== "self"
    ? item.location
    : ["weapon", "shield"].includes(itemDefinition(item).category)
      ? "weapons"
      : item.equipped && canEquip(item)
        ? "worn"
        : itemDefinition(item).category === "natural-material"
          ? "materials"
          : ammunitionType(item) ||
              ["provisions"].includes(itemDefinition(item).category) ||
              ["waterskin", "torches", "oil"].includes(itemDefinition(item).id)
            ? "supplies"
            : "self";
