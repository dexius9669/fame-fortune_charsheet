import { inheritanceMoney, rollInheritance } from "../engine/inheritance";
import { formatMoney } from "../engine/core";
import { equip } from "../engine/equipment";
import { Check, Field, Section, type ScreenProps } from "./shared";
import { MagicItemEditor } from "./Inventory";

export function Inheritance({ c, change }: ScreenProps) {
  const inheritance = c.generation.inheritance,
    items = c.items.filter((x) =>
      inheritance.itemIds.length
        ? inheritance.itemIds.includes(x.id)
        : x.magic.enchanted && x.paidBronze === 0,
    );
  return (
    <Section title="Наследство">
      {!inheritance.checked && (
        <p>
          Проверка доступна только при однократном удвоении возраста до
          завершения создания. При 8+ наследство получено; результат 7 зависит
          от возраста.
        </p>
      )}
      {!inheritance.checked && (
        <button
          className="primary"
          disabled={!c.generation.doubled || inheritance.checked}
          onClick={() => change((d) => rollInheritance(d))}
        >
          {inheritance.checked
            ? "Проверка уже проведена"
            : "Провести одну проверку наследства"}
        </button>
      )}
      {!c.generation.doubled && (
        <p className="hint">
          Возраст не удваивался: права на проверку наследства нет.
        </p>
      )}
      {inheritance.checked && (
        <>
          <h3>
            {inheritance.received
              ? "Наследство получено"
              : inheritance.pending
                ? "Требуется решение Рефери"
                : "Наследства нет"}
          </h3>
          <p>
            Возраст при проверке: {inheritance.age}; категория:{" "}
            {inheritance.category ?? "—"}.
          </p>
          <details>
            <summary>Все броски наследства</summary>
            <table>
              <thead>
                <tr>
                  <th>Проверка</th>
                  <th>Кости</th>
                </tr>
              </thead>
              <tbody>
                {inheritance.rolls.map((r, i) => (
                  <tr key={i}>
                    <td>{r.label}</td>
                    <td>{r.dice.join(" + ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
      {inheritance.received && (
        <>
          <ul>
            {items.map((x) => (
              <li key={x.id}>{x.name}</li>
            ))}
            {inheritanceMoney(c) > 0 && (
              <li>{formatMoney(inheritanceMoney(c))}</li>
            )}
          </ul>
          <p className="hint">
            Имущество и деньги уже добавлены. Вы можете выбрать образование с
            учётом наследства.
          </p>
        </>
      )}
      {inheritance.received && (
        <div className="fields two">
          <Field
            label="Прежний владелец наследства"
            value={inheritance.owner}
            onChange={(s) =>
              change((d) => {
                d.generation.inheritance.owner = s;
              })
            }
          />
          <Field
            label="Обстоятельства получения наследства"
            value={inheritance.circumstances}
            multiline
            onChange={(s) =>
              change((d) => {
                d.generation.inheritance.circumstances = s;
              })
            }
          />
        </div>
      )}
      {inheritance.pending && (
        <div className="warning">
          <p>{inheritance.pending}</p>
          <Field
            label="Решение Рефери по исключению наследства"
            value={inheritance.resolution}
            multiline
            onChange={(s) =>
              change((d) => {
                d.generation.inheritance.resolution = s;
              })
            }
          />
          <p className="hint">
            Согласованное имущество добавляется отдельно. Приложение не заменяет
            выпавшую награду произвольным результатом.
          </p>
        </div>
      )}
      {items.map((item) => (
        <div key={item.id} className="inheritance-item">
          <h3>{item.name}</h3>
          <Check
            label="Носить унаследованный предмет"
            value={item.equipped}
            onChange={(v) =>
              change((d) => {
                equip(d, item.id, v);
              })
            }
          />
          <details>
            <summary>Подробнее: свойства и профиль предмета</summary>
            <MagicItemEditor
              item={item}
              edit={(fn) =>
                change((d) => {
                  fn(d.items.find((x) => x.id === item.id)!);
                })
              }
            />
          </details>
        </div>
      ))}
    </Section>
  );
}
