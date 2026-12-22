import { describe, expect, it, vi } from "vitest";

import { createProgressStore } from "../progress/store";

import { detachRestoredBackup } from "./restored-backup";

const PROGRESS = "NIHONGO_PROGRESS";
const INSTALLED_AT = "NIHONGO_INSTALLED_AT";
const DEVICE_ID = "NIHONGO_DEVICE_ID";
const PUSH_TOKEN = "NIHONGO_NOTIFICATION_TOKEN";
const REFRESH_TOKEN = "NIHONGO_REFRESH_TOKEN";

const op = { op: "add" as const, field: "practice_days", key: "2026-12-22", n: 1 };

const progress = JSON.stringify({
  deviceId: "old",
  nextBatch: 8,
  owner: "user",
  snapshot: { counters: {}, sets: {}, values: {} },
  pending: { batch: 7, ops: [op] },
  queue: [op],
});

const setup = (values: Record<string, string>, installedAt = "200") => {
  const data = new Map(Object.entries(values));
  const storage = {
    get: async (key: string) => data.get(key) ?? null,
    set: async (key: string, value: string) => void data.set(key, value),
    remove: async (keys: string[]) => keys.forEach((key) => data.delete(key)),
  };
  return { data, storage, getInstalledAt: async () => installedAt, newId: () => "new" };
};

describe("detachRestoredBackup", () => {
  it("changes nothing on the same installation", async () => {
    const deps = setup({ [INSTALLED_AT]: "200", [PROGRESS]: progress, [DEVICE_ID]: "device" });
    await detachRestoredBackup(deps);
    expect(deps.data.get(PROGRESS)).toBe(progress);
    expect(deps.data.get(DEVICE_ID)).toBe("device");
  });

  it("drops device identity after a restore and keeps the session", async () => {
    const deps = setup({
      [INSTALLED_AT]: "100",
      [PROGRESS]: progress,
      [DEVICE_ID]: "device",
      [PUSH_TOKEN]: "push",
      [REFRESH_TOKEN]: "refresh",
    });
    await detachRestoredBackup(deps);
    expect(deps.data.has(DEVICE_ID)).toBe(false);
    expect(deps.data.has(PUSH_TOKEN)).toBe(false);
    expect(deps.data.get(REFRESH_TOKEN)).toBe("refresh");
    expect(deps.data.get(INSTALLED_AT)).toBe("200");
  });

  it("asks for the restore key on a new installation only", async () => {
    const wanted = "NIHONGO_RESTORE_KEY_WANTED";
    const key = "NIHONGO_RESTORE_KEY";
    const cases = [
      { values: {}, asks: true },
      { values: { [INSTALLED_AT]: "100", [REFRESH_TOKEN]: "refresh", [key]: "id" }, asks: true },
      { values: { [REFRESH_TOKEN]: "refresh" }, asks: false },
      { values: { [INSTALLED_AT]: "200", [REFRESH_TOKEN]: "refresh", [key]: "id" }, asks: false },
    ];
    for (const { values, asks } of cases) {
      const deps = setup(values as Record<string, string>);
      await detachRestoredBackup(deps);
      expect(deps.data.has(wanted)).toBe(asks);
      if (asks) expect(deps.data.has(key)).toBe(false);
    }
  });

  it("keeps the registered device when the marker is missing", async () => {
    const deps = setup({ [PROGRESS]: progress, [DEVICE_ID]: "device" });
    await detachRestoredBackup(deps);
    expect(deps.data.get(DEVICE_ID)).toBe("device");
    expect(JSON.parse(deps.data.get(PROGRESS)!).deviceId).toBe("new");
  });

  it("resends the pending batch as the old device and the queue as the new one", async () => {
    const deps = setup({ [INSTALLED_AT]: "100", [PROGRESS]: progress });
    await detachRestoredBackup(deps);

    const state = { counters: {}, sets: {}, values: {} };
    const apply = vi.fn(async () => ({ status: 200, state }));
    const store = createProgressStore({
      storage: deps.storage,
      api: { get: async () => ({ status: 200, state }), apply },
      getUserId: async () => "user",
      newId: () => "unused",
      storageKey: PROGRESS,
      legacyKeys: { studyActivity: "a", completedLessons: "b", kanaStatistics: "c" },
    });
    await store.sync();

    expect(apply.mock.calls).toEqual([
      [{ device_id: "old", batch: 7, ops: [op] }],
      [{ device_id: "new", batch: 1, ops: [op] }],
    ]);
  });
});
