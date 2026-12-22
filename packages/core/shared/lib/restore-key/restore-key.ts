import {
  RESTORE_KEY,
  RESTORE_KEY_STALE,
  RESTORE_KEY_WANTED,
} from "@nihongo/core/shared/constants/storageKeys";

const SETTLE_TIMEOUT = 15_000;

export type RestoreKeyNative = {
  isSupported: () => boolean;
  create: (options: string) => Promise<string>;
  get: (options: string) => Promise<string | null>;
  clear: () => Promise<void>;
};

export type RestoreKeyDeps = {
  native: RestoreKeyNative | null;
  storage: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    remove: (keys: string[]) => Promise<void>;
  };
  getSession: () => Promise<string | null>;
  request: (path: string, options: { body?: string; signedIn: boolean }) => Promise<Response>;
  onRestored: (accessToken: string, refreshToken: string) => Promise<void>;
};

export const createRestoreKey = ({
  native: module,
  storage,
  getSession,
  request,
  onRestored,
}: RestoreKeyDeps) => {
  const native = module?.isSupported() ? module : null;

  let queue: Promise<unknown> = Promise.resolve();
  let restoring: Promise<boolean> | null = null;

  const run = <T>(fallback: T, action: () => Promise<T>): Promise<T> => {
    const result = queue.then(action).catch((error) => {
      console.log("error restore key", error);
      return fallback;
    });
    queue = result;
    return result;
  };

  const clearNative = async () => {
    await native?.clear();
    await storage.remove([RESTORE_KEY_STALE]);
  };

  const restore = async (): Promise<boolean> => {
    if (!native) return false;

    if (await storage.get(RESTORE_KEY_STALE)) {
      await clearNative();
      await storage.remove([RESTORE_KEY_WANTED]);
    }
    if (!(await storage.get(RESTORE_KEY_WANTED))) return false;

    const session = await getSession();
    const options = await request("/api/v2/auth/restore/options", { signedIn: false });
    if (!options.ok) return false;

    const credential = await native.get(await options.text());
    if (!credential) {
      await storage.remove([RESTORE_KEY_WANTED]);
      return false;
    }

    const res = await request("/api/v2/auth/restore", { body: credential, signedIn: false });
    if (res.status === 401) {
      await storage.remove([RESTORE_KEY_WANTED]);
      await storage.set(RESTORE_KEY_STALE, "true");
      await clearNative();
      return false;
    }
    if (!res.ok) return false;

    const tokens = await res.json();
    if (!(await storage.get(RESTORE_KEY_WANTED)) || (await getSession()) !== session) return false;

    await storage.remove([RESTORE_KEY_WANTED]);
    await onRestored(tokens.access_token, tokens.refresh_token);
    return true;
  };

  const ensure = async (): Promise<void> => {
    if (!native || !(await getSession()) || (await storage.get(RESTORE_KEY))) return;

    const options = await request("/api/v2/auth/restore/register/options", { signedIn: true });
    if (!options.ok) return;

    const credential = await native.create(await options.text());
    const res = await request("/api/v2/auth/restore/register", {
      body: credential,
      signedIn: true,
    });
    if (!res.ok || !(await getSession())) return;

    await storage.set(RESTORE_KEY, JSON.parse(credential).id);
    await storage.remove([RESTORE_KEY_STALE]);
  };

  return {
    start: () => {
      if (restoring) return;
      restoring = run(false, restore);
      void run(undefined, ensure);
    },

    restored: (): Promise<boolean> => restoring ?? Promise.resolve(false),

    settled: async (): Promise<void> => {
      if (!restoring) return;
      let timer: ReturnType<typeof setTimeout>;
      const expired = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, SETTLE_TIMEOUT);
      });
      await Promise.race([restoring, expired]).finally(() => clearTimeout(timer));
    },

    id: async (): Promise<string | undefined> => (await storage.get(RESTORE_KEY)) ?? undefined,

    renew: async (): Promise<void> => {
      if (!native) return;
      await storage.remove([RESTORE_KEY, RESTORE_KEY_WANTED]);
      await run(undefined, ensure);
    },

    clear: async (): Promise<void> => {
      if (!native) return;
      await storage.remove([RESTORE_KEY, RESTORE_KEY_WANTED]);
      await storage.set(RESTORE_KEY_STALE, "true");
      void run(undefined, clearNative);
    },
  };
};
