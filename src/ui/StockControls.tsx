import { useState } from "react";
import {
  ammunitionType,
  ammunitionVariants,
  spendAmmunition,
  inventoryName,
  recordReceivedStock,
  recoverAmmunition,
  stockAdditionReason,
} from "../engine/equipment";
import { Modal, Num, Select, type ScreenProps } from "./shared";
import { gearById } from "../data";
import {
  itemSchema,
  magicPropertiesSchema,
  type Item,
} from "../model/character";
import { numberText } from "./text";

function ammunitionDetails(item: Item) {
  const valueText = (value: unknown): string => {
    if (typeof value === "number") return numberText(value);
    if (typeof value === "boolean") return value ? "да" : "нет";
    if (Array.isArray(value)) return value.map(valueText).join(", ");
    if (value && typeof value === "object")
      return Object.values(value).map(valueText).join(", ");
    return String(value ?? "");
  };
  const material = String(item.material || item.magic.material || "");
  const extras = Object.entries(item).filter(
    ([key]) => !(key in itemSchema.shape) && key !== "material",
  );
  const customExtras = Object.entries(item.custom ?? {}).filter(
    ([key, value]) =>
      !["id", "name", "body", "priceBronze", "priceText", "line"].includes(
        key,
      ) &&
      JSON.stringify(value) !==
        JSON.stringify(gearById[ammunitionType(item)][key]),
  );
  const magicExtras = Object.entries(item.magic).filter(
    ([key]) => !(key in magicPropertiesSchema.shape),
  );
  return [
    material
      ? `Материал: ${{ silver: "серебро", steel: "сталь", iron: "железо" }[material] ?? material}`
      : "",
    item.magic.enchanted ? "Зачарование" : "",
    ...(
      [
        ["Б", item.magic.B],
        ["М", item.magic.M],
        ["БА", item.magic.attack],
        ["БЗ", item.magic.defense],
        ["Спасбросок", item.magic.save],
      ] as const
    )
      .filter(([, value]) => value)
      .map(
        ([label, value]) =>
          `${label} ${value > 0 ? "+" : ""}${numberText(value)}`,
      ),
    item.magic.gift,
    item.magic.notes,
    item.magic.ban,
    item.magic.purpose,
    item.magic.affiliation,
    item.notes,
    item.loadOverride !== null
      ? `Нагрузка: ${numberText(item.loadOverride)}`
      : "",
    item.custom?.body &&
    item.custom.body !== gearById[ammunitionType(item)].body
      ? item.custom.body
      : "",
    ...[...extras, ...customExtras, ...magicExtras].map(([key, value]) => {
      const label =
        (
          {
            load: "Нагрузка",
            packSize: "Размер комплекта",
            ranges: "Дальность",
            grade: "Категория",
            rate: "Скорострельность",
            availability: "Доступность",
            piercing: "Бронебойное",
            heavyVsArmor: "Считается тяжёлой против",
            heavyWhenTwoHands: "Считается тяжёлой в двух руках",
            armorLoad: "Нагрузка брони",
          } as Record<string, string>
        )[key] ?? (/[а-яё]/i.test(key) ? key : "Особое свойство");
      const shown =
        key === "availability" && typeof value === "string"
          ? (
              {
                common: "обычный",
                uncommon: "необычный",
                rare: "редкий",
                "very-rare": "очень редкий",
                unavailable: "недоступный",
              } as Record<string, string>
            )[value] ?? value
          : key === "heavyVsArmor" && value === "superheavy"
            ? "сверхтяжёлого доспеха"
            : valueText(value);
      return `${label}: ${shown}`;
    }),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Selecting a variant consumes its accessible container stock first. */
export function AmmunitionChoice({
  c,
  change,
  kind,
  close,
}: ScreenProps & {
  kind: string;
  close: () => void;
}) {
  const variants = ammunitionVariants(c, kind);
  return (
    <Modal
      title={
        kind === "arrows"
          ? "Какую стрелу израсходовать?"
          : kind === "bolts"
            ? "Какой болт израсходовать?"
            : "Какие боеприпасы израсходовать?"
      }
      close={close}
    >
      <div className="ammunition-choices">
        {variants.map((variant) => {
          const item = variant.items[0];
          const details = ammunitionDetails(item);
          return (
            <button
              key={variant.key}
              onClick={() => {
                change((d) => spendAmmunition(d, kind, item.id));
                close();
              }}
            >
              <span>
                <b>{inventoryName(item)}</b>
                {details && <small>{details}</small>}
              </span>
              <span>Доступно: {variant.quantity}</span>
            </button>
          );
        })}
      </div>
      <button onClick={close}>Отмена</button>
    </Modal>
  );
}

export function ReceiveStockButton({
  c,
  change,
  id,
}: Pick<ScreenProps, "c" | "change"> & { id: string }) {
  const item = c.items.find((x) => x.id === id)!;
  const reason = stockAdditionReason(c, id);
  const special =
    ammunitionType(item) &&
    (item.magic.enchanted || !!item.custom || !!item.material);
  return (
    <span className="stock-add-control">
      <button
        className="qty-button"
        aria-label={`Записать полученное: ${inventoryName(item)}`}
        disabled={!!reason}
        title={
          reason || `Записать фактически полученное: ${inventoryName(item)}`
        }
        onClick={() => {
          if (
            special &&
            !confirm(
              `Записать фактически полученный боеприпас «${item.name}» с теми же особыми свойствами?`,
            )
          )
            return;
          change((d) => recordReceivedStock(d, id));
        }}
      >
        +
      </button>
      {reason && c.mode !== "creation" && (
        <details className="stock-limit">
          <summary aria-label={`Причина ограничения: ${item.name}`}>?</summary>
          <p>{reason}</p>
        </details>
      )}
    </span>
  );
}

/** An aggregate weapon counter must explicitly select which stock was received. */
export function AmmunitionReceipt({
  c,
  change,
  kind,
  close,
}: ScreenProps & { kind: string; close: () => void }) {
  const [target, setTarget] = useState(""),
    [quantity, setQuantity] = useState(1);
  const rows = c.items.filter(
    (x) => ammunitionType(x) === kind && ["owned", "used"].includes(x.status),
  );
  const chosen = c.items.find((x) => x.id === target);
  const reason = target ? stockAdditionReason(c, target, quantity) : "";
  return (
    <Modal title="Записать полученные боеприпасы" close={close}>
      <Select
        label="Какой запас получен"
        value={target}
        onChange={setTarget}
        options={[
          {
            value: "",
            label: `${gearById[kind].name} · новый обычный запас при себе`,
          },
          ...rows.map((x) => ({
            value: x.id,
            label: `${x.name} · ${x.location === "self" ? "при себе" : x.location === "stashed" ? "хранилище" : c.companions.find((v) => v.id === x.location)?.name}${x.containerId ? " · " + c.items.find((v) => v.id === x.containerId)?.name : ""}${x.magic.enchanted ? " · зачарован" : ""}`,
          })),
        ]}
      />
      <Num
        label="Фактически получено единиц"
        value={quantity}
        min={1}
        max={10000}
        onChange={setQuantity}
      />
      <p>
        {chosen
          ? `Сохраняются свойства и место запаса «${chosen.name}».`
          : "Обычные боеприпасы будут записаны отдельным запасом при себе. Колчан заполняется отдельно из имеющихся боеприпасов."}
      </p>
      <p className="hint">
        Это запись фактически полученного. Покупка оплачивается отдельно в
        магазине.
      </p>
      {reason && <p className="warning">{reason}</p>}
      <button
        className="primary"
        disabled={
          !!reason ||
          !Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          quantity > 10000
        }
        onClick={() => {
          change((d) =>
            target
              ? recordReceivedStock(d, target, quantity)
              : recoverAmmunition(d, kind, quantity),
          );
          close();
        }}
      >
        Записать полученное
      </button>
    </Modal>
  );
}
