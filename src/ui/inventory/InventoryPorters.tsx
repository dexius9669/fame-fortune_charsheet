import { useState, type ReactNode } from "react";
import { newId, type Item } from "../../model/character";
import { carrierLoads, personCarrier } from "../../engine/equipment";
import { Field, Num, Section, Select, type ScreenProps } from "../shared";
import { porterLoadText } from "./presentation";
import { PorterRemovalDialog } from "./PorterRemovalDialog";

/**
 * XVIII-09: одна строка на человека. Имя, заметка и необязательная Вместимость;
 * груз и монеты ведутся действующими переносом и кошельком.
 */
export function InventoryPorters({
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
  const [name, setName] = useState("");
  const [edit, setEdit] = useState("");
  const [cargoOpen, setCargoOpen] = useState<string[]>([]);
  const [removing, setRemoving] = useState("");
  const porters = carrierLoads(c).filter((x) => personCarrier(x.kind));
  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  return (
    <>
      <Section title="Носильщики">
        <div className="fields">
          <Field
            label="Имя носильщика"
            value={name}
            placeholder="Илья"
            onChange={setName}
          />
        </div>
        <button
          className="primary"
          disabled={!name.trim()}
          onClick={() => {
            change((d) => {
              d.companions.push({
                id: newId(),
                name: name.trim(),
                kind: "companion",
                capacity: 0,
                speed: 0,
                roundSpeed: 0,
                feed: 0,
                water: 0,
                presence: "party",
                rider: false,
                passengers: 0,
                coins: { gold: 0, silver: 0, bronze: 0 },
                notes: "",
              });
            });
            setName("");
          }}
        >
          Добавить носильщика
        </button>
        {porters.map((x) => {
          const cargo = rows.filter(
            (v) => v.location === x.id && !v.containerId,
          );
          return (
            <article key={x.id} className="porter-row" data-porter={x.id}>
              <div className="porter-line">
                <strong className="porter-name">{x.name}</strong> ·{" "}
                <span className="porter-load">{porterLoadText(x)}</span>{" "}
                <span className="status-badge">
                  {x.present
                    ? "В отряде"
                    : x.presence === "camp"
                      ? "В лагере"
                      : "Отсутствует"}
                </span>
              </div>
              <div className="porter-actions">
                <button
                  aria-expanded={cargoOpen.includes(x.id)}
                  aria-controls={`porter-cargo-${x.id}`}
                  onClick={() => setCargoOpen((open) => toggle(open, x.id))}
                >
                  Груз · {x.load}
                </button>
                <button
                  aria-expanded={edit === x.id}
                  aria-controls={`porter-edit-${x.id}`}
                  onClick={() => setEdit(edit === x.id ? "" : x.id)}
                >
                  Изменить
                </button>
                <button
                  className="danger-button"
                  onClick={() => setRemoving(x.id)}
                >
                  Удалить носильщика
                </button>
              </div>
              <div
                id={`porter-edit-${x.id}`}
                className="porter-edit"
                hidden={edit !== x.id}
              >
                {edit === x.id && (
                  <>
                    <div className="fields two">
                      <Field
                        label="Имя"
                        value={x.name}
                        onChange={(s) =>
                          change((d) => {
                            d.companions.find((a) => a.id === x.id)!.name = s;
                          })
                        }
                      />
                      <Num
                        label="Вместимость носильщика"
                        value={x.capacity}
                        min={0}
                        step="any"
                        onChange={(n) =>
                          change((d) => {
                            d.companions.find((a) => a.id === x.id)!.capacity =
                              n;
                          })
                        }
                      />
                      <Select
                        label="Присутствие носильщика"
                        value={x.presence ?? "party"}
                        options={[
                          { value: "party", label: "В отряде" },
                          { value: "camp", label: "В лагере" },
                          { value: "away", label: "Отсутствует" },
                        ]}
                        onChange={(s) =>
                          change((d) => {
                            d.companions.find((a) => a.id === x.id)!.presence =
                              s as "party" | "camp" | "away";
                          })
                        }
                      />
                    </div>
                    <Field
                      label="Заметка носильщика"
                      value={x.notes}
                      multiline
                      onChange={(s) =>
                        change((d) => {
                          d.companions.find((a) => a.id === x.id)!.notes = s;
                        })
                      }
                    />
                  </>
                )}
              </div>
              <div
                id={`porter-cargo-${x.id}`}
                className="porter-cargo"
                hidden={!cargoOpen.includes(x.id)}
              >
                <h4>Груз · {x.load}</h4>
                {renderStock(cargo)}
                {!cargo.length && (
                  <p className="empty">
                    Груза нет. Используйте «Переложить» у вещи.
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </Section>
      {removing && (
        <PorterRemovalDialog
          {...props}
          key={removing}
          id={removing}
          carriers={carriers}
          close={() => setRemoving("")}
        />
      )}
    </>
  );
}
