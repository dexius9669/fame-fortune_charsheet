import type { MouseEvent } from "react";

export function SheetMenu({
  onExport,
  onOpenFile,
  onNew,
  onBlank,
  onClear,
}: {
  onExport: () => void;
  onOpenFile: () => void;
  onNew: () => void;
  onBlank: () => void;
  onClear: () => void;
}) {
  const closeActionMenu = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button"))
      event.currentTarget.closest("details")?.removeAttribute("open");
  };
  return (
    <details className="action-menu character-menu">
      <summary aria-label="Действия персонажа">Действия</summary>
      <div className="action-menu-panel" onClick={closeActionMenu}>
        <button onClick={onExport}>Экспорт JSON</button>
        <button onClick={onOpenFile}>Открыть персонажа из JSON</button>
        <button onClick={onNew}>Создать персонажа</button>
        <button onClick={onBlank}>Пустой лист</button>
        <button onClick={onClear}>Очистить лист</button>
      </div>
    </details>
  );
}
