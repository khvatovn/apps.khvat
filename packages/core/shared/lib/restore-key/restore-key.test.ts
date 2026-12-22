import { describe, expect, it, vi } from "vitest";

import { createRestoreKey } from "./restore-key";

const KEY = "NIHONGO_RESTORE_KEY";
const STALE = "NIHONGO_RESTORE_KEY_STALE";
const WANTED = "NIHONGO_RESTORE_KEY_WANTED";
const SESSION = "session";

type Reply = { status: number; body?: unknown } | Error;

const setup = (
  values: Record<string, string>,
  replies: Record<string, Reply> = {},
  native: Partial<{
    isSupported: () => boolean;
    get: () => Promise<string | null>;
    clear: () => Promise<void>;
  }> = {},
) => {
  const data = new Map(Object.entries(values));
  const calls: string[] = [];
  const module = {
    isSupported: () => true,
    create: vi.fn(async () => JSON.stringify({ id: "new-key" })),
    get: vi.fn(async (): Promise<string | null> => "credential"),
    clear: vi.fn(async () => {}),
    ...native,
  };
  const key = createRestoreKey({
    native: module,
    storage: {
      get: async (name) => data.get(name) ?? null,
      set: async (name, value) => void data.set(name, value),
      remove: async (names) => names.forEach((name) => data.delete(name)),
    },
    getSession: async () => data.get(SESSION) ?? null,
    request: async (path) => {
      const name = path.replace("/api/v2/auth/restore", "") || "/";
      calls.push(name);
      const reply = replies[name] ?? { status: 200, body: {} };
      if (reply instanceof Error) throw reply;
      return new Response(reply.status === 204 ? null : JSON.stringify(reply.body), {
        status: reply.status,
      });
    },
    onRestored: async (_, refresh) => {
      data.set(SESSION, refresh);
      void key.renew();
    },
  });
  return { key, data, calls, module };
};

const tokens = { status: 200, body: { access_token: "a", refresh_token: "r" } };
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("restore key", () => {
  it("restores the session once and creates its own key", async () => {
    const { key, data, calls } = setup({ [WANTED]: "true", [SESSION]: "old" }, { "/": tokens });
    key.start();
    expect(await key.restored()).toBe(true);
    await flush();
    expect(data.get(SESSION)).toBe("r");
    expect(data.get(KEY)).toBe("new-key");
    expect(data.has(WANTED)).toBe(false);
    expect(calls).toEqual(["/options", "/", "/register/options", "/register"]);
  });

  it("does not ask when nothing was installed anew", async () => {
    const { key, calls } = setup({ [SESSION]: "s", [KEY]: "id" });
    key.start();
    expect(await key.restored()).toBe(false);
    await flush();
    expect(calls).toEqual([]);
  });

  it("tries again after a network failure and not after a missing key", async () => {
    const offline = setup({ [WANTED]: "true" }, { "/options": new Error("network") });
    offline.key.start();
    expect(await offline.key.restored()).toBe(false);
    expect(offline.data.has(WANTED)).toBe(true);

    const missing = setup({ [WANTED]: "true" }, {}, { get: async () => null });
    missing.key.start();
    expect(await missing.key.restored()).toBe(false);
    expect(missing.data.has(WANTED)).toBe(false);
  });

  it("clears a rejected key and keeps the restored session", async () => {
    const { key, data, module } = setup(
      { [WANTED]: "true", [SESSION]: "old" },
      { "/": { status: 401 }, "/register/options": { status: 500 } },
    );
    key.start();
    expect(await key.restored()).toBe(false);
    expect(module.clear).toHaveBeenCalledOnce();
    expect(data.get(SESSION)).toBe("old");
    expect(data.has(WANTED)).toBe(false);
  });

  it("does not replace a session the user opened meanwhile", async () => {
    const { key, data } = setup(
      { [WANTED]: "true" },
      { "/": tokens },
      {
        get: async () => {
          data.set(SESSION, "manual");
          return "credential";
        },
      },
    );
    key.start();
    expect(await key.restored()).toBe(false);
    expect(data.get(SESSION)).toBe("manual");
  });

  it("does not restore after sign-out until the key is cleared", async () => {
    let broken = true;
    const { key, data, calls } = setup(
      { [KEY]: "id" },
      {},
      {
        clear: async () => {
          if (broken) throw new Error("clear");
        },
      },
    );
    await key.clear();
    await flush();
    expect(data.has(KEY)).toBe(false);
    expect(data.has(STALE)).toBe(true);

    data.set(WANTED, "true");
    broken = false;
    key.start();
    expect(await key.restored()).toBe(false);
    expect(calls).toEqual([]);
    expect(data.has(STALE)).toBe(false);
  });

  it("does nothing without Play services", async () => {
    const { key, data, calls } = setup({ [WANTED]: "true" }, {}, { isSupported: () => false });
    key.start();
    expect(await key.restored()).toBe(false);
    await key.renew();
    await key.clear();
    await key.settled();
    expect(calls).toEqual([]);
    expect(data.has(STALE)).toBe(false);
  });
});
