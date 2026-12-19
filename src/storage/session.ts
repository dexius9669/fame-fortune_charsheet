import {
  STORAGE_KEY,
  StorageConflict,
  loadLocalSave,
  readLegacyAuxiliary,
  saveLocalSave,
  storedRevision,
  validateCharacter,
  legacyCharacter,
  type LocalLoad,
  type LegacySelection,
} from ".";
import type { Character } from "../model/character";

type LocalStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type SaveState =
  | "saved"
  | "pending"
  | "error"
  | "conflict"
  | "migration";
export interface SessionSnapshot {
  character: Character | null;
  state: SaveState;
  dirty: boolean;
  message: string;
  recoveryRaw: string;
  warnings: string[];
  pendingMigration: LegacySelection | null;
  migrationDismissed: boolean;
  legacyBackupRaw: string;
  legacyDamagedRaw: string;
  sheetEpoch: number;
}
type Exclusive = (work: () => void) => Promise<void>;
// Web Locks serializes read/check/write across tabs of this origin.
const browserExclusive: Exclusive = async (work) => {
  if (typeof navigator !== "undefined" && navigator.locks)
    await navigator.locks.request(STORAGE_KEY, work);
  else work(); // Optimistic revision + exact raw comparison; see the report's limitation.
};

const damagedMessage =
  "Исходное локальное сохранение повреждено. Скачайте его и явно очистите повреждённую запись. Текущую работу можно экспортировать в JSON.";

/** Memory is authoritative for pending work; the baseline moves only after a successful write. */
export class LocalSession {
  private snapshot: SessionSnapshot;
  private listeners = new Set<() => void>();
  private baseline: string;
  private revision: number;
  private damagedSource = false;
  private writeEpoch = 0;
  private flushing = false;
  private queue: Promise<void> = Promise.resolve();
  constructor(
    private storage?: LocalStore,
    private exclusive: Exclusive = browserExclusive,
  ) {
    const loaded = loadLocalSave(storage);
    const auxiliary = readLegacyAuxiliary(storage);
    this.baseline = "";
    this.revision = 0;
    const initial = this.snapshotFromLoad(loaded, auxiliary, 0);
    this.snapshot = {
      ...initial,
      legacyBackupRaw: auxiliary.backupRaw,
      legacyDamagedRaw: auxiliary.damagedRaw,
    };
    if (loaded.kind === "legacy-auto") void this.flush();
  }
  private snapshotFromLoad(
    loaded: LocalLoad,
    _auxiliary: { backupRaw: string; damagedRaw: string },
    sheetEpoch: number,
  ): SessionSnapshot {
    const base: Omit<
      SessionSnapshot,
      | "character"
      | "state"
      | "dirty"
      | "message"
      | "recoveryRaw"
      | "warnings"
      | "pendingMigration"
      | "migrationDismissed"
      | "sheetEpoch"
    > = { legacyBackupRaw: "", legacyDamagedRaw: "" };
    if (loaded.kind === "saved") {
      this.baseline = loaded.raw;
      this.revision = loaded.save.revision;
      this.damagedSource = false;
      return {
        ...base,
        character: loaded.save.character,
        state: "saved",
        dirty: false,
        message: "",
        recoveryRaw: "",
        warnings: loaded.warnings,
        pendingMigration: null,
        migrationDismissed: false,
        sheetEpoch,
      };
    }
    if (loaded.kind === "legacy-auto") {
      this.baseline = loaded.raw;
      this.revision = loaded.legacy.revision;
      this.damagedSource = false;
      return {
        ...base,
        character: loaded.legacy.characters[0]?.character ?? null,
        state: "pending",
        dirty: true,
        message: "",
        recoveryRaw: "",
        warnings: loaded.warnings,
        pendingMigration: null,
        migrationDismissed: false,
        sheetEpoch,
      };
    }
    if (loaded.kind === "legacy-select") {
      this.baseline = loaded.raw;
      this.revision = loaded.legacy.revision;
      this.damagedSource = false;
      return {
        ...base,
        character: null,
        state: "migration",
        dirty: false,
        message: "",
        recoveryRaw: "",
        warnings: loaded.warnings,
        pendingMigration: loaded.legacy,
        migrationDismissed: false,
        sheetEpoch,
      };
    }
    this.baseline = loaded.raw;
    this.revision = loaded.revision;
    this.damagedSource = loaded.raw !== "";
    return {
      ...base,
      character: null,
      state: "error",
      dirty: false,
      message: loaded.error,
      recoveryRaw: loaded.raw,
      warnings: [],
      pendingMigration: null,
      migrationDismissed: false,
      sheetEpoch,
    };
  }
  getSnapshot = () => this.snapshot;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private publish(patch: Partial<SessionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  private enqueue<T>(task: () => T): Promise<T> {
    let result!: T;
    const run = this.queue
      .then(() => this.exclusive(() => {
        result = task();
      }))
      .then(() => result);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
  edit(update: (current: Character) => Character) {
    const current = this.snapshot.character;
    if (!current) throw new Error("Нет текущего персонажа.");
    if (this.snapshot.pendingMigration)
      throw new Error("Сначала перенесите старое сохранение.");
    const next = update(current); // Failed game operations leave both memory and storage intact.
    this.publish({
      character: next,
      dirty: true,
      state: this.snapshot.state === "saved" ? "pending" : this.snapshot.state,
    });
    if (!["error", "conflict", "migration"].includes(this.snapshot.state))
      void this.flush();
  }
  retry = () => this.flush(true);
  private async flush(retry = false) {
    if (this.flushing || !this.snapshot.dirty) return;
    if (this.snapshot.state === "conflict" && !retry) return;
    if (this.snapshot.pendingMigration) return;
    if (this.damagedSource) {
      this.publish({ state: "error", message: damagedMessage });
      return;
    }
    this.flushing = true;
    const epoch = this.writeEpoch;
    if (retry) this.publish({ state: "pending", message: "" });
    try {
      await this.enqueue(() => {
        if (this.writeEpoch !== epoch) return;
        if (!this.snapshot.dirty || this.snapshot.state !== "pending")
          return;
        const saved = saveLocalSave(
          this.snapshot.character,
          this.revision,
          this.storage,
          { expectedRaw: this.baseline, retireBackup: true },
        );
        this.baseline = JSON.stringify(saved);
        this.revision = saved.revision;
        this.damagedSource = false;
        this.publish({
          character: saved.character,
          dirty: false,
          state: "saved",
          message: "",
          recoveryRaw: "",
          legacyBackupRaw: "",
        });
      });
    } catch (e) {
      this.publish({
        state: e instanceof StorageConflict ? "conflict" : "error",
        message: e instanceof Error ? e.message : String(e),
      });
    } finally {
      this.flushing = false;
      if (this.snapshot.dirty && this.snapshot.state === "pending")
        void this.flush();
    }
  }
  private applyOptimistic(character: Character | null, warnings: string[] = []) {
    if (this.snapshot.pendingMigration)
      throw new Error("Сначала перенесите старое сохранение.");
    this.publish({
      character,
      warnings,
      dirty: true,
      state: this.snapshot.state === "saved" ? "pending" : this.snapshot.state,
      sheetEpoch: this.snapshot.sheetEpoch + 1,
    });
    if (!["error", "conflict", "migration"].includes(this.snapshot.state))
      void this.flush();
  }
  /** New or imported sheet on an empty slot; replacement of an occupied slot commits only after a successful write. */
  async replaceCharacter(
    character: Character,
    options: { warnings?: string[] } = {},
  ): Promise<boolean> {
    if (this.snapshot.pendingMigration) {
      this.publish({ migrationDismissed: false });
      return false;
    }
    if (this.snapshot.character || this.snapshot.dirty)
      return this.commit("replace", character, options.warnings);
    this.applyOptimistic(character, options.warnings ?? []);
    return true;
  }
  async clearCharacter(): Promise<boolean> {
    if (this.snapshot.pendingMigration) {
      this.publish({ migrationDismissed: false });
      return false;
    }
    if (!this.snapshot.character) return true;
    return this.commit("clear", null);
  }
  private async commit(
    purpose: "replace" | "clear" | "migrate",
    target: Character | null,
    warnings?: string[],
  ): Promise<boolean> {
    if (purpose !== "migrate" && this.snapshot.pendingMigration) {
      this.publish({ migrationDismissed: false });
      return false;
    }
    const epoch = ++this.writeEpoch;
    const expectedRaw = this.baseline;
    const expectedRevision = this.revision;
    this.publish({ state: "pending", message: "" });
    let completed = false;
    try {
      await this.enqueue(() => {
        if (this.writeEpoch !== epoch) return;
        const saved = saveLocalSave(target, expectedRevision, this.storage, {
          expectedRaw,
          retireBackup: true,
        });
        this.baseline = JSON.stringify(saved);
        this.revision = saved.revision;
        this.damagedSource = false;
        this.publish({
          character: saved.character,
          dirty: false,
          state: "saved",
          message: "",
          recoveryRaw: "",
          warnings: warnings ?? [],
          pendingMigration:
            purpose === "migrate" ? null : this.snapshot.pendingMigration,
          migrationDismissed:
            purpose === "migrate" ? false : this.snapshot.migrationDismissed,
          legacyBackupRaw: "",
          sheetEpoch: this.snapshot.sheetEpoch + 1,
        });
        completed = true;
      });
      return completed;
    } catch (e) {
      this.publish({
        state: e instanceof StorageConflict ? "conflict" : "error",
        message: e instanceof Error ? e.message : String(e),
      });
      return false;
    }
  }
  dismissMigration() {
    if (this.snapshot.pendingMigration)
      this.publish({ migrationDismissed: true });
  }
  showMigration() {
    if (this.snapshot.pendingMigration)
      this.publish({ migrationDismissed: false });
  }
  async confirmMigration(characterId: string): Promise<boolean> {
    const selection = this.snapshot.pendingMigration;
    if (!selection) return false;
    let character: Character;
    try {
      character = validateCharacter(
        structuredClone(legacyCharacter(selection, characterId)),
      );
    } catch (e) {
      this.publish({
        state: "error",
        message: e instanceof Error ? e.message : String(e),
      });
      return false;
    }
    return this.commit("migrate", character, [...selection.warnings]);
  }
  async cleanDamaged(): Promise<boolean> {
    if (!this.damagedSource) return false;
    const epoch = ++this.writeEpoch;
    const damagedRaw = this.baseline;
    const expectedRevision = this.revision;
    this.publish({ state: "pending", message: "" });
    let completed = false;
    try {
      await this.enqueue(() => {
        if (this.writeEpoch !== epoch) return;
        const saved = saveLocalSave(
          this.snapshot.character,
          expectedRevision,
          this.storage,
          {
            expectedRaw: damagedRaw,
            replaceDamaged: true,
            retireBackup: true,
          },
        );
        this.baseline = JSON.stringify(saved);
        this.revision = saved.revision;
        this.damagedSource = false;
        this.publish({
          character: saved.character,
          dirty: false,
          state: "saved",
          message: "",
          recoveryRaw: "",
          warnings: saved.character ? this.snapshot.warnings : [],
          legacyBackupRaw: "",
          legacyDamagedRaw: damagedRaw,
        });
        completed = true;
      });
      return completed;
    } catch (e) {
      this.publish({
        state: e instanceof StorageConflict ? "conflict" : "error",
        message: e instanceof Error ? e.message : String(e),
      });
      return false;
    }
  }
  /** Clean tabs follow the current record; dirty tabs preserve their work and stop writing. */
  refresh = () => {
    try {
      const current = (this.storage ?? localStorage).getItem(STORAGE_KEY) ?? "";
      if (current === this.baseline) return;
      let simultaneous = false;
      try {
        simultaneous =
          !!this.baseline &&
          !!current &&
          storedRevision(current) === this.revision;
      } catch {
        /* reload reports corrupt storage */
      }
      if (this.snapshot.dirty || simultaneous) {
        this.publish({
          dirty: true,
          state: "conflict",
          message:
            "Текущий лист изменён в другой вкладке. Ваши несохранённые изменения остаются здесь. Скачайте их JSON перед загрузкой актуального сохранения.",
        });
        return;
      }
      this.reload();
    } catch (e) {
      this.publish({ state: "error", message: String(e) });
    }
  };
  /** UI explicitly confirms discarding dirty work before invoking this method. */
  reload = () => {
    this.writeEpoch++;
    const loaded = loadLocalSave(this.storage);
    const auxiliary = readLegacyAuxiliary(this.storage);
    const previousCharacter = this.snapshot.character;
    const nextSheetEpoch =
      loaded.kind === "saved" &&
      previousCharacter &&
      loaded.save.character?.id === previousCharacter.id
        ? this.snapshot.sheetEpoch
        : loaded.kind === "legacy-auto"
          ? this.snapshot.sheetEpoch
          : this.snapshot.sheetEpoch + 1;
    const next = this.snapshotFromLoad(loaded, auxiliary, nextSheetEpoch);
    this.publish({
      ...next,
      legacyBackupRaw: auxiliary.backupRaw,
      legacyDamagedRaw: auxiliary.damagedRaw,
    });
    if (loaded.kind === "legacy-auto") void this.flush();
  };
}
