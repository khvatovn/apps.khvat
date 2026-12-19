import { useSyncExternalStore } from "react";

import {
  COMPLETED_LESSONS_KEYS,
  KANA_STATISTICS,
  PROGRESS,
  STUDY_ACTIVITY,
} from "@nihongo/core/shared/constants/storageKeys";
import { authFetch } from "@nihongo/core/shared/lib/auth";
import { getTokenUserId } from "@nihongo/core/shared/lib/auth/claims";
import { subscribeToAuthChange } from "@nihongo/core/shared/lib/auth/tokens";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { AppState } from "react-native";

import { ProgressOp, ProgressState } from "./state";
import { ApiResult, createProgressStore } from "./store";

export { FIELD_DAYS, FIELD_KANA, FIELD_LESSONS } from "./migrate";
export type { ProgressOp, ProgressState } from "./state";

const PROGRESS_TIMEOUT = 15_000;
const SYNC_DELAY = 3_000;

const toResult = async (res: Response): Promise<ApiResult> => {
  if (res.status !== 200) return { status: res.status };
  return { status: 200, state: (await res.json()) as ProgressState };
};

export const progressStore = createProgressStore({
  storage: {
    get: (key) => AsyncStorage.getItem(key),
    set: (key, value) => AsyncStorage.setItem(key, value),
    remove: (keys) => AsyncStorage.multiRemove(keys),
  },
  api: {
    get: async () =>
      toResult(await authFetch("/api/v2/progress", {}, { timeout: PROGRESS_TIMEOUT })),
    apply: async (body) =>
      toResult(
        await authFetch(
          "/api/v2/progress",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
          { timeout: PROGRESS_TIMEOUT, failover: false },
        ),
      ),
  },
  getUserId: getTokenUserId,
  newId: () => Crypto.randomUUID(),
  storageKey: PROGRESS,
  legacyKeys: {
    studyActivity: STUDY_ACTIVITY,
    completedLessons: COMPLETED_LESSONS_KEYS,
    kanaStatistics: KANA_STATISTICS,
  },
});

let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;

const ensureStarted = () => {
  if (started) return;
  started = true;

  subscribeToAuthChange(() => void progressStore.sync());
  AppState.addEventListener("change", (state) => {
    if (state === "active") void progressStore.sync();
  });
  void progressStore.start().then(() => progressStore.sync());
};

export const recordProgress = (ops: ProgressOp[]) => {
  ensureStarted();
  void progressStore.enqueue(ops);

  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void progressStore.sync();
  }, SYNC_DELAY);
};

export const syncProgress = () => {
  ensureStarted();
  return progressStore.sync();
};

export const clearProgress = () => progressStore.clear();

const subscribe = (listener: () => void) => {
  ensureStarted();
  return progressStore.subscribe(listener);
};

export const useProgress = (): ProgressState =>
  useSyncExternalStore(subscribe, progressStore.getView, progressStore.getView);
