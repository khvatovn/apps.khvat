import { LegacyStorage, migrateLegacy } from "./migrate";
import {
  ProgressOp,
  ProgressState,
  applyOps,
  compactOps,
  emptyState,
  normalizeState,
} from "./state";

export const MAX_BATCH_OPS = 500;

export type ApiResult = { status: number; state?: ProgressState };

export type ProgressDeps = {
  storage: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    remove: (keys: string[]) => Promise<void>;
  };
  api: {
    get: () => Promise<ApiResult>;
    apply: (body: { device_id: string; batch: number; ops: ProgressOp[] }) => Promise<ApiResult>;
  };
  getUserId: () => Promise<string | null>;
  newId: () => string;
  storageKey: string;
  legacyKeys: { studyActivity: string; completedLessons: string; kanaStatistics: string };
};

type Pending = { batch: number; ops: ProgressOp[]; deviceId?: string };

type Persisted = {
  deviceId: string;
  nextBatch: number;
  owner: string | null;
  snapshot: ProgressState;
  pending: Pending | null;
  queue: ProgressOp[];
};

export const rebindDevice = (raw: string, newId: string): string => {
  const stored = JSON.parse(raw) as Partial<Persisted>;
  if (!stored.deviceId) return raw;

  return JSON.stringify({
    ...stored,
    deviceId: newId,
    nextBatch: 1,
    pending: stored.pending
      ? { ...stored.pending, deviceId: stored.pending.deviceId ?? stored.deviceId }
      : null,
  });
};

const REJECTED = new Set([400, 413, 422]);

export const createProgressStore = (deps: ProgressDeps) => {
  let data: Persisted | null = null;
  let view: ProgressState = emptyState();
  let loading: Promise<void> | null = null;
  let syncing: Promise<void> | null = null;
  let epoch = 0;
  const listeners = new Set<() => void>();

  const refresh = () => {
    if (!data) return;
    view = applyOps(data.snapshot, [...(data.pending?.ops ?? []), ...data.queue]);
    listeners.forEach((listener) => listener());
  };

  const save = async () => {
    if (data) await deps.storage.set(deps.storageKey, JSON.stringify(data));
  };

  const commit = (next: Persisted) => {
    data = next;
    refresh();
    return save();
  };

  const readLegacy = async (): Promise<LegacyStorage> => {
    const [studyActivity, completedLessons, kanaStatistics] = await Promise.all([
      deps.storage.get(deps.legacyKeys.studyActivity),
      deps.storage.get(deps.legacyKeys.completedLessons),
      deps.storage.get(deps.legacyKeys.kanaStatistics),
    ]);
    return { studyActivity, completedLessons, kanaStatistics };
  };

  const load = async () => {
    const raw = await deps.storage.get(deps.storageKey).catch(() => null);
    const stored = raw ? (JSON.parse(raw) as Partial<Persisted>) : null;

    if (stored?.deviceId) {
      data = {
        deviceId: stored.deviceId,
        nextBatch: stored.nextBatch ?? 1,
        owner: stored.owner ?? null,
        snapshot: normalizeState(stored.snapshot),
        pending: stored.pending ?? null,
        queue: stored.queue ?? [],
      };
      refresh();
      return;
    }

    const migration = migrateLegacy(await readLegacy().catch(() => ({}) as LegacyStorage));
    await commit({
      deviceId: deps.newId(),
      nextBatch: 1,
      owner: migration.owner,
      snapshot: emptyState(),
      pending: null,
      queue: compactOps([], migration.ops),
    });
  };

  const start = () => {
    if (!loading) loading = load();
    return loading;
  };

  const runSync = async () => {
    await start();
    const userId = await deps.getUserId();
    if (!userId || !data) return;

    const startedAt = epoch;
    const stale = () => epoch !== startedAt || !data;

    if (data.owner !== userId) {
      const sameAccount = data.owner === null;
      await commit({
        ...data,
        owner: userId,
        snapshot: emptyState(),
        pending: sameAccount ? data.pending : null,
        queue: sameAccount ? data.queue : [],
      });
    }

    for (;;) {
      if (stale()) return;
      const current = data!;

      if (!current.pending && current.queue.length) {
        await commit({
          ...current,
          nextBatch: current.nextBatch + 1,
          pending: { batch: current.nextBatch, ops: current.queue.slice(0, MAX_BATCH_OPS) },
          queue: current.queue.slice(MAX_BATCH_OPS),
        });
        continue;
      }

      if (current.pending) {
        const pending = current.pending;
        const result = await deps.api.apply({
          device_id: pending.deviceId ?? current.deviceId,
          batch: pending.batch,
          ops: pending.ops,
        });
        if (stale() || data!.owner !== userId) return;

        if (result.status === 200 && result.state) {
          await commit({ ...data!, snapshot: normalizeState(result.state), pending: null });
          continue;
        }
        if (REJECTED.has(result.status)) {
          console.log(`progress batch rejected ${result.status}`);
          await commit({ ...data!, pending: null });
          continue;
        }
        return;
      }

      const result = await deps.api.get();
      if (stale() || data!.owner !== userId) return;
      if (result.status === 200 && result.state && !data!.pending && !data!.queue.length) {
        await commit({ ...data!, snapshot: normalizeState(result.state) });
      }
      return;
    }
  };

  const sync = (): Promise<void> => {
    if (syncing) return syncing;
    syncing = runSync()
      .catch(() => console.log("error progress sync"))
      .finally(() => {
        syncing = null;
      });
    return syncing;
  };

  const enqueue = async (ops: ProgressOp[]) => {
    if (!ops.length) return;
    await start();
    if (!data) return;
    await commit({ ...data, queue: compactOps(data.queue, ops) });
  };

  const clear = async () => {
    await start();
    epoch += 1;
    if (!data) return;
    await deps.storage.remove(Object.values(deps.legacyKeys)).catch(() => undefined);
    await commit({
      ...data,
      owner: null,
      snapshot: emptyState(),
      pending: null,
      queue: [],
    });
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    start,
    sync,
    enqueue,
    clear,
    subscribe,
    getView: () => view,
  };
};

export type ProgressStore = ReturnType<typeof createProgressStore>;
