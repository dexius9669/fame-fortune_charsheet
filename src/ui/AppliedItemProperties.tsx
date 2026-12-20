import { appliedItemProperties } from "../engine/magic/item-properties";
import { Num, Section, type ScreenProps } from "./shared";

/** Properties that actually apply from worn enchanted items; full cards stay in inventory. */
export function AppliedItemProperties({
  c,
  change,
}: Pick<ScreenProps, "c" | "change"> & { notice?: ScreenProps["notice"] }) {
  const entries = appliedItemProperties(c);
  if (!entries.length) return null;
  return (
    <Section title="Применяемые свойства предметов">
      <div className="applied-items">
        {entries.map((entry) => (
          <article
            key={entry.itemId}
            className="applied-item"
            data-applied-item={entry.itemId}
          >
            <div className="applied-item-head">
              <strong>{entry.propertyName}</strong>
              <span className="micro">Источник: {entry.itemName}</span>
            </div>
            {entry.pool && (
              <div className="applied-item-resource">
                <p>
                  Отдельный запас Напряжения: {entry.pool.used} /{" "}
                  {entry.pool.max}. Доступно:{" "}
                  {Number.isFinite(entry.pool.available)
                    ? entry.pool.available
                    : "∞"}
                  .
                </p>
                <Num
                  label="Накоплено в предмете"
                  value={entry.pool.used}
                  min={0}
                  onChange={(n) =>
                    change((d) => {
                      const item = d.items.find((x) => x.id === entry.itemId);
                      if (item) item.magic.poolUsed = n;
                    })
                  }
                />
              </div>
            )}
            {entry.uses && (
              <div className="applied-item-resource">
                <p>
                  Применений с фиксированным поглощением: {entry.uses.left} /{" "}
                  {entry.uses.max}. Поглощение: {entry.uses.absorbs}.
                </p>
                <Num
                  label="Осталось применений"
                  value={entry.uses.left}
                  min={0}
                  max={entry.uses.max}
                  onChange={(n) =>
                    change((d) => {
                      const item = d.items.find((x) => x.id === entry.itemId);
                      if (item) item.magic.usesLeft = n;
                    })
                  }
                />
              </div>
            )}
          </article>
        ))}
      </div>
    </Section>
  );
}
