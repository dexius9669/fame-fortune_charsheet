import { HarnessControl } from "../ExpeditionControls";
import {
  assignHarness,
  harnessRule,
  companionAssignment,
  setCompanionAssignment,
  releaseHarness,
} from "../../engine/expedition";
import { useState } from "react";
import { type Item } from "../../model/character";
import {
  carrierLoads,
  inventoryName,
  isAccessible,
  mountCarrier,
  personCarrier,
} from "../../engine/equipment";
import {
  Check,
  Field,
  Num,
  Section,
  Select,
  type ScreenProps,
} from "../shared";
import { count, hexText, itemText } from "../text";
import type { ReactNode } from "react";
import { burdenName } from "./presentation";
import { MountCarrierDialog } from "./MountCarrierDialog";
import { CarrierRemovalDialog } from "./CarrierRemovalDialog";
import { AnimalFeedDialog } from "./AnimalFeedDialog";
export function InventoryCarriers({
  carriers,
  rows,
  renderStock,
  ...props
}: ScreenProps & {
  carriers: { value: string; label: string }[];
  rows: Item[];
  renderStock: (items: Item[]) => ReactNode;
}) {
  const { c, change } = props;
  const creation = c.mode === "creation";
  const [harness, setHarness] = useState(""),
    [mount, setMount] = useState(""),
    [removing, setRemoving] = useState(""),
    [feed, setFeed] = useState(""),
    [cargoOpen, setCargoOpen] = useState<string[]>([]);
  // XVIII-09: люди ведутся в разделе «Носильщики», не в карточках животных.
  const loads = carrierLoads(c).filter((x) => !personCarrier(x.kind));
  const cargoOf = (id: string) => {
    const direct = rows.filter((v) => v.location === id);
    const directIds = new Set(direct.map((v) => v.id));
    return [
      ...direct,
      ...rows.filter(
        (v) => v.containerId && directIds.has(v.containerId) && !directIds.has(v.id),
      ),
    ];
  };
  return (
    <>
      {loads.length > 0 && (
        <Section title="Животные и транспорт">
          {loads.map((x) =>
            creation ? (
              <article
                key={x.id}
                className="carrier-card carrier-short"
                data-carrier={x.id}
              >
                <div className="carrier-head">
                  <h3>{x.name}</h3>
                  <span className="status-badge">
                    {x.present
                      ? "В отряде"
                      : x.presence === "camp"
                        ? "В лагере"
                        : "Отсутствует"}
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
                </p>
                {cargoOf(x.id).length > 0 && (
                  <p className="carrier-cargo-line">
                    Груз:{" "}
                    {cargoOf(x.id)
                      .map((v) => `${inventoryName(v)} ×${v.quantity}`)
                      .join(" · ")}
                  </p>
                )}
              </article>
            ) : (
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
                  Вода <b>{count(x.water, "бурдюк", "бурдюка", "бурдюков")}</b>{" "}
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
                        }}
                      >
                        Записать полученный корм
                      </button>
                    )}
                    <button
                      className="danger-button"
                      onClick={() => {
                        setRemoving(x.id);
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
                    label="Имя животного или транспорта"
                    value={x.name}
                    onChange={(s) =>
                      change((d) => {
                        d.companions.find((a) => a.id === x.id)!.name = s;
                      })
                    }
                  />
                  <Select
                    label="Присутствие животного или транспорта"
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
                    label="Назначение животного или транспорта"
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
                      ["capacity", "Вместимость животного или транспорта"],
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
                      label={`${{ gold: "Золотые", silver: "Серебряные", bronze: "Бронзовые" }[metal]} монеты животного или транспорта`}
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
                  label="Состояние и заметки животного или транспорта"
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
            ),
          )}
        </Section>
      )}
      {harness && (
        <HarnessControl {...props} id={harness} close={() => setHarness("")} />
      )}
      {mount && (
        <MountCarrierDialog
          {...props}
          key={mount}
          id={mount}
          close={() => setMount("")}
        />
      )}
      {removing && (
        <CarrierRemovalDialog
          {...props}
          key={removing}
          id={removing}
          carriers={carriers}
          close={() => setRemoving("")}
        />
      )}
      {feed && (
        <AnimalFeedDialog
          {...props}
          key={feed}
          id={feed}
          close={() => setFeed("")}
        />
      )}
    </>
  );
}
