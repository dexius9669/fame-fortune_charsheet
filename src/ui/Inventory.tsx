import { editInventoryItem, setItemStatus } from "../engine/equipment";
import { refusesVoluntaryRemoval } from "../engine/magic-items";
import { MagicItemCard } from "./MagicItems";
export { LoadSummary } from "./LoadSummary";
import {
  BulkTransfer,
  WaterControl,
  HarnessControl,
} from "./ExpeditionControls";
import {
  loadView,
  waterStock,
  assignHarness,
  harnessRule,
  companionAssignment,
  setCompanionAssignment,
  releaseHarness,
} from "../engine/expedition";
import { numberText } from "./text";
import { dailyRationText } from "./text";
import { dayText, waterskinText, roundText } from "./text";
import { ReceiveStockButton } from "./StockControls";
import { useState } from "react";
import { Shop } from "./Shop";
import { catalogs, categoryNames, type Gear } from "../data";
import { gearHelp } from "../presentation/gear";
import { newId, type Item, type Character } from "../model/character";
import { coinCount, formatMoney, moneyValue } from "../engine/core";
import {
  ammunitionType,
  canEquip,
  carrierLoads,
  containerCapacity,
  containerCount,
  containerType,
  consumeSupply,
  coinWallets,
  equip,
  fillContainer,
  inventoryLoad,
  inventoryGroups,
  inventoryName,
  isAccessible,
  isCarrierItem,
  itemDefinition,
  logistics,
  makeItem,
  makePrimary,
  mountCarrier,
  moveCoins,
  movement,
  owned,
  partyMovement,
  purchaseKey,
  removeCarrier,
  returnPurchase,
  sellItem,
  setWater,
  transferItem,
  transferStock,
  waterAmount,
} from "../engine/equipment";
import {
  Check,
  Field,
  Modal,
  Num,
  Rule,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import { coinText, count, hexText, itemText } from "./text";

const burdenName = (rank: number, name: string) =>
  rank ? name : "Не обременён";
export function LogisticsSummary({ c }: { c: Character }) {
  const l = logistics(c),
    pace = partyMovement(c);
  return (
    <details className="section logistics-summary">
      <summary>
        Припасы и путь · пища: {dayText(l.consumers[0].foodDays)} · вода отряда{" "}
        {dayText(l.waterDays)}
      </summary>
      <p>
        Доступно: {dailyRationText(l.food)} · {waterskinText(l.water)} воды.
        Общая потребность воды: {waterskinText(l.waterRate)} в сутки.
      </p>
      <div className="logistics-consumers">
        {l.consumers.map((x) => (
          <div key={x.id}>
            <b>{x.name}</b>
            <span>
              {x.id === "self"
                ? `${dailyRationText(x.foodRate)}`
                : `${count(x.foodRate, "предмет", "предмета", "предметов")} корма`}{" "}
              в сутки · запас на{" "}
              {count(x.foodDays, "полный день", "полных дня", "полных дней")}
            </span>
            <span>
              Вода: {count(x.waterRate, "бурдюк", "бурдюка", "бурдюков")} в
              сутки
            </span>
          </div>
        ))}
      </div>
      <p>
        Вода общая:{" "}
        {count(l.waterDays, "полный день", "полных дня", "полных дней")} для
        всего отряда. Для одного Персонажа:{" "}
        {dayText(Math.floor(l.water / c.vitals.waterFactor))}, если всю воду
        выделить ему. Запас не считается одновременно выделенным каждому
        потребителю.
      </p>
      <p>
        Скорость отряда: {hexText(pace.day)} в день на открытой местности.{" "}
        {pace.restrictions.join(" ")}
      </p>
      <p className="micro">
        Припасы в лагере и у отсутствующих носильщиков недоступны. Корм не
        заменяется человеческими рационами. Расход и игровое время отмечает
        Игрок; выпас, источники и проходимость определяет Рефери.
      </p>
    </details>
  );
}
export function Inventory(props: ScreenProps) {
  const { c, change } = props;
  const [batch, setBatch] = useState(false),
    [waterIds, setWaterIds] = useState<string[]>([]),
    [harness, setHarness] = useState("");
  const [openStock, setOpenStock] = useState<string[]>([]);
  const [stockLimits, setStockLimits] = useState<Record<string, number>>({});
  const [expanded, setExpanded] = useState(""),
    [custom, setCustom] = useState(false),
    [sale, setSale] = useState(""),
    [salePrice, setSalePrice] = useState(0),
    [moving, setMoving] = useState(""),
    [movingIds, setMovingIds] = useState<string[]>([]),
    [amount, setAmount] = useState(1),
    [removing, setRemoving] = useState(""),
    [cargoTarget, setCargoTarget] = useState("stashed"),
    [lostCargo, setLostCargo] = useState(false),
    [mount, setMount] = useState(""),
    [coinSource, setCoinSource] = useState("self"),
    [coinTarget, setCoinTarget] = useState(""),
    [coinMetal, setCoinMetal] = useState<"gold" | "silver" | "bronze">(
      "bronze",
    ),
    [coinQuantity, setCoinQuantity] = useState(1),
    [feed, setFeed] = useState(""),
    [feedQuantity, setFeedQuantity] = useState(1),
    [cargoOpen, setCargoOpen] = useState<string[]>([]);
  const [name, setName] = useState(""),
    [customCategory, setCustomCategory] = useState("gear"),
    [load, setLoad] = useState(1),
    [body, setBody] = useState("");
  const rows = c.items.filter(
      (x) =>
        !isCarrierItem(x) &&
        ((x.status === "owned" && x.quantity > 0) ||
          (x.status === "used" && x.quantity === 0 && !!ammunitionType(x))),
    ),
    loads = carrierLoads(c),
    quantityEditable = c.mode !== "creation";
  const carriers = [
    { value: "self", label: "При себе" },
    { value: "stashed", label: "Хранилище" },
    ...c.companions.map((x) => ({
      value: x.id,
      label: x.name + (isAccessible(c, x.id) ? "" : " · вне отряда"),
    })),
  ];
  const edit = (id: string, fn: (x: Item) => void) =>
    change((d) => editInventoryItem(d, id, fn));
  const startMove = (item: Item) => {
    setMoving(item.id);
    setMovingIds([item.id]);
    setAmount(item.quantity);
  };
  const mark = (item: Item, status: Item["status"]) => {
    const reason = refusesVoluntaryRemoval(c, item)
      ? (window.prompt(
          "Основание решения Рефери о фактической утрате или уничтожении:",
        ) ?? "")
      : "";
    change((d) => setItemStatus(d, item.id, status, reason));
  };
  // One normative load projection per carrier and render, shared by item/group rows.
  const loadProjections = new Map<string, ReturnType<typeof inventoryLoad>>();
  const viewLoad = (ids: string[]) => {
    const location = c.items.find((x) => x.id === ids[0])?.location ?? "self";
    if (!loadProjections.has(location))
      loadProjections.set(location, inventoryLoad(c, location));
    return loadView(c, ids, location, loadProjections.get(location));
  };
  const renderItem = (item: Item) => {
    const def = itemDefinition(item),
      displayName = inventoryName(item),
      ammo = ammunitionType(item),
      container = containerType(item),
      equipped = canEquip(item) && item.equipped && item.location === "self",
      water = def.id === "waterskin",
      active =
        c.combat.activeWeaponId === undefined
          ? item.primary
          : c.combat.activeWeaponId === item.id,
      details = viewLoad([item.id]);
    return (
      <article
        className="inventory-row"
        data-item={item.id}
        data-catalog={def.id}
        key={item.id}
      >
        <div className="inventory-item-main">
          <strong>{inventoryName(item)}</strong>
          {item.magic.enchanted && <span className="badge">Зачарован</span>}
          {(() => {
            const status: string[] = [];
            if (def.category === "weapon" && active && item.location === "self")
              status.push("В руке");
            if (equipped && def.category === "shield")
              status.push("Используется");
            if (water)
              status.push(
                waterAmount(item)
                  ? `${Math.round(waterAmount(item) * 100)}% воды`
                  : "Пуст",
              );
            if (container)
              status.push(
                `${containerCount(c, item.id)}/${containerCapacity(item)}`,
              );
            if (item.containerId) status.push("В ёмкости");
            return status.length ? (
              <span className="item-status">{status.join(" · ")}</span>
            ) : null;
          })()}
        </div>
        <div className="item-qty">
          {item.quantity} <small>шт.</small>
        </div>
        <div className="item-load">
          {details.unknown ? (
            <small className="load-note" title="Нагрузка не определена">
              —
            </small>
          ) : details.included ? (
            <small className="load-note">Вместе с ёмкостью</small>
          ) : details.shared ? (
            <small className="load-note">
              В общей группе: {details.groupLoad}
            </small>
          ) : (
            details.load
          )}
        </div>
        <div className="inventory-quick-actions">
          {water && (
            <button onClick={() => setWaterIds([item.id])}>Вода</button>
          )}
          {canEquip(item) &&
            def.category !== "weapon" &&
            item.location === "self" && (
              <button
                onClick={() => change((d) => equip(d, item.id, !equipped))}
              >
                {equipped ? "Снять" : "Надеть"}
              </button>
            )}
          {def.category === "weapon" && !ammo && item.location === "self" && (
            <button
              onClick={() =>
                item.primary
                  ? edit(item.id, (x) => {
                      x.primary = false;
                    })
                  : change((d) => makePrimary(d, item.id))
              }
            >
              {item.primary ? "Убрать из основных" : "Сделать основным"}
            </button>
          )}
          {ammo && quantityEditable && (
            <>
              <button
                className="qty-button"
                disabled={!isAccessible(c, item.location) || item.quantity <= 0}
                aria-label={`Израсходовать: ${displayName}`}
                onClick={() => change((d) => consumeSupply(d, item.id))}
              >
                −
              </button>
              <ReceiveStockButton c={c} change={change} id={item.id} />
            </>
          )}
          {container && (
            <button
              disabled={
                containerCount(c, item.id) >= containerCapacity(item) ||
                !owned(c).some(
                  (x) =>
                    ammunitionType(x) === container &&
                    x.location === "self" &&
                    !x.containerId,
                )
              }
              onClick={() => change((d) => fillContainer(d, item.id))}
            >
              Наполнить
            </button>
          )}
          {water && (
            <>
              {waterAmount(item) > 0 ? (
                <button
                  disabled={!isAccessible(c, item.location)}
                  onClick={() => change((d) => consumeSupply(d, item.id))}
                >
                  Выпить
                </button>
              ) : (
                <button onClick={() => change((d) => setWater(d, item.id, 1))}>
                  Наполнить
                </button>
              )}
            </>
          )}
          {quantityEditable &&
            !ammo &&
            !water &&
            !container &&
            (["torches", "ration", "ration-tinned", "oil"].includes(def.id) ||
              !!item.feedFor) && (
              <>
                <button
                  className="qty-button"
                  disabled={
                    !isAccessible(c, item.location) || item.quantity <= 0
                  }
                  aria-label={`Израсходовать: ${displayName}`}
                  onClick={() => change((d) => consumeSupply(d, item.id))}
                >
                  −
                </button>
                <ReceiveStockButton c={c} change={change} id={item.id} />
              </>
            )}
          <button
            disabled={item.quantity <= 0}
            aria-label={`Переложить: ${item.name}`}
            onClick={() => startMove(item)}
          >
            Переложить
          </button>
          <button
            className="icon-button"
            aria-label={`Подробнее: ${item.name}`}
            aria-expanded={expanded === item.id}
            onClick={() => setExpanded(expanded === item.id ? "" : item.id)}
          >
            ⋯
          </button>
        </div>
        {container && (
          <div className="container-contents">
            {renderStock(
              c.items.filter(
                (x) =>
                  x.containerId === item.id &&
                  ["owned", "used"].includes(x.status),
              ),
            )}
            {!containerCount(c, item.id) && (
              <small>Пусто · боеприпасы приобретаются отдельно</small>
            )}
            <details>
              <summary>Пополнить из другого доступного запаса</summary>
              {carriers
                .filter((x) => isAccessible(c, x.value) && x.value !== "self")
                .map((x) => {
                  const count = owned(c)
                    .filter(
                      (v) =>
                        v.location === x.value &&
                        !v.containerId &&
                        ammunitionType(v) === container,
                    )
                    .reduce((n, v) => n + v.quantity, 0);
                  return (
                    <button
                      key={x.value}
                      disabled={
                        !count ||
                        containerCount(c, item.id) >= containerCapacity(item)
                      }
                      onClick={() =>
                        change((d) => fillContainer(d, item.id, x.value))
                      }
                    >
                      {x.label}: {count}
                    </button>
                  );
                })}
              <p className="micro">
                Перекладывание требует подходящих обстоятельств и времени по
                решению Рефери.
              </p>
            </details>
          </div>
        )}
        {expanded === item.id && (
          <div className="row-detail">
            <div className="fields two">
              <Field
                label="Название предмета"
                value={item.name}
                onChange={(s) =>
                  edit(item.id, (x) => {
                    x.name = s;
                  })
                }
              />
              <Num
                label="Количество единиц"
                value={item.quantity}
                min={0}
                disabled={c.mode === "creation" && item.paidBronze > 0}
                onChange={(n) =>
                  edit(item.id, (x) => {
                    if (!Number.isSafeInteger(n) || n < 0)
                      throw new Error("Укажите целое количество.");
                    if (
                      container &&
                      containerCount(c, item.id) >
                        n * (container === "arrows" ? 20 : 30)
                    )
                      throw new Error("Сначала освободите ёмкость.");
                    if (item.containerId) {
                      const target = c.items.find(
                        (v) => v.id === item.containerId,
                      )!;
                      if (
                        containerCount(c, target.id) - item.quantity + n >
                        containerCapacity(target)
                      )
                        throw new Error("В ёмкости недостаточно места.");
                    }
                    if (x.purchasePacks > 0 && n !== x.quantity)
                      x.purchaseAltered = true;
                    x.quantity = n;
                    if (!n) {
                      x.status = "used";
                      x.equipped = false;
                      x.primary = false;
                    }
                  })
                }
              />
              <Select
                label="Местонахождение вещи"
                value={item.location}
                options={carriers}
                onChange={(s) =>
                  change((d) => transferItem(d, item.id, item.quantity, s))
                }
              />
              {def.id === "bastard" && (
                <Select
                  label="Хват оружия"
                  value={item.hands}
                  options={
                    def.twoHanded
                      ? [{ value: "two", label: "Две руки" }]
                      : def.id === "bastard"
                        ? [
                            { value: "one", label: "Одна рука" },
                            { value: "two", label: "Две руки" },
                          ]
                        : [{ value: "one", label: "Одна рука" }]
                  }
                  onChange={(s) =>
                    edit(item.id, (x) => {
                      x.hands = s as "one" | "two";
                    })
                  }
                />
              )}
              {water && (
                <Num
                  label="Наполненность одного бурдюка, %"
                  value={Math.round(waterAmount(item) * 100)}
                  min={0}
                  max={100}
                  onChange={(n) => change((d) => setWater(d, item.id, n / 100))}
                />
              )}
            </div>
            {c.mode === "creation" && item.paidBronze > 0 && (
              <p className="micro">
                Количество начальной покупки меняется в магазине: стоимость
                пересчитается. Здесь поле заблокировано.
              </p>
            )}
            {canEquip(item) && !item.magic.enchanted && (
              <Check
                label={
                  def.category === "weapon"
                    ? "Доступно для использования"
                    : "Экипирован / используется"
                }
                value={equipped}
                disabled={item.location !== "self"}
                onChange={(v) => change((d) => equip(d, item.id, v))}
              />
            )}
            {(c.mode === "campaign" || c.generation.manual) && (
              <Check
                label="Предмет зачарован"
                value={item.magic.enchanted}
                onChange={(v) =>
                  edit(item.id, (x) => {
                    x.magic.enchanted = v;
                  })
                }
              />
            )}
            {item.magic.enchanted && (
              <MagicItemCard
                {...props}
                item={item}
                edit={
                  <MagicItemEditor
                    item={item}
                    edit={(fn) => edit(item.id, fn)}
                  />
                }
              />
            )}
            {item.magic.profilePending && (
              <Select
                label="Конкретный профиль унаследованного клинка"
                value=""
                options={[
                  { value: "", label: "Определите с Рефери" },
                  ...catalogs.gear
                    .filter((x) =>
                      ["shortsword", "bastard", "greatsword"].includes(x.id),
                    )
                    .map((x) => ({ value: x.id, label: x.name })),
                ]}
                onChange={(s) =>
                  edit(item.id, (x) => {
                    if (s) {
                      x.catalogId = s;
                      x.custom = undefined;
                      x.magic.profilePending = false;
                      x.hands = s === "greatsword" ? "two" : "one";
                    }
                  })
                }
              />
            )}
            <details>
              <summary>Нагрузка и условия</summary>
              <p>
                {def.loadText ??
                  `Нагрузка за комплект: ${def.load ?? "по перевозке"}`}
              </p>
              <Check
                label="Нагрузка всей строки согласована с Рефери"
                value={item.loadOverride !== null}
                onChange={(v) =>
                  edit(item.id, (x) => {
                    x.loadOverride = v ? (def.load ?? 1) : null;
                  })
                }
              />
              {item.loadOverride !== null && (
                <Num
                  label="Нагрузка всей строки"
                  value={item.loadOverride}
                  min={0}
                  step="any"
                  onChange={(n) =>
                    edit(item.id, (x) => {
                      x.loadOverride = n;
                    })
                  }
                />
              )}
              <p className="micro">
                Совместная переноска: каждому доля с округлением вверх.
                Возможность и руки определяет Рефери.
              </p>
              {!item.containerId &&
                !container &&
                carriers
                  .filter(
                    (x) => x.value !== item.location && x.value !== "stashed",
                  )
                  .map((x) => (
                    <Check
                      key={x.value}
                      label={`Совместно несёт: ${x.label}`}
                      value={item.sharedWith.includes(x.value)}
                      onChange={(v) =>
                        edit(item.id, (y) => {
                          y.sharedWith = v
                            ? [...y.sharedWith, x.value]
                            : y.sharedWith.filter((z) => z !== x.value);
                        })
                      }
                    />
                  ))}
            </details>
            <Field
              label="Заметки о предмете и решениях Рефери"
              value={item.notes}
              multiline
              onChange={(s) =>
                edit(item.id, (x) => {
                  x.notes = s;
                })
              }
            />
            {!item.magic.enchanted && gearHelp(def) && (
              <Rule
                title="Свойства предмета"
                body={gearHelp(def)}
                line={def.line}
              />
            )}
            {item.paidBronze > 0 && (
              <p className="micro">
                Историческая оплата этой части: {formatMoney(item.paidBronze)}.
                Расход не уменьшает её. Отмена начальной покупки удаляет все её
                части.
              </p>
            )}
            <div className="toolbar">
              {c.mode === "creation" ? (
                <button
                  disabled={
                    !c.items.some(
                      (x) =>
                        purchaseKey(x) === purchaseKey(item) &&
                        x.paidBronze > 0,
                    )
                  }
                  onClick={() => change((d) => returnPurchase(d, item.id))}
                >
                  Отменить исходную покупку
                </button>
              ) : (
                <>
                  <button
                    onClick={() => {
                      setSale(item.id);
                      setSalePrice(0);
                    }}
                  >
                    Продать / передать
                  </button>
                  <button onClick={() => mark(item, "lost")}>
                    Отметить потерю
                  </button>
                  <button onClick={() => mark(item, "destroyed")}>
                    Уничтожен
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </article>
    );
  };
  const renderStock = (items: Item[]) =>
    inventoryGroups(items).map((group) => {
      if (group.length === 1) return renderItem(group[0]);
      const first = group[0],
        quantity = group.reduce((n, x) => n + x.quantity, 0),
        ids = group.map((x) => x.id),
        groupDefinition = itemDefinition(first),
        groupAmmo = ammunitionType(first),
        groupConsumable =
          ["torches", "ration", "ration-tinned", "oil"].includes(
            groupDefinition.id,
          ) || !!first.feedFor;
      const details = viewLoad(ids),
        water = groupDefinition.id === "waterskin",
        stock = water ? waterStock(c, ids) : null;
      return (
        <article
          className="inventory-row stock-group"
          key={first.id}
          data-stock={first.catalogId}
        >
          <div className="inventory-item-main">
            <strong>{inventoryName(first)}</strong>
            {stock && (
              <small>
                {waterskinText(stock.quantity)}: полных {stock.full}, частично
                наполненных {stock.partial}, пустых {stock.empty} · Запас воды:{" "}
                {numberText(stock.water)} дневной нормы человека
              </small>
            )}
          </div>
          <div className="item-qty">
            {quantity} <small>шт.</small>
          </div>
          <div className="item-load">
            {details.unknown ? (
              <small className="load-note" title="Нагрузка не определена">
                —
              </small>
            ) : details.shared ? (
              `В общей группе: ${details.groupLoad}`
            ) : (
              details.load
            )}
          </div>
          <div className="inventory-quick-actions">
            {water && <button onClick={() => setWaterIds(ids)}>Вода</button>}
            <button
              onClick={() => {
                setMoving(first.id);
                setMovingIds(ids);
                setAmount(quantity);
              }}
            >
              Переложить
            </button>
            {quantityEditable && (groupAmmo || groupConsumable) && (
              <>
                <button
                  className="qty-button"
                  disabled={
                    !isAccessible(c, first.location) || first.quantity <= 0
                  }
                  aria-label={`Израсходовать: ${inventoryName(first)}`}
                  onClick={() => change((d) => consumeSupply(d, first.id))}
                >
                  −
                </button>
                <ReceiveStockButton c={c} change={change} id={first.id} />
              </>
            )}
          </div>
          <details
            className="inventory-expand"
            onToggle={(event) => {
              const open = event.currentTarget.open;
              setOpenStock((current) =>
                open
                  ? [...new Set([...current, first.id])]
                  : current.filter((id) => id !== first.id),
              );
            }}
          >
            <summary>Части запаса и история · {group.length}</summary>
            {openStock.includes(first.id) && (
              <>
                {group.slice(0, stockLimits[first.id] ?? 100).map(renderItem)}
                {group.length > (stockLimits[first.id] ?? 100) && (
                  <button
                    onClick={() =>
                      setStockLimits((current) => ({
                        ...current,
                        [first.id]: (current[first.id] ?? 100) + 100,
                      }))
                    }
                  >
                    Показать ещё 100 предметов
                  </button>
                )}
              </>
            )}
          </details>
        </article>
      );
    });
  const groupFor = (item: Item) =>
    item.location !== "self"
      ? item.location
      : ["weapon", "shield"].includes(itemDefinition(item).category)
        ? "weapons"
        : item.equipped && canEquip(item)
          ? "worn"
          : ammunitionType(item) ||
              ["provisions"].includes(itemDefinition(item).category) ||
              ["waterskin", "torches", "oil"].includes(itemDefinition(item).id)
            ? "supplies"
            : "self";
  const groups = [
    { id: "worn", name: "Надето" },
    { id: "weapons", name: "Вооружение" },
    { id: "self", name: "При себе" },
    { id: "supplies", name: "Расходные материалы" },
  ];
  const movingItem = c.items.find((x) => x.id === moving),
    movingQuantity = c.items
      .filter((x) => movingIds.includes(x.id))
      .reduce((n, x) => n + x.quantity, 0),
    mountAnimal = loads.find((x) => x.id === mount);
  const mountPreview = mountAnimal
    ? (() => {
        const d = structuredClone(c);
        mountCarrier(d, mount, true);
        return carrierLoads(d).find((x) => x.id === mount)!;
      })()
    : undefined;
  return (
    <>
      <Shop {...props} />
      <LogisticsSummary c={c} />
      <details className="section details">
        <summary>
          Кошелёк · {formatMoney(moneyValue(c.money))} ·{" "}
          {coinText(coinCount(c.money))}
        </summary>
        <div className="fields three">
          {(
            [
              ["gold", "Золотые монеты"],
              ["silver", "Серебряные монеты"],
              ["bronze", "Бронзовые монеты"],
            ] as const
          ).map(([key, label]) => (
            <Num
              key={key}
              label={label}
              value={c.money[key]}
              min={0}
              disabled={c.mode === "creation" && !c.generation.manual}
              onChange={(n) =>
                change((d) => {
                  d.money[key] = n;
                })
              }
            />
          ))}
        </div>
        <Select
          label="Где находится кошелёк"
          value={c.moneyLocation}
          options={carriers}
          onChange={(s) =>
            change((d) => {
              d.moneyLocation = s;
            })
          }
        />
        <details>
          <summary>Переложить часть монет</summary>
          <div className="fields two">
            <Select
              label="Откуда взять монеты"
              value={coinSource}
              options={carriers.filter(
                (x) => coinWallets(c, x.value).length > 0,
              )}
              onChange={setCoinSource}
            />
            <Select
              label="Кому передать монеты"
              value={coinTarget}
              options={[
                { value: "", label: "Выберите носильщика" },
                ...carriers.filter((x) => x.value !== coinSource),
              ]}
              onChange={setCoinTarget}
            />
            <Select
              label="Металл монет"
              value={coinMetal}
              options={[
                { value: "gold", label: "Золото" },
                { value: "silver", label: "Серебро" },
                { value: "bronze", label: "Бронза" },
              ]}
              onChange={(s) => setCoinMetal(s as typeof coinMetal)}
            />
            <Num
              label="Количество передаваемых монет"
              value={coinQuantity}
              min={1}
              onChange={setCoinQuantity}
            />
          </div>
          <button
            disabled={!coinTarget}
            onClick={() =>
              change((d) =>
                moveCoins(d, coinSource, coinTarget, coinMetal, coinQuantity),
              )
            }
          >
            Переложить монеты
          </button>
        </details>
        {carriers.map((place) => (
          <p key={place.value}>
            {place.label}:{" "}
            {coinText(
              coinWallets(c, place.value).reduce((n, x) => n + coinCount(x), 0),
            )}{" "}
            ·{" "}
            {formatMoney(
              coinWallets(c, place.value).reduce(
                (n, x) => n + moneyValue(x),
                0,
              ),
            )}
          </p>
        ))}
        <p className="micro">
          200 полных или неполных монет = 1 Нагрузки. Монеты спутников
          учитываются в их грузе.
        </p>
      </details>
      <Section
        title="Имущество"
        aside={
          <div className="toolbar">
            <button onClick={() => setBatch(true)}>Выбрать несколько</button>
            <button onClick={() => setCustom(true)}>Свой предмет</button>
          </div>
        }
      >
        {!rows.length && (
          <p className="empty">
            Вещей пока нет. Приобретите их в магазине или внесите собственный
            предмет.
          </p>
        )}
        {groups.map((g) => {
          const items = rows.filter(
            (x) => !x.containerId && groupFor(x) === g.id,
          );
          return items.length ? (
            <section className="inventory-group" key={g.id}>
              <h3>{g.name}</h3>
              <div className="inventory-head" aria-hidden="true">
                <span>Предмет</span>
                <span>Кол-во</span>
                <span>Нагрузка</span>
                <span />
              </div>
              {renderStock(items)}
            </section>
          ) : null;
        })}
        <details>
          <summary>Израсходованное, потерянное и переданное</summary>
          {c.items
            .filter((x) => x.status !== "owned" && !isCarrierItem(x))
            .map((x) => (
              <p key={x.id}>
                {x.name}: {x.status} · осталось {x.quantity}{" "}
                <button
                  onClick={() =>
                    edit(x.id, (v) => {
                      v.status = "owned";
                      if (v.quantity === 0) v.quantity = 1;
                      v.containerId = "";
                    })
                  }
                >
                  Вернуть в имущество
                </button>
              </p>
            ))}
        </details>
      </Section>
      {loads.length > 0 && (
        <Section title="Животные и транспорт">
          {loads.map((x) => (
            <article key={x.id} className="carrier-card" data-carrier={x.id}>
              <div className="carrier-head">
                <h3>{x.name}</h3>
                <span className="status-badge">
                  {x.present
                    ? "В отряде"
                    : x.presence === "camp"
                      ? "В лагере"
                      : "Отсутствует"}
                  {" · "}
                  {x.rider
                    ? "всадник"
                    : companionAssignment(c, x.id) === "draft"
                      ? "в упряжке"
                      : "без всадника"}
                </span>
              </div>
              <p className="carrier-stats">
                <span>
                  Нагрузка{" "}
                  <b className="carrier-load">
                    {x.load}/{x.capacity}
                  </b>{" "}
                  · {burdenName(x.rank, x.encumbranceName)}
                </span>
                <span>
                  <b>{hexText(x.actualSpeed)}</b> в день
                </span>
                <span>
                  <b>{x.actualRoundSpeed} м</b> за раунд
                </span>
                <span>
                  Корм:{" "}
                  <b>
                    {count(
                      x.feed,
                      "единица Нагрузки",
                      "единицы Нагрузки",
                      "единиц Нагрузки",
                    )}
                  </b>{" "}
                  в сутки
                </span>
                <span>
                  Вода{" "}
                  <b>
                    {count(
                      x.water * c.vitals.waterFactor,
                      "бурдюк",
                      "бурдюка",
                      "бурдюков",
                    )}
                  </b>{" "}
                  в сутки
                </span>
                {x.rank >= 2 && <span>Бег невозможен</span>}
              </p>
              {x.kind === "transport" && (
                <p className="harness-state">
                  Упряжка:{" "}
                  {c.companions
                    .filter((a) => a.draftFor === x.id)
                    .map(
                      (a) =>
                        a.name +
                        (isAccessible(c, a.id) ? "" : " · отсутствует"),
                    )
                    .join(", ") ||
                    (harnessRule(c, x.id)?.max === 0
                      ? "не требуется"
                      : "Не назначена упряжка")}{" "}
                  · Пассажиров: {x.passengers + (x.rider ? 1 : 0)}
                </p>
              )}
              <div className="carrier-actions">
                {x.kind === "transport" && harnessRule(c, x.id)?.max !== 0 && (
                  <>
                    <button onClick={() => setHarness(x.id)}>
                      {c.companions.some((a) => a.draftFor === x.id)
                        ? "Изменить упряжку"
                        : "Запрячь"}
                    </button>
                    {c.companions.some((a) => a.draftFor === x.id) && (
                      <button
                        onClick={() =>
                          change((d) => assignHarness(d, x.id, []))
                        }
                      >
                        Распрячь
                      </button>
                    )}
                  </>
                )}
                <button
                  disabled={!x.present || !!x.draftFor}
                  onClick={() =>
                    x.rider
                      ? change((d) => mountCarrier(d, x.id, false))
                      : setMount(x.id)
                  }
                >
                  {x.rider
                    ? "Спешиться"
                    : x.kind === "transport"
                      ? "Сесть"
                      : "Сесть верхом"}
                </button>
                <button
                  onClick={() =>
                    change((d) => {
                      const a = d.companions.find((a) => a.id === x.id)!;
                      a.presence = x.present ? "camp" : "party";
                      if (a.presence !== "party") a.rider = false;
                    })
                  }
                >
                  {x.present ? "Оставить в лагере" : "Взять с собой"}
                </button>
                <button
                  aria-expanded={cargoOpen.includes(x.id)}
                  aria-controls={`cargo-${x.id}`}
                  onClick={() =>
                    setCargoOpen((open) =>
                      open.includes(x.id)
                        ? open.filter((id) => id !== x.id)
                        : [...open, x.id],
                    )
                  }
                >
                  Груз · {x.load}
                </button>
                <details className="action-menu">
                  <summary aria-label={`Дополнительные действия: ${x.name}`}>
                    Ещё
                  </summary>
                  <div className="action-menu-panel">
                    {x.kind === "animal" && (
                      <button
                        onClick={() => {
                          setFeed(x.id);
                          setFeedQuantity(1);
                        }}
                      >
                        Записать полученный корм
                      </button>
                    )}
                    <button
                      className="danger-button"
                      onClick={() => {
                        setRemoving(x.id);
                        setCargoTarget("stashed");
                        setLostCargo(false);
                        setSalePrice(0);
                      }}
                    >
                      Продать / удалить
                    </button>
                  </div>
                </details>
              </div>
              <details>
                <summary>Подробнее · состояние и параметры</summary>
                <div className="fields two">
                  <Field
                    label="Имя носильщика"
                    value={x.name}
                    onChange={(s) =>
                      change((d) => {
                        d.companions.find((a) => a.id === x.id)!.name = s;
                      })
                    }
                  />
                  <Select
                    label="Присутствие носильщика"
                    value={x.presence ?? "party"}
                    options={[
                      { value: "party", label: "Сопровождает" },
                      { value: "camp", label: "В лагере" },
                      { value: "away", label: "Отсутствует" },
                    ]}
                    onChange={(s) =>
                      change((d) => {
                        const a = d.companions.find((a) => a.id === x.id)!;
                        a.presence = s as "party" | "camp" | "away";
                        if (s !== "party") a.rider = false;
                      })
                    }
                  />
                  <Select
                    label="Назначение носильщика"
                    value={companionAssignment(c, x.id)}
                    options={[
                      { value: "pack", label: "Вьючное" },
                      { value: "mount", label: "Верховое" },
                      ...(x.draftFor
                        ? [{ value: "draft", label: "В упряжке" }]
                        : []),
                    ]}
                    onChange={(s) => {
                      if (s === "draft") return;
                      change((d) =>
                        setCompanionAssignment(d, x.id, s as "pack" | "mount"),
                      );
                    }}
                  />
                  {(
                    [
                      ["capacity", "Вместимость носильщика"],
                      ["speed", "Походная скорость, гексов в день"],
                      ["roundSpeed", "Скорость, метров в раунд"],
                      ["feed", "Корм, предметов в сутки"],
                      ["water", "Вода, бурдюков в сутки"],
                      ["passengers", "Дополнительные взрослые пассажиры"],
                    ] as const
                  ).map(([key, label]) => (
                    <Num
                      key={key}
                      label={label}
                      value={x[key]}
                      min={0}
                      step="any"
                      onChange={(n) =>
                        change((d) => {
                          d.companions.find((a) => a.id === x.id)![key] = n;
                        })
                      }
                    />
                  ))}
                  {x.kind === "animal" && (
                    <Select
                      label="Запряжено в транспорт"
                      value={x.draftFor ?? ""}
                      options={[
                        { value: "", label: "Не запряжено" },
                        ...c.companions
                          .filter(
                            (v) => v.kind === "transport" && v.id !== x.id,
                          )
                          .map((v) => ({ value: v.id, label: v.name })),
                      ]}
                      onChange={(s) =>
                        change((d) => {
                          const a = d.companions.find((a) => a.id === x.id)!;
                          if (a.draftFor) releaseHarness(d, a.id);
                          if (s)
                            assignHarness(d, s, [
                              ...d.companions
                                .filter((v) => v.draftFor === s)
                                .map((v) => v.id),
                              a.id,
                            ]);
                        })
                      }
                    />
                  )}
                  {x.kind === "transport" && (
                    <Check
                      label="Против течения (для лодки)"
                      value={!!x.upstream}
                      onChange={(v) =>
                        change((d) => {
                          d.companions.find((a) => a.id === x.id)!.upstream = v;
                        })
                      }
                    />
                  )}
                  {(["gold", "silver", "bronze"] as const).map((metal) => (
                    <Num
                      key={metal}
                      label={`${{ gold: "Золотые", silver: "Серебряные", bronze: "Бронзовые" }[metal]} монеты носильщика`}
                      value={x.coins[metal]}
                      min={0}
                      onChange={(n) =>
                        change((d) => {
                          d.companions.find((a) => a.id === x.id)!.coins[
                            metal
                          ] = n;
                        })
                      }
                    />
                  ))}
                </div>
                <Field
                  label="Состояние и заметки носильщика"
                  value={x.notes}
                  multiline
                  onChange={(s) =>
                    change((d) => {
                      d.companions.find((a) => a.id === x.id)!.notes = s;
                    })
                  }
                />
                <p>
                  Всадник со всем снаряжением: {x.riderLoad}.{" "}
                  {x.unsafe
                    ? "Вместимость транспорта превышена; безопасное использование невозможно."
                    : ""}
                </p>
              </details>
              <div
                id={`cargo-${x.id}`}
                className="carrier-cargo"
                hidden={!cargoOpen.includes(x.id)}
              >
                <h4>Груз · {itemText(x.load)}</h4>
                {renderStock(
                  rows.filter((v) => v.location === x.id && !v.containerId),
                )}
                {!rows.some((v) => v.location === x.id) && (
                  <p className="empty">
                    Груза нет. Используйте «Переложить» у вещи.
                  </p>
                )}
              </div>
            </article>
          ))}
        </Section>
      )}
      {rows.some((x) => x.location === "stashed") && (
        <Section title="Хранилище">
          {renderStock(
            rows.filter((x) => x.location === "stashed" && !x.containerId),
          )}
        </Section>
      )}
      {batch && <BulkTransfer {...props} close={() => setBatch(false)} />}
      {waterIds.length > 0 && (
        <WaterControl {...props} ids={waterIds} close={() => setWaterIds([])} />
      )}
      {harness && (
        <HarnessControl {...props} id={harness} close={() => setHarness("")} />
      )}
      {movingItem && (
        <Modal
          title={`Переложить: ${movingItem.name}`}
          close={() => setMoving("")}
        >
          {movingQuantity > 1 && (
            <>
              <Num
                label="Сколько переложить"
                value={amount}
                min={1}
                max={movingQuantity}
                onChange={setAmount}
              />
              <button onClick={() => setAmount(movingQuantity)}>
                Переложить всё · {movingQuantity}
              </button>
            </>
          )}
          <div className="transfer-destinations">
            {[
              ...carriers.map((x) => ({ ...x, containerId: "" })),
              ...owned(c)
                .filter(
                  (x) =>
                    containerType(x) === ammunitionType(movingItem) &&
                    containerType(x),
                )
                .map((x) => ({
                  value: x.location,
                  label: `${x.name} · ${containerCount(c, x.id)}/${containerCapacity(x)} · ${carriers.find((y) => y.value === x.location)?.label}`,
                  containerId: x.id,
                })),
            ]
              .filter(
                (x) =>
                  x.value !== movingItem.location ||
                  x.containerId !== (movingItem.containerId ?? ""),
              )
              .map((target, i) => {
                let preview = "",
                  error = "";
                try {
                  const copy = structuredClone(c);
                  transferStock(
                    copy,
                    movingIds,
                    amount,
                    target.value,
                    target.containerId,
                  );
                  preview = [...new Set([movingItem.location, target.value])]
                    .map((id) => {
                      const personal =
                        id === "self"
                          ? movement(copy)
                          : carrierLoads(copy).find((x) => x.id === id);
                      return personal
                        ? `${carriers.find((x) => x.value === id)?.label}: ${personal.load}/${personal.capacity} · ${"rank" in personal && personal.rank ? (personal.rank === 2 ? "Перегрузка" : "Обременение") : "Обычное"}`
                        : `Хранилище: ${inventoryLoad(copy, id).load}`;
                    })
                    .join("; ");
                } catch (e) {
                  error = e instanceof Error ? e.message : String(e);
                }
                return (
                  <button
                    key={i}
                    disabled={!!error}
                    onClick={() => {
                      change((d) =>
                        transferStock(
                          d,
                          movingIds,
                          amount,
                          target.value,
                          target.containerId,
                        ),
                      );
                      setMoving("");
                    }}
                  >
                    <b>{target.label}</b>
                    <small>{error || preview}</small>
                  </button>
                );
              })}
          </div>
          <p className="micro">
            Перенос меняет учёт. Игровое время и доступность груза в этих
            обстоятельствах определяет Рефери.
          </p>
        </Modal>
      )}
      {mountPreview && (
        <Modal title="Посадка всадника" close={() => setMount("")}>
          <p>
            После посадки Нагрузка {mountPreview.name}: {mountPreview.load}/
            {mountPreview.capacity} ·{" "}
            {burdenName(mountPreview.rank, mountPreview.encumbranceName)}.
          </p>
          <p>
            Всадник: {mountPreview.riderLoad} = 10 плюс всё снаряжение, включая
            основное оружие. Вещи остаются при Персонаже.
          </p>
          <button
            className="primary"
            onClick={() => {
              change((d) => mountCarrier(d, mount, true));
              setMount("");
            }}
          >
            Подтвердить посадку
          </button>
        </Modal>
      )}
      {removing && (
        <Modal title="Судьба груза носильщика" close={() => setRemoving("")}>
          <p>Вещи и монеты не удаляются вместе с носильщиком.</p>
          <Select
            label="Куда переместить груз"
            value={cargoTarget}
            options={carriers.filter((x) => x.value !== removing)}
            onChange={setCargoTarget}
          />
          <Check
            label="Отметить вещи утраченными"
            value={lostCargo}
            onChange={setLostCargo}
          />
          <Num
            label="Фактически получено бронзовых за животное или транспорт"
            value={salePrice}
            min={0}
            onChange={setSalePrice}
          />
          <button
            className="primary"
            onClick={() => {
              change((d) => {
                removeCarrier(d, removing, cargoTarget, lostCargo);
                if (salePrice) {
                  d.money.bronze += salePrice;
                }
              });
              setRemoving("");
            }}
          >
            Переместить груз и удалить носильщика
          </button>
          {c.mode === "creation" && (
            <button
              onClick={() => {
                change((d) => {
                  const purchase = d.items.find((x) =>
                    x.carrierIds?.includes(removing),
                  );
                  if (!purchase)
                    throw new Error("У носильщика нет начальной покупки.");
                  const ids = [...(purchase.carrierIds ?? [])];
                  for (const id of ids)
                    removeCarrier(d, id, cargoTarget, lostCargo);
                  returnPurchase(d, purchase.id);
                });
                setRemoving("");
              }}
            >
              Переместить груз и отменить исходную покупку
            </button>
          )}
        </Modal>
      )}
      {feed && (
        <Modal title="Полученный корм" close={() => setFeed("")}>
          <p>
            Одна единица — один предмет Нагрузки корма для выбранного животного.
            Цена и способ получения согласуются с Рефери.
          </p>
          <Num
            label="Корм, предметов Нагрузки"
            value={feedQuantity}
            min={1}
            onChange={setFeedQuantity}
          />
          <button
            onClick={() => {
              change((d) => {
                if (!Number.isSafeInteger(feedQuantity) || feedQuantity <= 0)
                  throw new Error("Укажите целое положительное количество.");
                const item = makeItem("ration");
                item.catalogId = "custom";
                item.custom = {
                  id: "animal-feed",
                  name: "Корм",
                  category: "provisions",
                  priceBronze: null,
                  packSize: 1,
                  load: 1,
                  loadGroup: "feed:" + feed,
                  line: 1562,
                  body: "Корм животного; количество отражает предметы Нагрузки.",
                };
                item.name = `Корм для ${d.companions.find((x) => x.id === feed)!.name}`;
                item.feedFor = feed;
                item.quantity = feedQuantity;
                item.location = feed;
                d.items.push(item);
              });
              setFeed("");
            }}
          >
            Записать полученный корм
          </button>
        </Modal>
      )}
      {custom && (
        <Modal title="Свой предмет" close={() => setCustom(false)}>
          <div className="fields">
            <Field
              label="Название нового предмета"
              value={name}
              onChange={setName}
            />
            <Select
              label="Вид собственного предмета"
              value={customCategory}
              options={Object.entries(categoryNames)
                .filter(
                  ([id]) => !["animal", "transport", "service"].includes(id),
                )
                .map(([value, label]) => ({
                  value,
                  label,
                }))}
              onChange={setCustomCategory}
            />
            <Num
              label="Нагрузка одной единицы"
              value={load}
              min={0}
              step="any"
              onChange={setLoad}
            />
            <Field
              label="Свойства и основание добавления"
              value={body}
              multiline
              onChange={setBody}
            />
          </div>
          <button
            className="primary"
            disabled={!name.trim() || !body.trim()}
            onClick={() => {
              const definition: Gear = {
                id: "custom:" + newId(),
                name,
                category: customCategory,
                priceBronze: null,
                packSize: 1,
                load,
                loadGroup: "",
                line: 0,
                body,
              };
              change((d) => {
                d.items.push({
                  ...makeItem("rope"),
                  catalogId: "custom",
                  custom: definition,
                  name,
                  notes: body,
                });
              });
              setCustom(false);
              setName("");
            }}
          >
            Добавить предмет по решению Рефери
          </button>
        </Modal>
      )}
      {sale && (
        <Modal title="Продажа или передача имущества" close={() => setSale("")}>
          <Num
            label="Фактически получено бронзовых монет"
            value={salePrice}
            min={0}
            onChange={setSalePrice}
          />
          <p className="hint">
            Ноль означает передачу без оплаты. Передаётся выбранная запись;
            часть сначала отделите через перенос.
          </p>
          <button
            className="primary"
            onClick={() => {
              change((d) => sellItem(d, sale, salePrice));
              setSale("");
            }}
          >
            Записать передачу
          </button>
        </Modal>
      )}
    </>
  );
}
export function MagicItemEditor({
  item,
  edit,
}: {
  item: Item;
  edit: (fn: (item: Item) => void) => void;
}) {
  const p = item.magic,
    category = itemDefinition(item).category,
    weapon = category === "weapon";
  const [allFields, setAllFields] = useState(false);
  const [selectedFormula, setSelectedFormula] = useState("");
  return (
    <details className="magic-item">
      <summary>
        Зачарование{p.B ? ` · Б +${p.B}` : ""}
        {p.M ? ` · М +${p.M}` : ""}
        {p.gift ? " · " + p.gift : ""}
      </summary>
      <Check
        label="Показать неприменимые свойства для нестандартного предмета"
        value={allFields}
        onChange={setAllFields}
      />
      <div className="fields three">
        {(allFields || weapon || p.B !== 0) && (
          <Num
            label="Б: прибавка к ранениям"
            value={p.B}
            step="any"
            onChange={(n) =>
              edit((x) => {
                x.magic.B = n;
              })
            }
          />
        )}
        {(allFields ||
          weapon ||
          ["armor", "shield"].includes(category) ||
          p.M !== 0) && (
          <Num
            label="М: защита от Чар"
            value={p.M}
            onChange={(n) =>
              edit((x) => {
                x.magic.M = n;
              })
            }
          />
        )}
        {(allFields || weapon || p.attack !== 0) && (
          <Num
            label="Отдельная прибавка к БА"
            value={p.attack}
            onChange={(n) =>
              edit((x) => {
                x.magic.attack = n;
              })
            }
          />
        )}
        {(allFields ||
          ["armor", "shield"].includes(category) ||
          p.defense !== 0) && (
          <Num
            label="Отдельная прибавка к БЗ"
            value={p.defense}
            onChange={(n) =>
              edit((x) => {
                x.magic.defense = n;
              })
            }
          />
        )}
        {(allFields || p.save !== 0) && (
          <Num
            label="Прибавка к спасброскам"
            value={p.save}
            onChange={(n) =>
              edit((x) => {
                x.magic.save = n;
              })
            }
          />
        )}
        {(allFields || weapon || p.intelligence > 0) && (
          <Num
            label="Интеллект меча"
            value={p.intelligence}
            min={0}
            onChange={(n) =>
              edit((x) => {
                x.magic.intelligence = n;
              })
            }
          />
        )}
      </div>
      <Check
        label="Самостоятельно даёт право на БЗ"
        value={p.grantsDefense}
        onChange={(v) =>
          edit((x) => {
            x.magic.grantsDefense = v;
          })
        }
      />
      <Select
        label="Способ применения магического предмета"
        value={p.useKind}
        onChange={(s) =>
          edit((x) => {
            x.magic.useKind = s as typeof p.useKind;
          })
        }
        options={[
          { value: "passive", label: "Постоянное свойство" },
          { value: "support", label: "Помогает накоплению Напряжения" },
          { value: "potion", label: "Зелье: одна доза" },
          { value: "scroll", label: "Одноразовый свиток" },
          { value: "talisman", label: "Талисман с пробуждением" },
          { value: "renewable", label: "Возобновляемая формула" },
          { value: "ward", label: "Одноразовый охранный узор" },
        ]}
      />
      <div className="fields two">
        {(allFields || weapon || !!p.gift) && (
          <Field
            label="Дар предмета"
            value={p.gift}
            onChange={(s) =>
              edit((x) => {
                x.magic.gift = s;
              })
            }
          />
        )}
        <Field
          label="Материал"
          value={p.material}
          onChange={(s) =>
            edit((x) => {
              x.magic.material = s;
            })
          }
        />
        {(allFields || weapon || !!p.affiliation) && (
          <Field
            label="Принадлежность предмета"
            value={p.affiliation}
            onChange={(s) =>
              edit((x) => {
                x.magic.affiliation = s;
              })
            }
          />
        )}
        {(allFields || weapon || !!p.ban) && (
          <Field
            label="Запрет"
            value={p.ban}
            onChange={(s) =>
              edit((x) => {
                x.magic.ban = s;
              })
            }
          />
        )}
        {(allFields || weapon || !!p.owner) && (
          <Field
            label="Прежний владелец"
            value={p.owner}
            onChange={(s) =>
              edit((x) => {
                x.magic.owner = s;
              })
            }
          />
        )}
        {(allFields || weapon || !!p.purpose) && (
          <Field
            label="Цель клинка / предназначение"
            value={p.purpose}
            onChange={(s) =>
              edit((x) => {
                x.magic.purpose = s;
              })
            }
          />
        )}
      </div>
      {(p.intelligence > 0 || p.will !== 0 || allFields) && (
        <p>
          Воля меча: {p.will}. Признание наследника не отменяет воли и запрета.
        </p>
      )}
      <Select
        label="Помощь при накоплении Напряжения"
        value={p.poolKind}
        onChange={(s) =>
          edit((x) => {
            x.magic.poolKind = s as typeof p.poolKind;
          })
        }
        options={[
          { value: "none", label: "Нет отдельного запаса Напряжения" },
          { value: "fixed", label: "Отдельный фиксированный запас" },
          { value: "half", label: "Половина личного Предела" },
          { value: "fifth", label: "20% личного Предела" },
          { value: "tenth", label: "10% личного Предела" },
          { value: "lotus", label: "Лотос: 6 + 20% от (Предел + 6)" },
        ]}
      />
      <div className="fields three">
        {(allFields || p.poolKind === "fixed") && (
          <Num
            label="Фиксированный запас"
            value={p.poolFixed}
            min={0}
            onChange={(n) =>
              edit((x) => {
                x.magic.poolFixed = n;
              })
            }
          />
        )}
        {(allFields || p.poolKind !== "none") && (
          <Num
            label="Накоплено в предмете"
            value={p.poolUsed}
            min={0}
            onChange={(n) =>
              edit((x) => {
                x.magic.poolUsed = n;
              })
            }
          />
        )}
        {(allFields || p.usesMax > 0) && (
          <Num
            label="Всего применений до отдыха"
            value={p.usesMax}
            min={0}
            onChange={(n) =>
              edit((x) => {
                x.magic.usesMax = n;
              })
            }
          />
        )}
        {(allFields || p.usesMax > 0) && (
          <Num
            label="Осталось применений"
            value={p.usesLeft}
            min={0}
            onChange={(n) =>
              edit((x) => {
                x.magic.usesLeft = n;
              })
            }
          />
        )}
        {(allFields || p.usesMax > 0) && (
          <Num
            label="Поглощение за применение"
            value={p.absorbs}
            min={0}
            onChange={(n) =>
              edit((x) => {
                x.magic.absorbs = n;
              })
            }
          />
        )}
      </div>
      <Field
        label="Полное описание магических свойств"
        value={p.notes}
        multiline
        onChange={(s) =>
          edit((x) => {
            x.magic.notes = s;
          })
        }
      />
      <Select
        label="Формула, заключённая в предмете"
        value={selectedFormula}
        onChange={setSelectedFormula}
        options={[
          { value: "", label: "Выберите формулу по решению Рефери" },
          ...catalogs.spells.map((x) => ({ value: x.id, label: x.name })),
        ]}
      />
      <button
        disabled={!selectedFormula}
        onClick={() =>
          edit((x) => {
            if (
              selectedFormula &&
              !x.magic.formulaIds.includes(selectedFormula)
            )
              x.magic.formulaIds.push(selectedFormula);
          })
        }
      >
        Записать формулу в свойства
      </button>
      {p.formulaIds.map((id) => (
        <p key={id}>
          {catalogs.spells.find((x) => x.id === id)?.name ??
            "Неизвестная формула"}{" "}
          <Select
            label={`Сохранённый режим: ${catalogs.spells.find((x) => x.id === id)?.name ?? id}`}
            value={String(
              p.formulaModes[id] ??
                catalogs.spells.find((x) => x.id === id)?.modes[0].cost ??
                1,
            )}
            options={(
              catalogs.spells.find((x) => x.id === id)?.modes ?? []
            ).map((mode) => ({
              value: String(mode.cost),
              label: `Базовая стоимость ${mode.cost}; ${roundText(mode.rounds)}`,
            }))}
            onChange={(s) =>
              edit((x) => {
                x.magic.formulaModes[id] = Number(s);
              })
            }
          />
          <button
            onClick={() =>
              edit((x) => {
                x.magic.formulaIds = x.magic.formulaIds.filter((y) => y !== id);
              })
            }
          >
            Убрать формулу
          </button>
        </p>
      ))}
    </details>
  );
}
