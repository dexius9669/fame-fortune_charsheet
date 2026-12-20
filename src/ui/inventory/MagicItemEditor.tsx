import { roundText } from "../text";
import { useState } from "react";
import { catalogs } from "../../data";
import { type Item } from "../../model/character";
import { itemDefinition } from "../../engine/equipment";
import { dedicatedWeaponBonus, weaponAnnualCost } from "../../engine/magic";
import { Check, Field, Num, Select } from "../shared";

export function MagicItemEditor({
  item,
  edit,
}: {
  item: Item;
  edit: (fn: (item: Item) => void) => void;
}) {
  const definition = itemDefinition(item),
    p = item.magic,
    category = definition.category,
    weapon = category === "weapon",
    waterskin = definition.id === "waterskin";
  const dedicationTarget = (p.dedicationTarget ?? "").trim();
  const dedicated = !!dedicationTarget && p.B > 0;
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
      {weapon && (
        <>
          <Field
            label="Посвящение оружия: цель, вид или принадлежность"
            value={p.dedicationTarget ?? ""}
            onChange={(s) =>
              edit((x) => {
                x.magic.dedicationTarget = s;
              })
            }
          />
          {p.B > 0 && (
            <p className="hint">
              Годовой учёт прибавки Б: {weaponAnnualCost(p.B, false)}
              {dedicated
                ? ` · посвящённая: против «${dedicationTarget}» Б +${dedicatedWeaponBonus(p.B, true)}, против остальных Б +${dedicatedWeaponBonus(p.B, false)}; годовой учёт ${weaponAnnualCost(p.B, true)}`
                : " · посвящение удваивает прибавку против избранных противников и годовую стоимость"}
              .
            </p>
          )}
        </>
      )}
      <Field
        label="Бытовое зачарование: постоянное свойство (заметка)"
        value={p.household ?? ""}
        onChange={(s) =>
          edit((x) => {
            x.magic.household = s;
          })
        }
      />
      {waterskin && (
        <Check
          label="Бурдюк вмещает два дневных запаса воды (назначенная стоимость 5)"
          value={p.householdWater === true}
          onChange={(v) =>
            edit((x) => {
              x.magic.householdWater = v;
            })
          }
        />
      )}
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
