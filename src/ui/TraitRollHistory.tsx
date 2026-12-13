import { traits, traitNames } from "../model/character";
import { sum } from "../engine/core";
import type { ScreenProps } from "./shared";

export function TraitRollHistory({ c }: { c: ScreenProps["c"] }) {
  return (
    <details className="trait-roll-history">
      <summary>Первоначальные броски</summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Черта</th>
              <th>Первоначальный бросок</th>
              <th>Принятое значение</th>
            </tr>
          </thead>
          <tbody>
            {traits.map((t) => (
              <tr key={t}>
                <th>{traitNames[t]}</th>
                <td>
                  {c.generation.traitRolls[t]
                    ? `${c.generation.traitRolls[t]!.join(" + ")} = ${sum(c.generation.traitRolls[t]!)}`
                    : "Бросок не выполнен"}
                </td>
                <td>{c.traits.base[t]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Принятое исходное значение не включает возрастные потери, постоянные и
        временные поправки.
      </p>
    </details>
  );
}
