import {
  DEVICE_ID,
  INSTALLED_AT,
  NOTIFICATION_TOKEN,
  PROGRESS,
  REFRESH_TOKEN,
  RESTORE_KEY,
  RESTORE_KEY_WANTED,
} from "@nihongo/core/shared/constants/storageKeys";
import { rebindDevice } from "@nihongo/core/shared/lib/progress/store";

export type InstallationDeps = {
  storage: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    remove: (keys: string[]) => Promise<void>;
  };
  getInstalledAt: () => Promise<string>;
  newId: () => string;
};

export const detachRestoredBackup = async (deps: InstallationDeps): Promise<void> => {
  const installedAt = await deps.getInstalledAt();
  const known = await deps.storage.get(INSTALLED_AT);
  if (known === installedAt) return;

  const progress = await deps.storage.get(PROGRESS);
  if (progress) await deps.storage.set(PROGRESS, rebindDevice(progress, deps.newId()));
  if (known) await deps.storage.remove([DEVICE_ID, NOTIFICATION_TOKEN]);

  if (known || !(await deps.storage.get(REFRESH_TOKEN))) {
    await deps.storage.remove([RESTORE_KEY]);
    await deps.storage.set(RESTORE_KEY_WANTED, "true");
  }

  await deps.storage.set(INSTALLED_AT, installedAt);
};
