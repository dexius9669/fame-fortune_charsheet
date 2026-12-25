import { editInventoryItem, setItemStatus } from "../../engine/equipment";
import {
  refusesVoluntaryRemoval,
  setItemEnchanted,
} from "../../engine/magic-items";
import { MagicItemCard } from "../MagicItems";
import { loadView } from "../../engine/expedition";
import { ReceiveStockButton } from "../StockControls";
import { catalogs } from "../../data";
import { gearHelp } from "../../presentation/gear";
import { type Item } from "../../model/character";
import { formatMoney } from "../../engine/core";
import {
  ammunitionType,
  canEquip,
  containerCapacity,
  containerCount,
  containerType,
  consumeSupply,
  equip,
  fillContainer,
  inventoryName,
  isAccessible,
  isFeedStock,
  assignFeed,
  itemDefinition,
  makePrimary,
  owned,
  purchaseKey,
  returnPurchase,
  setWater,
  transferItem,
  waterAmount,
  waterDailySupplies,
  waterskinCapacity,
} from "../../engine/equipment";
import { Check, Field, Num, Rule, Select, type ScreenProps } from "../shared";

import type { ReactNode } from "react";
import { MagicItemEditor } from "./MagicItemEditor";
import { NaturalMaterialItemCard } from "./NaturalMaterials";
import {
  naturalMaterialAwakened,
  naturalMaterialEffectActive,
  naturalMaterialOf,
} from "../../engine/natural-materials";
export function InventoryItemRow({
  item,
  carriers,
  details,
  expanded,
  onToggle,
  onTransfer,
  onSale,
  onWater,
  renderStock,
  ...props
}: ScreenProps & {
  item: Item;
  carriers: { value: string; label: string }[];
  details: ReturnType<typeof loadView>;
  expanded: boolean;
  onToggle: () => void;
  onTransfer: (item: Item) => void;
  onSale: (id: string) => void;
  onWater: (ids: string[]) => void;
  renderStock: (items: Item[]) => ReactNode;
}) {
  const { c, change } = props;
  const creation = c.mode === "creation";
  const quantityEditable = !creation;
  const edit = (id: string, fn: (x: Item) => void) =>
    change((d) => editInventoryItem(d, id, fn));
  const mark = (item: Item, status: Item["status"]) => {
    const reason = refusesVoluntaryRemoval(c, item)
      ? (window.prompt(
          "Основание решения Рефери о фактической утрате или уничтожении:",
        ) ?? "")
      : "";
    change((d) => setItemStatus(d, item.id, status, reason));
  };

  const def = itemDefinition(item),
    displayName = inventoryName(item),
    ammo = ammunitionType(item),
    container = containerType(item),
    equipped = canEquip(item) && item.equipped && item.location === "self",
    water = def.id === "waterskin",
    material = naturalMaterialOf(item),
    active =
      c.combat.activeWeaponId === undefined
        ? item.primary
        : c.combat.activeWeaponId === item.id;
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
                ? waterskinCapacity(item) > 1
                  ? `${waterDailySupplies(item)} из ${waterskinCapacity(item)} дн. запасов`
                  : `${Math.round(waterAmount(item) * 100)}% воды`
                : "Пуст",
            );
          if (container)
            status.push(
              `${containerCount(c, item.id)}/${containerCapacity(item)}`,
            );
          if (item.containerId) status.push("В ёмкости");
          if (material) {
            if (item.naturalAwakened && material.awakeningRequired)
              status.push("Пробуждён");
            if (!naturalMaterialAwakened(item) && material.awakeningRequired)
              status.push("Не пробуждён");
            if (naturalMaterialEffectActive(item)) status.push("Свойство включено");
          }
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
        {water && !creation && (
          <button onClick={() => onWater([item.id])}>Вода</button>
        )}
        {canEquip(item) &&
          def.category !== "weapon" &&
          item.location === "self" && (
            <button onClick={() => change((d) => equip(d, item.id, !equipped))}>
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
        {container && !creation && (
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
        {water && !creation && (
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
            isFeedStock(item) ||
            !!material) && (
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
        {!creation && (
          <button
            disabled={item.quantity <= 0}
            aria-label={`Переложить: ${item.name}`}
            onClick={() => onTransfer(item)}
          >
            Переложить
          </button>
        )}
        <button
          className="icon-button"
          aria-label={`Подробнее: ${item.name}`}
          aria-expanded={expanded}
          onClick={onToggle}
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
          {!creation && (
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
          )}
        </div>
      )}
      {expanded && (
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
            {!creation && (
              <Select
                label="Местонахождение вещи"
                value={item.location}
                options={carriers}
                onChange={(s) =>
                  change((d) => transferItem(d, item.id, item.quantity, s))
                }
              />
            )}
            {!creation && isFeedStock(item) && (
              <Select
                label="Корм предназначен"
                value={item.feedFor ?? ""}
                options={[
                  { value: "", label: "Не назначено" },
                  ...c.companions
                    .filter((x) => x.kind === "animal")
                    .map((x) => ({ value: x.id, label: x.name })),
                ]}
                onChange={(s) => change((d) => assignFeed(d, item.id, s))}
              />
            )}
            {def.heavyWhenTwoHands && (
              <Select
                label="Хват оружия"
                value={item.hands}
                options={
                  def.twoHanded
                    ? [{ value: "two", label: "Две руки" }]
                    : [
                        { value: "one", label: "Одна рука" },
                        { value: "two", label: "Две руки" },
                      ]
                }
                onChange={(s) =>
                  edit(item.id, (x) => {
                    x.hands = s as "one" | "two";
                  })
                }
              />
            )}
            {water && !creation && (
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
          {!material &&
            (c.mode === "campaign" || c.generation.manual) && (
              <Check
                label="Предмет зачарован"
                value={item.magic.enchanted}
                onChange={(v) =>
                  edit(item.id, (x) => {
                    setItemEnchanted(x, v);
                  })
                }
              />
            )}
          {material && (
            <NaturalMaterialItemCard change={change} item={item} creation={creation} />
          )}
          {item.magic.enchanted && (
            <MagicItemCard
              {...props}
              item={item}
              edit={
                <MagicItemEditor item={item} edit={(fn) => edit(item.id, fn)} />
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
              {def.loadDash
                ? "— · 1 шт. — 0; 2–3 шт. — 1; 4–5 шт. — 2"
                : (def.loadText ??
                  `Нагрузка за комплект: ${def.load ?? "по перевозке"}`)}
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
            {!creation &&
              !item.containerId &&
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
          {!item.magic.enchanted && !material && gearHelp(def) && (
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
                      purchaseKey(x) === purchaseKey(item) && x.paidBronze > 0,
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
                    onSale(item.id);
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
}
