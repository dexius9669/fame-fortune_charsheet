import { useState } from "react";
import type { Character } from "../model/character";
import { plus } from "../engine/core";
import {
  checkModifiers,
  madnessForm,
  moraleOutcome,
  panicOutcome,
  sanityOutcome,
} from "../engine/checks";
import {
  activeSaveBonuses,
  saveContextLabels,
  saveContextSources,
  savingBonus,
  specificSavingBonus,
  type SaveContext,
  type SaveSource,
} from "../engine/magic-items";
import { activeNaturalMaterialEffects } from "../engine/natural-materials";
import { Select } from "./shared";

const moraleRows = [
  [
    "12 и выше",
    moraleOutcome(12),
    "В следующем раунде отряд действует раньше и получает +1 к БА.",
  ],
  ["10–11", moraleOutcome(10), ""],
  [
    "7–9",
    moraleOutcome(7),
    "Допустимы только атаки для обороны; наступление и преследование запрещены.",
  ],
  [
    "5–6",
    moraleOutcome(5),
    "Отряд отступает; допустимы действия, обеспечивающие отход.",
  ],
  [
    "4 и менее",
    "Паника",
    "Каждый участник определяет реакцию по таблице Паники.",
  ],
] as const;

const panicRows = [
  [
    "1",
    panicOutcome(1),
    "Бросает вещи из рук и бежит. Если бежать некуда: +1 к БА, противники получают +3 к БА. Подготовка магии вдвое дольше, −2 к встречным броскам дуэли.",
  ],
  [
    "2–4",
    panicOutcome(2),
    "Замирает, пятится или закрывается. Атаковать и готовить магию нельзя; допустимы защита, зов о помощи и самосохранение.",
  ],
  [
    "5",
    panicOutcome(5),
    "Атакует в ближнем бою, наносит двойные ранения и игнорирует Ослабление. Готовить магию нельзя, погибает на пределе ранений.",
  ],
  ["6", panicOutcome(6), "Индивидуальная проверка Рассудка."],
] as const;

const forms = [5, 4, 3, 2, 1].map(
  (roll) => [roll === 5 ? "5–6" : String(roll), madnessForm(roll)] as const,
);

const defaultCharmContexts = new Set<SaveContext>([
  "enchantment",
  "hatred",
  "memory",
]);
export function Checks({ c }: { c: Character }) {
  const m = checkModifiers(c);
  const [saveContext, setSaveContext] = useState<SaveContext>("magic");
  const [saveSource, setSaveSource] = useState<SaveSource | "">("");
  const source =
    saveSource || (defaultCharmContexts.has(saveContext) ? "charm" : "other");
  const contextual = savingBonus(c, saveContext, source);
  const specific = specificSavingBonus(c, saveContext);
  const generalMagic = specificSavingBonus(c, "magic");
  const contextualSources = saveContextSources(c, saveContext, source);
  const contextBonuses = activeSaveBonuses(c);
  const materials = activeNaturalMaterialEffects(c);
  const sourceOptions =
    saveContext === "lightning"
      ? [
          { value: "charm", label: "Чары «Молния»" },
          { value: "other", label: "Иной источник электричества" },
        ]
      : saveContext === "madness"
        ? [
            { value: "charm", label: "Чары «Безумие»" },
            { value: "other", label: "Иной источник безумия" },
          ]
        : [
            { value: "charm", label: "Чары" },
            { value: "other", label: "Иной источник" },
          ];
  return (
    <details className="section details checks">
      <summary>Проверки: спасброски, Мораль и Рассудок</summary>
      <div className="memo-grid">
        <section className="memo">
          <h3>Спасбросок</h3>
          <table className="memo-table memo-table--numeric">
            <thead>
              <tr>
                <th scope="col">Проверка</th>
                <th scope="col">Поправка</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Уклонение</td>
                <td>{plus(m.saveArmor)}</td>
              </tr>
              <tr>
                <td>Яды и болезни</td>
                <td>{m.saveHealth === null ? "Рефери" : plus(m.saveHealth)}</td>
              </tr>
              <tr>
                <td>Против Чар</td>
                <td>{plus(m.saveMagic)}</td>
              </tr>
            </tbody>
          </table>
          <p className="hint">Ситуативные поправки определяет Рефери.</p>
          <Select
            label="Ситуативный спасбросок"
            value={saveContext}
            onChange={(s) => {
              setSaveContext(s as SaveContext);
              setSaveSource("");
            }}
            options={saveContextLabels.map((x) => ({
              value: x.context,
              label: x.label,
            }))}
          />
          <Select
            label="Источник воздействия"
            value={source}
            onChange={(s) => setSaveSource(s as SaveSource)}
            options={sourceOptions}
          />
          <p role="status">
            Ситуативный спасбросок ·{" "}
            {saveContextLabels.find((x) => x.context === saveContext)?.label}:
            поправка {plus(contextual.bonus)}
            {contextual.immune ? " · Невосприимчивость" : ""}.
            {contextualSources.length > 0 &&
              ` Источник: ${contextualSources.join(" · ")}.`}
            {contextual.bonus !== specific.bonus && generalMagic.bonus > 0 && (
              <>
                {" "}
                Отдельное свойство: {plus(specific.bonus)}; общая защита от
                Чар: {plus(generalMagic.bonus)}; итог: {plus(contextual.bonus)}.
              </>
            )}
          </p>
          {contextBonuses.length > 0 && (
            <>
              <h4>Активные ситуативные спасброски</h4>
              <ul>
                {contextBonuses.map((x) => (
                  <li key={x.context}>
                    {x.label}: {plus(x.bonus)}
                    {x.immune ? " · Невосприимчивость" : ""}
                    {x.source ? ` · Источник: ${x.source}` : ""}
                  </li>
                ))}
              </ul>
            </>
          )}
          {materials.length > 0 && (
            <>
              <h4>Активные свойства природных материалов</h4>
              <ul>
                {materials.map((x) => (
                  <li key={x.id}>
                    <b>{x.name}</b>: {x.summary}
                  </li>
                ))}
              </ul>
            </>
          )}
          <table className="memo-table memo-table--results">
            <thead>
              <tr>
                <th scope="col">2к6</th>
                <th scope="col">Результат</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>2</td>
                <td>Хуже не представить</td>
              </tr>
              <tr>
                <td>3–5</td>
                <td>Провал</td>
              </tr>
              <tr>
                <td>6–8</td>
                <td>Успех большой ценой или трудным выбором</td>
              </tr>
              <tr>
                <td>9–11</td>
                <td>Успех</td>
              </tr>
              <tr>
                <td>12</td>
                <td>Лучше не представить</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="memo">
          <h3>Мораль</h3>
          <p>
            2к6 + поправка командира + обстоятельства. Для одиночного Персонажа
            — собственная поправка. Без командира — 0. Поправка Храбрости:{" "}
            <b className="no-wrap">{plus(m.morale)}</b>.
          </p>
          <table className="memo-table memo-table--results">
            <thead>
              <tr>
                <th scope="col">Результат</th>
                <th scope="col">Мораль</th>
              </tr>
            </thead>
            <tbody>
              {moraleRows.map(([total, outcome, effect]) => (
                <tr key={total}>
                  <td className="no-wrap">{total}</td>
                  <td>
                    <b>{outcome}</b>
                    {effect && <small>{effect}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4>Паника · к6</h4>
          <table className="memo-table memo-table--results">
            <thead>
              <tr>
                <th scope="col">к6</th>
                <th scope="col">Реакция</th>
              </tr>
            </thead>
            <tbody>
              {panicRows.map(([roll, reaction, effect]) => (
                <tr key={roll}>
                  <td className="no-wrap">{roll}</td>
                  <td>
                    <b>{reaction}</b>
                    {effect && <small>{effect}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="memo">
          <h3>Рассудок</h3>
          <p>
            2к6 + поправка собственной Храбрости + обстоятельства. Поправка
            Храбрости: <b className="no-wrap">{plus(m.sanity)}</b>.
          </p>
          <table className="memo-table memo-table--results">
            <thead>
              <tr>
                <th scope="col">Результат</th>
                <th scope="col">Последствие</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="no-wrap">8 и выше</td>
                <td>
                  {sanityOutcome(8)}: игрок выбирает бегство, страх или
                  оцепенение.
                </td>
              </tr>
              <tr>
                <td className="no-wrap">7 и менее</td>
                <td>
                  Безумие. Рефери тайно определяет срок: на 2к6 10+ — к6 часов,
                  иначе — к6 дней.
                </td>
              </tr>
            </tbody>
          </table>
          <details>
            <summary>Формы Безумия · к6</summary>
            <table className="memo-table memo-table--results">
              <thead>
                <tr>
                  <th scope="col">к6</th>
                  <th scope="col">Форма</th>
                </tr>
              </thead>
              <tbody>
                {forms.map(([roll, name]) => (
                  <tr key={roll}>
                    <td className="no-wrap">{roll}</td>
                    <td>{name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>

        <section className="memo">
          <h3>Восстановление</h3>
          <dl className="memo-recovery">
            <dt>Мораль отряда</dt>
            <dd>
              После выхода из опасности, подкрепления или восстановления
              командования — проверка Морали в начале следующего раунда: 7+ —
              управление восстановлено, 6 и менее — отступление продолжается.
            </dd>
            <dt>Отдельный Персонаж</dt>
            <dd>
              В начале раунда после обязательного действия и благоприятной
              перемены — индивидуальная проверка Морали: 7+ — Паника
              прекращается, 6 и менее — продолжается. После бегства −2.
            </dd>
          </dl>
        </section>
      </div>
    </details>
  );
}
