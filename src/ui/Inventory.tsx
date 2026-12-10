import { useState } from "react";
import { catalogs, categoryNames, type Gear } from "../data";
import { magicProperties, newId, type Item } from "../model/character";
import {
  coinCount,
  formatMoney,
  moneyValue,
  rollCapital,
  strengthNames,
  strengthCategory,
} from "../engine/core";
import {
  buyItem,
  changePurchasePacks,
  equip,
  itemDefinition,
  makePrimary,
  movement,
  owned,
  returnPurchase,
  scores,
  sellItem,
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

export function Inventory({ c, change }: ScreenProps) {
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [packs, setPacks] = useState(1),
    [expanded, setExpanded] = useState(""),
    [custom, setCustom] = useState(false),
    [sale, setSale] = useState(""),
    [salePrice, setSalePrice] = useState(0);
  const [name, setName] = useState(""),
    [customCategory, setCustomCategory] = useState("gear"),
    [load, setLoad] = useState(1),
    [body, setBody] = useState("");
  const loadState = movement(c),
    rows = owned(c),
    carriers = [
      { value: "self", label: "При себе" },
      { value: "stashed", label: "Оставлено / хранится" },
      ...c.companions.map((x) => ({ value: x.id, label: x.name })),
    ];
  const goods = catalogs.gear.filter(
    (x) =>
      (!category || x.category === category) &&
      (!query || x.name.toLowerCase().includes(query.toLowerCase())),
  );
  const edit = (id: string, fn: (x: Item) => void) =>
    change((d) => {
      const x = d.items.find((x) => x.id === id);
      if (x) fn(x);
    });
  return (
    <>
      <Section
        title="Кошелёк"
        aside={
          c.mode === "creation" ? (
            <button
              className="primary"
              disabled={!!c.generation.capitalRoll}
              onClick={() => change((d) => rollCapital(d))}
            >
              Начальный капитал · 2к6 × 10
            </button>
          ) : undefined
        }
      >
        <div className="fields three">
          <Num
            label="Золотые монеты"
            value={c.money.gold}
            min={0}
            onChange={(n) =>
              change((d) => {
                d.money.gold = n;
              })
            }
            disabled={c.mode === "creation" && !c.generation.manual}
          />
          <Num
            label="Серебряные монеты"
            value={c.money.silver}
            min={0}
            onChange={(n) =>
              change((d) => {
                d.money.silver = n;
              })
            }
            disabled={c.mode === "creation" && !c.generation.manual}
          />
          <Num
            label="Бронзовые монеты"
            value={c.money.bronze}
            min={0}
            onChange={(n) =>
              change((d) => {
                d.money.bronze = n;
              })
            }
            disabled={c.mode === "creation" && !c.generation.manual}
          />
        </div>
        <div className="ledger">
          <span>
            Стоимость <b>{formatMoney(moneyValue(c.money))}</b>
          </span>
          <span>
            Физические монеты <b>{coinCount(c.money)}</b>
          </span>
          <span>
            Нагрузка кошелька <b>{Math.ceil(coinCount(c.money) / 200)}</b>
          </span>
        </div>
        {c.generation.capitalRoll && (
          <p className="micro">
            Исходный капитал: {c.generation.capitalRoll.join(" + ")} × 10 ={" "}
            {(c.generation.capitalRoll[0] + c.generation.capitalRoll[1]) * 10}{" "}
            серебряных. Куплено на{" "}
            {formatMoney(c.items.reduce((n, x) => n + x.paidBronze, 0))}.
          </p>
        )}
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
        <p className="hint">
          1 золотая = 100 серебряных; 1 серебряная = 100 бронзовых. Монеты
          разных металлов хранятся отдельно. Размен при оплате учитывается в
          сдаче.
        </p>
      </Section>
      <details className="section details" open={c.mode === "creation"}>
        <summary>Магазин · полный каталог</summary>
        <div className="fields two">
          <Field label="Поиск товара" value={query} onChange={setQuery} />
          <Select
            label="Категория товара"
            value={category}
            onChange={setCategory}
            options={[
              { value: "", label: "Все категории" },
              ...[...new Set(catalogs.gear.map((x) => x.category))].map(
                (x) => ({ value: x, label: categoryNames[x] ?? x }),
              ),
            ]}
          />
        </div>
        <Num
          label="Количество приобретаемых комплектов"
          value={packs}
          min={1}
          max={1000}
          onChange={setPacks}
        />
        <div className="shop-list">
          {goods.map((g) => (
            <article className="shop-row" key={g.id}>
              <div>
                <strong>{g.name}</strong>
                <small>
                  {categoryNames[g.category]} · Нагрузка{" "}
                  {g.load === null ? "по условиям перевозки" : g.load}
                  {g.packSize > 1 ? ` за ${g.packSize} шт.` : ""}
                  {g.grade !== undefined
                    ? ` · ${["лёгкое", "среднее", "тяжёлое"][g.grade]}`
                    : ""}
                </small>
                <details>
                  <summary>Свойства</summary>
                  <p>
                    {g.body ||
                      g.loadText ||
                      "Обычная вещь; применение зависит от обстоятельств."}
                  </p>
                  {g.ranges && <p>Дальность: {g.ranges.join(" / ")} м.</p>}
                  <small>Строка правил {g.line}.</small>
                </details>
              </div>
              <div className="shop-price">
                {g.priceBronze === null
                  ? "Цена Рефери"
                  : formatMoney(g.priceBronze)}
                <button
                  aria-label={`Купить ${g.name}`}
                  disabled={
                    g.priceBronze === null ||
                    g.priceBronze * packs > moneyValue(c.money)
                  }
                  onClick={() => change((d) => buyItem(d, g.id, packs))}
                >
                  Купить
                </button>
              </div>
            </article>
          ))}
        </div>
        {!goods.length && (
          <p className="empty">Товаров по этому запросу нет.</p>
        )}
      </details>
      <Section
        title="Имущество"
        aside={<button onClick={() => setCustom(true)}>Свой предмет</button>}
      >
        <div className="ledger">
          <span>
            При себе{" "}
            <b>
              {loadState.load} / {loadState.capacity}
            </b>
          </span>
          <span>
            <b>{loadState.name}</b>
          </span>
          <span>
            Сила <b>{strengthNames[strengthCategory(scores(c).strength)]}</b>
          </span>
        </div>
        {!rows.length && (
          <p className="empty">
            Вещей пока нет. Приобретите их в магазине или внесите собственный
            предмет.
          </p>
        )}
        {rows.map((item) => {
          const def = itemDefinition(item);
          return (
            <article className="inventory-row" key={item.id}>
              <div className="row-main">
                <button
                  className="text-button"
                  aria-expanded={expanded === item.id}
                  onClick={() =>
                    setExpanded(expanded === item.id ? "" : item.id)
                  }
                >
                  <strong>{item.name}</strong>
                  {item.magic.enchanted && (
                    <span className="badge">зачарован</span>
                  )}
                  {item.primary && <span className="badge">основное</span>}
                  <small>{def.category === "weapon" ? def.training : ""}</small>
                </button>
                <span>×{item.quantity}</span>
                <span className="muted">
                  {carriers.find((x) => x.value === item.location)?.label}
                </span>
                <button
                  className="icon-button"
                  aria-label={`Открыть предмет ${item.name}`}
                  onClick={() =>
                    setExpanded(expanded === item.id ? "" : item.id)
                  }
                >
                  ⋯
                </button>
              </div>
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
                    {c.mode === "creation" && item.purchasePacks > 0 ? (
                      <Num
                        label="Приобретаемых комплектов"
                        value={item.purchasePacks}
                        min={0}
                        disabled={["animal", "transport"].includes(
                          def.category,
                        )}
                        onChange={(n) =>
                          change((d) => changePurchasePacks(d, item.id, n))
                        }
                      />
                    ) : (
                      <Num
                        label="Количество единиц"
                        value={item.quantity}
                        min={0}
                        step="any"
                        onChange={(n) =>
                          edit(item.id, (x) => {
                            x.quantity = n;
                          })
                        }
                      />
                    )}
                    <Select
                      label="Местонахождение вещи"
                      value={item.location}
                      options={carriers}
                      onChange={(s) =>
                        edit(item.id, (x) => {
                          x.location = s;
                          if (s !== "self") {
                            x.equipped = false;
                            x.primary = false;
                          }
                        })
                      }
                    />
                    {def.category === "weapon" && (
                      <Select
                        label="Хват оружия"
                        value={item.hands}
                        options={[
                          { value: "one", label: "Одна рука" },
                          { value: "two", label: "Две руки" },
                        ]}
                        onChange={(s) =>
                          edit(item.id, (x) => {
                            x.hands = s as "one" | "two";
                          })
                        }
                      />
                    )}
                  </div>
                  <div className="toolbar">
                    <Check
                      label="Экипирован / используется"
                      value={item.equipped}
                      disabled={item.location !== "self"}
                      onChange={(v) => change((d) => equip(d, item.id, v))}
                    />
                    {def.category === "weapon" && (
                      <button
                        disabled={item.primary || item.catalogId === "javelins"}
                        onClick={() => change((d) => makePrimary(d, item.id))}
                      >
                        Выбрать основным оружием
                      </button>
                    )}
                    {def.id === "waterskin" && (
                      <Check
                        label="Бурдюки наполнены"
                        value={item.full}
                        onChange={(v) =>
                          edit(item.id, (x) => {
                            x.full = v;
                          })
                        }
                      />
                    )}
                  </div>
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
                    <MagicItemEditor
                      item={item}
                      edit={(fn) => edit(item.id, fn)}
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
                            ["shortsword", "bastard", "greatsword"].includes(
                              x.id,
                            ),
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
                        `Нагрузка за комплект: ${def.load ?? "определяется по перевозке"}`}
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
                    <p className="hint">
                      Для согласованной совместной переноски громоздкого груза
                      отметьте дополнительных носильщиков. Нагрузка вещи делится
                      поровну с округлением вверх для каждого.
                    </p>
                    {carriers
                      .filter(
                        (x) =>
                          x.value !== item.location && x.value !== "stashed",
                      )
                      .map((carrier) => (
                        <Check
                          key={carrier.value}
                          label={`Совместно несёт: ${carrier.label}`}
                          value={item.sharedWith.includes(carrier.value)}
                          onChange={(v) =>
                            edit(item.id, (x) => {
                              x.sharedWith = v
                                ? [...x.sharedWith, carrier.value]
                                : x.sharedWith.filter(
                                    (y) => y !== carrier.value,
                                  );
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
                  <Rule
                    title="Свойства предмета"
                    body={def.body || "Особые свойства в каталоге не указаны."}
                    line={def.line}
                  />
                  <div className="toolbar">
                    {c.mode === "creation" ? (
                      <button
                        onClick={() =>
                          change((d) => returnPurchase(d, item.id))
                        }
                      >
                        Убрать и вернуть стоимость покупки
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() =>
                            edit(item.id, (x) => {
                              x.quantity = Math.max(0, x.quantity - 1);
                              if (x.quantity === 0) {
                                x.status = "used";
                                x.equipped = false;
                                x.primary = false;
                              }
                            })
                          }
                        >
                          Израсходовать 1
                        </button>
                        <button
                          onClick={() => {
                            setSale(item.id);
                            setSalePrice(0);
                          }}
                        >
                          Продать / передать
                        </button>
                        {item.quantity > 1 && (
                          <button
                            onClick={() =>
                              change((d) => {
                                const original = d.items.find(
                                  (x) => x.id === item.id,
                                )!;
                                original.quantity--;
                                const part = structuredClone(original);
                                part.id = newId();
                                part.quantity = 1;
                                part.primary = false;
                                part.paidBronze = 0;
                                part.purchasePacks = 0;
                                d.items.push(part);
                              })
                            }
                          >
                            Отделить одну единицу
                          </button>
                        )}
                        <button
                          onClick={() =>
                            edit(item.id, (x) => {
                              x.status = "lost";
                              x.equipped = false;
                              x.primary = false;
                            })
                          }
                        >
                          Отметить потерю
                        </button>
                        <button
                          onClick={() =>
                            edit(item.id, (x) => {
                              x.status = "destroyed";
                              x.equipped = false;
                              x.primary = false;
                            })
                          }
                        >
                          Уничтожен
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </article>
          );
        })}
        {c.items.some((x) => x.status !== "owned") && (
          <details>
            <summary>Израсходованное, потерянное и переданное</summary>
            {c.items
              .filter((x) => x.status !== "owned")
              .map((x) => (
                <p key={x.id}>
                  {x.name} —{" "}
                  {
                    (
                      {
                        used: "израсходован",
                        lost: "потерян",
                        given: "передан",
                        destroyed: "уничтожен",
                      } as Record<string, string>
                    )[x.status]
                  }{" "}
                  <button
                    onClick={() =>
                      edit(x.id, (v) => {
                        v.status = "owned";
                        if (v.quantity === 0) v.quantity = 1;
                      })
                    }
                  >
                    Вернуть в имущество
                  </button>
                </p>
              ))}
          </details>
        )}
      </Section>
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
              options={Object.entries(categoryNames).map(([value, label]) => ({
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
                  id: newId(),
                  catalogId: "custom",
                  custom: definition,
                  name,
                  quantity: 1,
                  location: "self",
                  equipped: false,
                  primary: false,
                  hands: "one",
                  status: "owned",
                  paidBronze: 0,
                  purchasePacks: 0,
                  full: false,
                  loadOverride: null,
                  magic: magicProperties(),
                  notes: body,
                  sharedWith: [],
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
            Цена продажи определяется отдельно. Ноль означает передачу без
            оплаты.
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
  const p = item.magic;
  const [selectedFormula, setSelectedFormula] = useState(catalogs.spells[0].id);
  return (
    <details className="magic-item">
      <summary>
        Зачарование{p.B ? ` · Б +${p.B}` : ""}
        {p.M ? ` · М +${p.M}` : ""}
        {p.gift ? " · " + p.gift : ""}
      </summary>
      <div className="fields three">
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
        <Num
          label="М: защита от Чар"
          value={p.M}
          onChange={(n) =>
            edit((x) => {
              x.magic.M = n;
            })
          }
        />
        <Num
          label="Отдельная прибавка к БА"
          value={p.attack}
          onChange={(n) =>
            edit((x) => {
              x.magic.attack = n;
            })
          }
        />
        <Num
          label="Отдельная прибавка к БЗ"
          value={p.defense}
          onChange={(n) =>
            edit((x) => {
              x.magic.defense = n;
            })
          }
        />
        <Num
          label="Прибавка к спасброскам"
          value={p.save}
          onChange={(n) =>
            edit((x) => {
              x.magic.save = n;
            })
          }
        />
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
        <Field
          label="Дар предмета"
          value={p.gift}
          onChange={(s) =>
            edit((x) => {
              x.magic.gift = s;
            })
          }
        />
        <Field
          label="Материал"
          value={p.material}
          onChange={(s) =>
            edit((x) => {
              x.magic.material = s;
            })
          }
        />
        <Field
          label="Принадлежность предмета"
          value={p.affiliation}
          onChange={(s) =>
            edit((x) => {
              x.magic.affiliation = s;
            })
          }
        />
        <Field
          label="Запрет"
          value={p.ban}
          onChange={(s) =>
            edit((x) => {
              x.magic.ban = s;
            })
          }
        />
        <Field
          label="Прежний владелец"
          value={p.owner}
          onChange={(s) =>
            edit((x) => {
              x.magic.owner = s;
            })
          }
        />
        <Field
          label="Цель клинка / предназначение"
          value={p.purpose}
          onChange={(s) =>
            edit((x) => {
              x.magic.purpose = s;
            })
          }
        />
      </div>
      <p>
        Воля меча: {p.will}. Признание наследника не отменяет воли и запрета.
      </p>
      <Select
        label="Помощь при накоплении Напряжения"
        value={p.poolKind}
        onChange={(s) =>
          edit((x) => {
            x.magic.poolKind = s as typeof p.poolKind;
          })
        }
        options={[
          { value: "none", label: "Применения с фиксированным поглощением" },
          { value: "fixed", label: "Отдельный фиксированный запас" },
          { value: "half", label: "Половина личного Предела" },
          { value: "fifth", label: "20% личного Предела" },
          { value: "tenth", label: "10% личного Предела" },
          { value: "lotus", label: "Лотос: 6 + 20% от (Предел + 6)" },
        ]}
      />
      <div className="fields three">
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
      <Rule title="Читать свойства" body={p.notes} />
      <Select
        label="Формула, заключённая в предмете"
        value={selectedFormula}
        onChange={setSelectedFormula}
        options={catalogs.spells.map((x) => ({ value: x.id, label: x.name }))}
      />
      <button
        onClick={() =>
          edit((x) => {
            if (!x.magic.formulaIds.includes(selectedFormula))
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
              label: `Базовая стоимость ${mode.cost}; ${mode.rounds} раунд.`,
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
