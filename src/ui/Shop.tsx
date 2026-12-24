import { count, packText } from "./text";
import { useState, useEffect, useMemo } from "react";
import { LoadSummary } from "./LoadSummary";
import { recommendations } from "../engine/expedition";
import { catalogs, categoryNames } from "../data";
import {
  formatMoney,
  moneyValue,
  rollCapital,
  strengthCategory,
  sum,
} from "../engine/core";
import {
  buyItem,
  carrierLoads,
  canEquip,
  makeItem,
  makePrimary,
  movement,
  personCarrier,
  returnPurchase,
  scores,
} from "../engine/equipment";
import {
  formatInheritanceSilver,
  inheritanceMoney,
} from "../engine/inheritance";
import {
  Check,
  Field,
  Modal,
  Num,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import {
  shopGoods,
  shopWeaponModifiers,
  proficiencyLabel,
  purchaseReceipts,
  masteryFilterApplies,
  availabilityName,
  availabilityOf,
  availabilityThreshold,
  weaponOrderPrice,
} from "../presentation/shop";
import { gearHelp } from "../presentation/gear";
import { undoPurchasePack } from "../engine/equipment";
import { burdenName, porterLoadText } from "./inventory/presentation";

export function travelRecommendations(c: ScreenProps["c"]) {
  return recommendations(c).map((x) => x.text);
}
/**
 * S06: предпросмотр Нагрузки после массовой закупки. Степень и подпись берутся
 * из движка, поэтому при одном тяжёлом доспехе видна причина ограничения.
 */
export function purchasePreview(
  c: ScreenProps["c"],
  destination: string,
  goodId: string,
  count: number,
) {
  const draft = structuredClone(c);
  buyItem(draft, goodId, count, destination);
  const next = movement(draft),
    carrier = carrierLoads(draft).find((x) => x.id === destination);
  return (
    `После покупки: при себе ${next.load}/${next.capacity} · ${burdenName(next.rank, next.name)}` +
    (carrier
      ? ` · ${carrier.name} ${
          personCarrier(carrier.kind)
            ? porterLoadText(carrier)
            : `${carrier.load}/${carrier.capacity} · ${burdenName(carrier.rank, carrier.encumbranceName)}${carrier.unsafe ? " · Превышена безопасная вместимость транспорта" : ""}`
        }`
      : "")
  );
}
function ShopContent({
  c,
  change,
  notice,
  destination,
  setDestination,
}: ScreenProps & { destination: string; setDestination: (s: string) => void }) {
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [allChosen, setAllChosen] = useState(false),
    [masteredOnly, setMasteredOnly] = useState(false),
    [affordableOnly, setAffordableOnly] = useState(false),
    [suggestion, setSuggestion] = useState(""),
    [expanded, setExpanded] = useState(""),
    [bulk, setBulk] = useState(""),
    [bulkCount, setBulkCount] = useState(1);
  const money = moneyValue(c.money),
    weaponModifiers = shopWeaponModifiers(c),
    creation = c.mode === "creation",
    capitalReady =
      !creation || !!c.generation.capitalRoll || c.generation.manual;
  // В обычном режиме создания до капитала поиск, категории и строки скрыты.
  const capitalGate = creation && !capitalReady;
  // Строки каталога в создании — только после явного запроса или выбора категории.
  const catalogOpened = query.trim() !== "" || allChosen || category !== "";
  const showRows = !creation || (capitalReady && catalogOpened);
  const goods = shopGoods(
    c,
    query,
    category,
    masteredOnly,
    affordableOnly,
    weaponModifiers,
  );
  const receipts = useMemo(() => purchaseReceipts(c), [c]);
  const suggested = c.items.find((x) => x.id === suggestion);
  const purchase = (id: string, count = 1, wear = false) => {
    const good = catalogs.gear.find((g) => g.id === id)!;
    if (!capitalReady) return;
    change((d) => {
      const boughtId = buyItem(d, id, count, destination, wear);
      const bought = d.items.find((x) => x.id === boughtId);
      if (
        creation &&
        destination === "self" &&
        weaponModifiers[good.training ?? ""] === 1 &&
        bought &&
        !bought.primary &&
        good.category === "weapon" &&
        good.id !== "javelins"
      )
        setSuggestion(boughtId);
    });
    notice(`Приобретено: ${good.name} ×${good.packSize * count}.`);
  };
  const reasonFor = (price: number | null, count = 1) =>
    !capitalReady
      ? "Определите начальный капитал перед закупкой снаряжения"
      : price === null
        ? "Цену определяет Рефери"
        : price * count > money
          ? `Не хватает ${formatMoney(price * count - money)}`
          : "";
  const selectedGood = catalogs.gear.find((g) => g.id === bulk);
  let projected = "";
  if (
    selectedGood &&
    !reasonFor(selectedGood.priceBronze, bulkCount) &&
    Number.isSafeInteger(bulkCount) &&
    bulkCount > 0
  ) {
    try {
      projected = purchasePreview(c, destination, selectedGood.id, bulkCount);
    } catch {
      /* The purchase command validates the input. */
    }
  }
  return (
    <>
      {suggested && (
        <div className="capital-callout">
          <p>
            Вы обучены владению этим оружием: {suggested.name} (+1 к БА).
            Сделать его основным оружием?
          </p>
          <button
            onClick={() => {
              change((d) => makePrimary(d, suggested.id));
              setSuggestion("");
            }}
          >
            Сделать основным
          </button>{" "}
          <button onClick={() => setSuggestion("")}>Оставить прежнее</button>
        </div>
      )}
      {!creation && c.companions.length > 0 && (
        <Select
          label="Куда складывать покупки"
          value={destination}
          options={[
            {
              value: "self",
              label: `При себе — ${movement(c).load}/${movement(c).capacity}`,
            },
            { value: "stashed", label: "Хранилище" },
            ...carrierLoads(c).map((x) => ({
              value: x.id,
              label: `${x.name} — ${
                personCarrier(x.kind)
                  ? porterLoadText(x)
                  : `${x.load}/${x.capacity}`
              }`,
            })),
          ]}
          onChange={setDestination}
        />
      )}
      {(!capitalReady ||
        (creation && c.generation.manual && !c.generation.capitalRoll)) && (
        <div className="capital-callout">
          <p>
            {c.generation.manual
              ? "Капитал можно ввести в кошельке или определить броском. Введённые деньги уже доступны для закупки."
              : "Определите начальный капитал перед закупкой снаряжения."}
          </p>
          <button
            className="primary"
            onClick={() => change((d) => rollCapital(d))}
          >
            Определить начальный капитал
          </button>
          {inheritanceMoney(c) > 0 && (
            <p className="hint">
              Наследство уже учтено:{" "}
              {formatInheritanceSilver(inheritanceMoney(c))}
            </p>
          )}
        </div>
      )}
      {creation && (
        <details className="purchase-history">
          <summary>Капитал и история закупки</summary>
          <p>
            Капитал:{" "}
            {c.generation.capitalRoll
              ? formatMoney(sum(c.generation.capitalRoll) * 1000)
              : c.generation.manual
                ? "введён вручную"
                : "не определён"}{" "}
            · Наследство: {formatInheritanceSilver(inheritanceMoney(c))} · Потрачено:{" "}
            {formatMoney(sum(c.items.map((x) => x.paidBronze)))}
          </p>
          {receipts.map((r) => (
            <div className="purchase-row" key={r.id}>
              <span>
                {r.parts[0].name} · {packText(r.packs)} ·{" "}
                {formatMoney(r.paidBronze)}
                {r.reason && <small>{r.reason}</small>}
              </span>
              <button
                aria-label={`Отменить покупку: ${r.parts[0].name}`}
                disabled={!!r.reason}
                title={r.reason || undefined}
                onClick={() => change((d) => returnPurchase(d, r.id))}
              >
                Отменить покупку
              </button>
            </div>
          ))}
        </details>
      )}
      <details className="travel-advice">
        <summary>
          Подготовка к путешествию ·{" "}
          {travelRecommendations(c).length
            ? count(
                travelRecommendations(c).length,
                "рекомендация",
                "рекомендации",
                "рекомендаций",
              )
            : "основные припасы есть"}
        </summary>
        <ul>
          {travelRecommendations(c).map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
        <p className="micro">
          Это рекомендации, они не мешают продолжить создание. Наполненность
          бурдюка и обстоятельства путешествия учитывайте отдельно.
        </p>
      </details>
      {!capitalGate && (
        <>
          <Field
            label="Поиск товара"
            value={query}
            onChange={setQuery}
            placeholder="Кинжал, факел, верёвка…"
          />
          <div
            className="filter-tabs"
            role="group"
            aria-label="Категории товаров"
          >
            <button
              aria-pressed={!category && (allChosen || !creation)}
              onClick={() => {
                setCategory("");
                setAllChosen(true);
              }}
            >
              Все
            </button>
            {[
              ...new Set(
                catalogs.gear
                  .filter((x) => !creation || x.category !== "service")
                  .map((x) => x.category),
              ),
            ].map((id) => (
              <button
                key={id}
                aria-pressed={category === id}
                onClick={() => {
                  setCategory(id);
                  setAllChosen(false);
                }}
              >
                {categoryNames[id] ?? id}
              </button>
            ))}
          </div>
          <div className="shop-filters">
            {masteryFilterApplies(category) && (
              <Check
                label="Только освоенное оружие"
                value={masteredOnly}
                onChange={setMasteredOnly}
              />
            )}
            <Check
              label="Только доступное по средствам"
              value={affordableOnly}
              onChange={setAffordableOnly}
            />
          </div>
          {creation && (
            <p className="micro">
              При создании доступность товаров не проверяется; категория
              доступности указана для справки.
            </p>
          )}
        </>
      )}
      {showRows && (
        <>
          <div className="shop-list">
            {goods.map((g) => {
          const history = receipts.filter((r) => r.parts[0].catalogId === g.id),
            packs = Math.round(sum(history.map((r) => r.packs)) * 1e8) / 1e8,
            reversible = [...history].reverse().find((r) => !r.packReason),
            undoReason = reversible
              ? ""
              : history.find((r) => !r.reason)?.packReason ||
                history.at(-1)?.packReason ||
                "Начальных покупок этого товара нет",
            trained = weaponModifiers[g.training ?? ""] ?? -1,
            heavy =
              ["armor", "shield", "weapon"].includes(g.category) &&
              (g.grade ?? 0) > strengthCategory(scores(c).strength),
            availability = availabilityOf(g),
            orderPrice = weaponOrderPrice(g),
            buyReason = reasonFor(g.priceBronze),
            open = expanded === g.id;
          return (
            <article className="shop-row" key={g.id} data-good={g.id}>
              <h3>
                <button
                  className="shop-item-title"
                  aria-label={`Подробнее: ${g.name}`}
                  aria-expanded={open}
                  aria-controls={`good-${g.id}`}
                  onClick={() => setExpanded(open ? "" : g.id)}
                >
                  {g.name} <span aria-hidden="true">{open ? "▾" : "▸"}</span>
                </button>
              </h3>
              <b className="shop-price">
                {g.priceBronze === null
                  ? "Цена Рефери"
                  : formatMoney(g.priceBronze)}
              </b>
              <div className="shop-meta">
                <span>
                  Нагрузка{" "}
                  {g.loadDash
                    ? "—"
                    : g.load === null
                      ? "по условиям перевозки"
                      : g.load}
                </span>
                <span>Доступность: {availabilityName(g)}</span>
                {g.category === "weapon" && (
                  <span className={trained === 1 ? "positive" : ""}>
                    {proficiencyLabel(trained)}
                  </span>
                )}
                {heavy && (
                  <span className="danger">Требования Силы не выполнены</span>
                )}
              </div>
              <div
                className="shop-counter"
                role="group"
                aria-label={`Закупка: ${g.name}`}
              >
                {creation && (
                  <button
                    className="qty-button"
                    aria-label={`Отменить один комплект: ${g.name}`}
                    disabled={!reversible}
                    title={undoReason || "Отменить один начальный комплект"}
                    onClick={() =>
                      change((d) => undoPurchasePack(d, reversible!.id))
                    }
                  >
                    −
                  </button>
                )}
                <button
                  className="shop-count"
                  aria-label={`Массовая закупка: ${g.name}`}
                  title={`Куплено: ${packText(packs)}. Нажмите для массовой закупки`}
                  onClick={() => {
                    setBulk(g.id);
                    setBulkCount(1);
                  }}
                >
                  {packs}
                </button>
                <button
                  className="qty-button"
                  aria-label={`Купить ${g.name}`}
                  disabled={!!buyReason}
                  title={buyReason || "Купить один комплект"}
                  onClick={() => purchase(g.id)}
                >
                  +
                </button>
              </div>
              {creation && !reversible && history.some((r) => !r.reason) && (
                <small className="shop-description hint">{undoReason}</small>
              )}
              {open && (
                <div className="shop-description" id={`good-${g.id}`}>
                  <p>
                    {g.packSize > 1
                      ? `Один комплект: ${g.packSize} шт. · Куплено: ${packText(packs)} (${packs * g.packSize} шт.).`
                      : "Одно нажатие «+» — одна единица товара."}
                  </p>
                  {creation && undoReason && history.length > 0 && (
                    <p className="warning">{undoReason}</p>
                  )}
                  {capitalReady && buyReason && (
                    <p className="hint">{buyReason}.</p>
                  )}
                  <p>
                    {gearHelp(g) ||
                      "Обычная вещь; применение зависит от обстоятельств."}
                  </p>
                  <p className="hint">
                    Доступность: {availabilityName(g)} ·{" "}
                    {availabilityThreshold(availability)}
                    {!creation &&
                      "; наличие и проверку 2к6 определяет Рефери, покупка не блокируется."}
                  </p>
                  {orderPrice !== null &&
                    availabilityOf(g) !== "common" && (
                      <p className="hint">
                        Если оружия нет в наличии, заказ у мастера:{" "}
                        {formatMoney(orderPrice)} (+50% к исходной цене{" "}
                        {formatMoney(g.priceBronze!)}). Обычное наличие
                        оплачивается по обычной цене.
                      </p>
                    )}
                  {heavy && (
                    <p className="danger">
                      {g.category === "armor"
                        ? "Скорость не быстрее половины. −2 к действиям с движением — по решению Рефери."
                        : g.category === "shield"
                          ? "Защита этого щита неприменима."
                          : "Штраф к атаке; особые преимущества ограничены."}
                    </p>
                  )}
                  {g.ranges && (
                    <p>
                      Дальность: {g.ranges.join(" / ")} м
                      {g.rate ? ` · ${g.rate}` : ""}.
                    </p>
                  )}
                  {!creation &&
                    destination === "self" &&
                    canEquip(makeItem(g.id)) && (
                      <button
                        disabled={!!buyReason}
                        onClick={() => purchase(g.id, 1, true)}
                      >
                        Купить и{" "}
                        {g.category === "weapon" ? "использовать" : "надеть"}
                      </button>
                    )}
                </div>
              )}
            </article>
          );
        })}
          </div>
          {!goods.length && (
            <p className="empty">Товаров по этому запросу нет.</p>
          )}
        </>
      )}
      {!showRows && creation && !capitalGate && (
        <p className="hint">
          Введите название или выберите категорию, чтобы найти товар.
        </p>
      )}
      <p className="micro">
        «+» — оплачиваемая покупка{" "}
        {creation
          ? "· «−» отменяет один сохранный начальный комплект"
          : "· Продажа доступна отдельно в имуществе"}
        . Число — купленные комплекты; нажмите его для массовой закупки.
        Название раскрывает подробности.
      </p>
      {selectedGood && (
        <Modal
          title={`Закупка: ${selectedGood.name}`}
          close={() => setBulk("")}
        >
          <p>
            Один комплект: {selectedGood.packSize} шт. ·{" "}
            {selectedGood.priceBronze === null
              ? "Цена Рефери"
              : formatMoney(selectedGood.priceBronze)}
            .
          </p>
          <Num
            label={`Количество комплектов: ${selectedGood.name}`}
            value={bulkCount}
            min={1}
            max={1000}
            onChange={setBulkCount}
          />
          <p>
            Всего:{" "}
            {selectedGood.priceBronze === null
              ? "Цена Рефери"
              : formatMoney(selectedGood.priceBronze * bulkCount)}{" "}
            · {selectedGood.packSize * bulkCount} шт.
          </p>
          <p className="hint">
            Доступность: {availabilityName(selectedGood)} ·{" "}
            {availabilityThreshold(availabilityOf(selectedGood))}.
          </p>
          {reasonFor(selectedGood.priceBronze, bulkCount) && (
            <p className="hint">
              {reasonFor(selectedGood.priceBronze, bulkCount)}.
            </p>
          )}
          {selectedGood.priceBronze !== null && (
            <p>
              Останется денег:{" "}
              {formatMoney(
                Math.max(0, money - selectedGood.priceBronze * bulkCount),
              )}{" "}
              · {packText(bulkCount)}
            </p>
          )}
          <p>
            Место назначения:{" "}
            {destination === "self"
              ? "При себе"
              : destination === "stashed"
                ? "Хранилище"
                : c.companions.find((x) => x.id === destination)?.name}
          </p>
          {projected && <p className="purchase-preview">{projected}</p>}
          <button
            className="primary"
            disabled={
              !!reasonFor(selectedGood.priceBronze, bulkCount) ||
              !Number.isSafeInteger(bulkCount) ||
              bulkCount < 1 ||
              bulkCount > 1000
            }
            onClick={() => {
              purchase(selectedGood.id, bulkCount);
              setBulk("");
            }}
          >
            Купить комплекты
          </button>
        </Modal>
      )}
    </>
  );
}
export function Shop(props: ScreenProps) {
  const [destination, setDestination] = useState("self");
  useEffect(() => {
    if (
      !["self", "stashed", ...props.c.companions.map((x) => x.id)].includes(
        destination,
      )
    ) {
      setDestination("self");
      props.notice(
        "Выбранный носильщик удалён. Следующие покупки будут при себе.",
      );
    }
  }, [destination, props.c.companions, props.notice]);
  // В создании покупки идут только «при себе»: скрытые носильщики и хранилище не предлагаются.
  const target =
    props.c.mode === "creation"
      ? "self"
      : ["self", "stashed", ...props.c.companions.map((x) => x.id)].includes(
          destination,
        )
        ? destination
        : "self";
  const content = (
    <ShopContent
      {...props}
      destination={target}
      setDestination={setDestination}
    />
  );
  return (
    <>
      <LoadSummary c={props.c} destination={target} />
      {props.c.mode === "creation" ? (
        <Section title="Снарядитесь в дорогу">{content}</Section>
      ) : (
        <details className="section details">
          <summary>Магазин · приобрести снаряжение</summary>
          {content}
        </details>
      )}
    </>
  );
}
