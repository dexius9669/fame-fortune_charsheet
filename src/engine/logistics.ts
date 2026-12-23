import { type Character, type Item } from "../model/character";
import { inventoryLoad, encumbrance, movement } from "./equipment/load";
import {
  itemDefinition,
  owned,
  isAccessible,
  waterDailySupplies,
  waterskinCapacity,
  ammunitionType,
  containerType,
  containerCount,
  containerCapacity,
  isFeedStock,
} from "./equipment/items";
import { sum } from "./core";

/** XVIII-09: человек — любая запись спутника, кроме животного и транспорта. */
export function personCarrier(kind: string) {
  return kind !== "animal" && kind !== "transport";
}
export function carrierLoads(c: Character) {
  const loads = c.companions.map((carrier) => {
    const cargo = inventoryLoad(c, carrier.id);
    const capacityKnown = carrier.capacity > 0;
    if (personCarrier(carrier.kind)) {
      // XVIII-09: у человека считается только его груз, доли и монеты.
      // Сохранённые признаки всадника, пассажиров и доспеха не применяются,
      // а неизвестная Вместимость не даёт выдуманной степени ограничения.
      const load = cargo.load;
      const state = capacityKnown
        ? encumbrance(load, carrier.capacity)
        : { name: "Обычное", rank: 0, factor: 1 };
      return {
        ...carrier,
        load,
        unknown: cargo.unknown,
        riderLoad: 0,
        encumbranceName: state.name,
        rank: state.rank,
        factor: state.factor,
        actualSpeed: 0,
        actualRoundSpeed: 0,
        run: null,
        present: (carrier.presence ?? "party") === "party",
        unsafe: false,
        capacityKnown,
      };
    }
    const rider = carrier.rider ? 10 + inventoryLoad(c, "self", true).load : 0;
    const load =
      cargo.load +
      rider +
      carrier.passengers * 10 +
      (carrier.armorLoad ?? 0);
    const state = encumbrance(load, carrier.capacity);
    return {
      ...carrier,
      load,
      unknown: cargo.unknown,
      riderLoad: rider,
      encumbranceName: state.name,
      rank: state.rank,
      factor: state.factor,
      actualSpeed:
        (carrier.presence ?? "party") !== "party"
          ? 0
          : carrier.speed * state.factor,
      actualRoundSpeed: carrier.roundSpeed * state.factor,
      run: state.rank >= 2 ? null : carrier.roundSpeed * 2 * state.factor,
      present: (carrier.presence ?? "party") === "party",
      unsafe: carrier.kind === "transport" && load > carrier.capacity,
      capacityKnown,
    };
  });
  for (const transport of loads.filter((x) => x.kind === "transport")) {
    const definition = c.items.find(
      (x) => x.carrierIds?.includes(transport.id) || x.id === transport.id,
    );
    const kind = definition ? itemDefinition(definition).id : "";
    if (kind === "boat") {
      transport.actualSpeed = transport.present
        ? (transport.upstream ? 2 : transport.speed) * transport.factor
        : 0;
      continue;
    }
    const allowed =
      kind === "cart"
        ? ["mule", "draft-horse", "warhorse"]
        : kind === "wagon"
          ? ["draft-horse", "warhorse"]
          : null;
    const draft = loads.filter(
      (x) =>
        x.kind === "animal" &&
        x.present &&
        !x.rider &&
        x.draftFor === transport.id &&
        (!allowed ||
          c.items.some(
            (i) =>
              (i.carrierIds?.includes(x.id) || i.id === x.id) &&
              allowed.includes(itemDefinition(i).id),
          )),
    );
    const invalid =
      (kind === "cart" && draft.length !== 1) ||
      (kind === "wagon" && (draft.length < 1 || draft.length > 2));
    transport.actualSpeed =
      !draft.length || invalid
        ? 0
        : Math.min(transport.actualSpeed, ...draft.map((x) => x.actualSpeed));
    transport.actualRoundSpeed =
      !draft.length || invalid
        ? 0
        : Math.min(
            transport.actualRoundSpeed,
            ...draft.map((x) => x.actualRoundSpeed),
          );
  }
  return loads;
}
export function logistics(c: Character) {
  const available = owned(c).filter((x) => isAccessible(c, x.location));
  const food = sum(
    available
      .filter((x) => itemDefinition(x).loadGroup === "rations")
      .map((x) => x.quantity),
  );
  const water = sum(
    available
      .filter((x) => itemDefinition(x).id === "waterskin")
      .map((x) => x.quantity * waterDailySupplies(x)),
  );
  const animals = c.companions.filter(
    (x) => x.kind === "animal" && isAccessible(c, x.id),
  );
  // XVIII: «не менее половины» удваивает сроки ухудшения, но не суточные
  // потребности. Коэффициенты foodFactor/waterFactor читает только fatigueState.
  // Норма «ничего» намеренно считается по той же базовой потребности отряда:
  // лист показывает физический остаток и базовую норму, а сроки лишения и
  // наступление Усталости по выбранной норме считает fatigueState.
  const personalFood = 1,
    personalWater = 1;
  const consumers = [
    {
      id: "self",
      name: c.identity.name || "Персонаж",
      foodRate: personalFood,
      waterRate: personalWater,
      foodDays: Math.floor(food / personalFood),
    },
  ];
  for (const animal of animals) {
    // A feed item carries one consumer; the same units are never counted twice.
    const feed = sum(
      available
        .filter((x) => x.feedFor === animal.id && isFeedStock(x))
        .map((x) => x.quantity),
    );
    consumers.push({
      id: animal.id,
      name: animal.name,
      foodRate: animal.feed,
      waterRate: animal.water,
      foodDays: animal.feed ? Math.floor(feed / animal.feed) : 0,
    });
  }
  const waterRate = sum(consumers.map((x) => x.waterRate));
  return {
    food,
    water,
    waterRate,
    waterDays: Math.floor(water / waterRate),
    consumers,
    available,
  };
}
export function logisticsWarnings(c: Character) {
  return logisticsRecommendations(c).map((x) => x.text);
}
export function partyMovement(c: Character) {
  // Люди не ограничивают скорость отряда и не дают транспортных запретов.
  const loads = carrierLoads(c).filter(
    (x) => x.present && !personCarrier(x.kind),
  );
  const riding = loads.find((x) => x.rider);
  const speeds = [riding ? riding.actualSpeed : movement(c).day];
  const restrictions: string[] = [];
  for (const carrier of loads) {
    let speed = carrier.actualSpeed;
    if (carrier.kind === "transport") {
      const item = c.items.find((x) => x.carrierIds?.includes(carrier.id));
      if (itemDefinitionSafe(item)?.id === "boat") {
        if (carrier.upstream)
          speed = 2 * carrier.factor;
        restrictions.push("Лодке нужен водный маршрут.");
      } else {
        const draft = loads.filter((x) => x.draftFor === carrier.id);
        if (!draft.length) {
          speed = 0;
          restrictions.push(`${carrier.name}: не указана упряжка.`);
        } else speed = Math.min(speed, ...draft.map((x) => x.actualSpeed));
        restrictions.push("Транспорту нужен проходимый путь.");
      }
      if (carrier.unsafe)
        restrictions.push(`${carrier.name}: превышена безопасная вместимость.`);
    }
    speeds.push(speed);
  }
  return { day: Math.min(...speeds), restrictions: [...new Set(restrictions)] };
}
function itemDefinitionSafe(item?: Item) {
  return item ? itemDefinition(item) : undefined;
}

export interface Recommendation {
  id: string;
  context: string;
  text: string;
}
export function logisticsRecommendations(c: Character): Recommendation[] {
  const out: Recommendation[] = [],
    items = owned(c),
    available = items.filter((x) => isAccessible(c, x.location)),
    l = logistics(c);
  const add = (id: string, text: string, context = "travel") =>
    out.push({ id, text, context });
  const has = (id: string) =>
    available.some((x) => itemDefinition(x).id === id);
  const absent = (id: string) =>
    items.some(
      (x) => itemDefinition(x).id === id && !isAccessible(c, x.location),
    );
  if (!has("torches") && !has("lantern"))
    add(
      "light",
      absent("torches") || absent("lantern")
        ? "Источники света находятся у отсутствующего носильщика."
        : "Нет источника света: предусмотрите факел или фонарь.",
    );
  if (has("lantern") && !has("oil"))
    add("oil", "Для фонаря нужен доступный запас масла.");
  const skins = available.filter((x) => itemDefinition(x).id === "waterskin"),
    capacity = sum(skins.map((x) => x.quantity * waterskinCapacity(x)));
  if (!capacity)
    add("water", "Нет доступных бурдюков: предусмотрите запас воды.");
  else if (!l.water) add("water", "Бурдюки пусты: наполните их перед дорогой.");
  else if (l.water < l.waterRate)
    add(
      "water",
      capacity < l.waterRate
        ? "Вместимость бурдюков меньше суточной потребности отряда."
        : "Запас воды не покрывает суточную потребность отряда: наполните бурдюки.",
    );
  if (!l.food)
    add(
      "food",
      items.some((x) => itemDefinition(x).loadGroup === "rations")
        ? "Запас еды находится у отсутствующего носильщика."
        : "Нет еды: возьмите с собой рационы.",
    );
  for (const kind of ["arrows", "bolts"]) {
    const weapon = available.some((x) =>
      kind === "bolts"
        ? itemDefinition(x).training === "crossbow"
        : /bow$/.test(itemDefinition(x).training ?? "") &&
          itemDefinition(x).training !== "crossbow",
    );
    const ammo = available.filter((x) => ammunitionType(x) === kind),
      self = ammo.filter((x) => x.location === "self"),
      boxes = available.filter((x) => containerType(x) === kind);
    if (weapon && !ammo.length)
      add(
        "ammo:" + kind,
        `Нет доступных ${kind === "arrows" ? "стрел" : "болтов"}${items.some((x) => ammunitionType(x) === kind) ? ": запас у отсутствующего носильщика" : ""}.`,
      );
    else if (weapon && ammo.length && !self.length)
      add(
        "combat:" + kind,
        "Боеприпасы есть в экспедиции; перед схваткой переложите их к Персонажу.",
        "combat",
      );
    if (ammo.length && !boxes.length)
      add(
        "container:" + kind,
        kind === "arrows"
          ? "Стрелы есть, но нет колчана."
          : "Болты есть, но нет чехла.",
      );
    if (
      boxes.some(
        (x) =>
          x.location === "self" &&
          containerCount(c, x.id) < containerCapacity(x),
      ) &&
      self.some((x) => !x.containerId)
    )
      add(
        "refill:" + kind,
        kind === "arrows"
          ? "В колчане есть место: пополните его из запасных стрел."
          : "В чехле есть место: пополните его из запасных болтов.",
        "combat",
      );
  }
  for (const a of l.consumers.slice(1))
    if (!a.foodDays)
      add(
        "feed:" + a.id,
        `${a.name}: нет суточного запаса корма. Выпас определяет Рефери.`,
      );
  for (const t of carrierLoads(c).filter(
    (x) => x.kind === "transport" && x.present,
  )) {
    const item = c.items.find(
      (x) => x.carrierIds?.includes(t.id) || x.id === t.id,
    );
    const kind = item ? itemDefinition(item).id : "";
    if (kind !== "boat" && t.actualSpeed === 0)
      add(
        "harness:" + t.id,
        `${t.name}: не назначена совместимая доступная упряжка.`,
      );
  }
  const personal = movement(c);
  if (personal.rank)
    add(
      "burden:self",
      personal.speedLimit.cause === "armor"
        ? "Персонаж обременён из-за доспеха: скорость не выше половины."
        : personal.rank === 2
          ? "Персонаж перегружен: перераспределите груз."
          : "Персонаж обременён: можно перераспределить груз.",
    );
  for (const a of carrierLoads(c))
    if (a.unsafe || a.rank)
      add(
        "burden:" + a.id,
        `${a.name}: ${a.unsafe ? "превышена безопасная вместимость транспорта" : a.encumbranceName}.`,
      );
  return out;
}
