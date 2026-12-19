import {
  BACKUP_KEY,
  STORAGE_KEY,
  StorageConflict,
  emptyRepository,
  loadRepository,
  saveRepository,
  type Repository,
  type SaveOptions,
} from ".";

type LocalStore = Pick<Storage, "getItem" | "setItem">;
export type SaveState = "saved" | "pending" | "error" | "conflict";
export interface SessionSnapshot {
  repository: Repository;
  state: SaveState;
  dirty: boolean;
  message: string;
  recoveryRaw: string;
  warnings: string[];
}
type Exclusive = (work: () => void) => Promise<void>;
// Web Locks serializes read/check/backup/write across tabs of this origin.
const browserExclusive: Exclusive = async (work) => {
  if (typeof navigator !== "undefined" && navigator.locks)
    await navigator.locks.request(STORAGE_KEY, work);
  else work(); // Optimistic revision + exact raw comparison; see the report's limitation.
};

/** Memory is authoritative for pending work; the baseline moves only after a successful write. */
export class RepositorySession {
  private snapshot: SessionSnapshot;
  private listeners = new Set<() => void>();
  private baseline: string;
  private revision: number;
  private saving = false;
  private options: SaveOptions = {};
  private damaged = false;
  constructor(
    private storage?: LocalStore,
    private exclusive: Exclusive = browserExclusive,
  ) {
    const loaded = loadRepository(storage);
    this.baseline = loaded.raw;
    this.revision = loaded.repository.revision;
    this.damaged = !!loaded.error;
    this.snapshot = {
      repository: loaded.repository,
      dirty: false,
      state: loaded.error ? "error" : "saved",
      message: loaded.error,
      recoveryRaw: loaded.error ? loaded.raw : "",
      warnings: loaded.warnings,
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
  edit(update: (current: Repository) => Repository, recoveryPoint = false) {
    const current = this.snapshot.repository;
    const next = update(current); // Failed game operations leave both memory and storage intact.
    if (recoveryPoint) this.options.recoveryPoint ??= structuredClone(current);
    this.publish({
      repository: next,
      dirty: true,
      state: this.snapshot.state === "saved" ? "pending" : this.snapshot.state,
    });
    if (!["error", "conflict"].includes(this.snapshot.state)) void this.flush();
  }
  retry = () => this.flush(true);
  private async flush(retry = false) {
    if (
      this.saving ||
      !this.snapshot.dirty ||
      (this.snapshot.state === "conflict" && !retry)
    )
      return;
    this.saving = true;
    if (retry) this.publish({ state: "pending", message: "" });
    try {
      await this.exclusive(() => {
        // Read the latest memory inside the lock, not the snapshot at the start of the request.
        if (!this.snapshot.dirty) return;
        if (this.damaged && !this.options.replaceDamaged)
          throw new Error(
            "Исходное локальное сохранение повреждено. Скачайте его и явно восстановите резервную копию. Текущую работу можно экспортировать в JSON.",
          );
        const saved = saveRepository(
          this.snapshot.repository,
          this.revision,
          this.storage,
          {
            ...this.options,
            expectedRaw: this.baseline,
          },
        );
        this.baseline = JSON.stringify(saved);
        this.revision = saved.revision;
        this.options = {};
        this.damaged = false;
        this.publish({
          repository: saved,
          dirty: false,
          state: "saved",
          message: "",
          recoveryRaw: "",
        });
      });
    } catch (e) {
      this.publish({
        state: e instanceof StorageConflict ? "conflict" : "error",
        message: e instanceof Error ? e.message : String(e),
      });
    } finally {
      this.saving = false;
      if (this.snapshot.dirty && this.snapshot.state === "pending")
        void this.flush();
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
          JSON.parse(current).revision === this.revision;
      } catch {
        /* reload reports corrupt storage */
      }
      if (this.snapshot.dirty || simultaneous) {
        this.publish({
          dirty: true,
          state: "conflict",
          message:
            "Персонажи изменены в другой вкладке. Ваши несохранённые изменения остаются здесь. Скачайте их JSON перед загрузкой актуального сохранения.",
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
    const loaded = loadRepository(this.storage);
    if (loaded.error) {
      this.publish({
        state: "error",
        message: loaded.error,
        recoveryRaw: loaded.raw,
        warnings: [],
      });
      return;
    }
    this.baseline = loaded.raw;
    this.revision = loaded.repository.revision;
    this.options = {};
    this.damaged = false;
    this.publish({
      repository: loaded.repository,
      dirty: false,
      state: "saved",
      message: "",
      recoveryRaw: "",
      warnings: loaded.warnings,
    });
  };
  restore(characters: Repository["characters"], activeId: string) {
    const point = this.snapshot.repository;
    this.options = {
      recoveryPoint: this.damaged ? undefined : structuredClone(point),
      replaceDamaged: this.damaged,
    };
    this.publish({
      repository: {
        ...emptyRepository(),
        revision: this.revision,
        characters,
        activeId,
      },
      dirty: true,
      state: this.snapshot.state === "conflict" ? "conflict" : "pending",
      warnings: [],
    });
    if (this.snapshot.state !== "conflict") void this.flush();
  }
  private loadPrevious() {
    const raw = (this.storage ?? localStorage).getItem(BACKUP_KEY);
    if (!raw) throw new Error("Предыдущей резервной записи нет.");
    const loaded = loadRepository({ getItem: () => raw });
    if (loaded.error) throw new Error(loaded.error);
    return loaded;
  }
  previous() {
    return this.loadPrevious().repository;
  }
  previousWithWarnings() {
    const loaded = this.loadPrevious();
    return { repository: loaded.repository, warnings: loaded.warnings };
  }
}
