import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, string>());

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.set(key, value),
    removeItem: async (key: string) => void storage.delete(key),
    multiGet: async (keys: string[]) => keys.map((key) => [key, storage.get(key) ?? null]),
    multiSet: async (pairs: [string, string][]) =>
      pairs.forEach(([key, value]) => storage.set(key, value)),
    multiRemove: async (keys: string[]) => keys.forEach((key) => storage.delete(key)),
  },
}));
vi.mock("react-native", () => ({ AppState: { addEventListener: vi.fn() } }));
vi.mock("../connections", () => ({ resetConnections: vi.fn() }));

const FAST = "https://fast.test";
const SLOW = "https://slow.test";
const DEV = "https://dev.test";
const CUSTOM = "http://192.168.0.1:3000";

const down = new Set<string>();
const requests: string[] = [];

const restartApp = async () => {
  vi.resetModules();
  return {
    gateway: await import("./index"),
    profile: await import("./profile"),
  };
};

beforeEach(() => {
  storage.clear();
  down.clear();
  requests.length = 0;
  process.env.NIHONGO_API_GATEWAY = `['${FAST}', '${SLOW}']`;
  process.env.NIHONGO_API_GATEWAY_DEV = `['${DEV}']`;

  vi.stubGlobal("fetch", async (url: string) => {
    requests.push(url);
    const { origin } = new URL(url);
    if (origin === SLOW) await new Promise((resolve) => setTimeout(resolve, 20));
    if (down.has(origin)) throw new Error("network");
    return new Response(JSON.stringify({ ok: true, region: "ru" }));
  });
});

describe("manual host", () => {
  it("survives foreground reselection and restart", async () => {
    let { gateway } = await restartApp();
    expect(await gateway.ensureSelected().then(gateway.refreshSelection)).toBe(FAST);

    expect(await gateway.forceSelect(SLOW)).toBe(true);
    expect(await gateway.refreshSelection()).toBe(SLOW);

    ({ gateway } = await restartApp());
    expect(await gateway.ensureSelected()).toBe(SLOW);
    expect(await gateway.refreshSelection()).toBe(SLOW);
  });

  it("does not fail over to another host", async () => {
    const { gateway } = await restartApp();
    await gateway.forceSelect(SLOW);
    down.add(SLOW);
    requests.length = 0;

    await expect(gateway.apiFetch("/api/conf")).rejects.toThrow("network");
    expect(requests).toEqual([`${SLOW}/api/conf`]);
    expect(gateway.getCurrentGateway()).toBe(SLOW);
  });

  it("wins over a selection that is already running", async () => {
    const { gateway } = await restartApp();
    down.add(FAST);
    const running = gateway.refreshSelection();
    await gateway.addCustomGateway(CUSTOM);
    await gateway.forceSelect(CUSTOM);

    expect(await running).toBe(CUSTOM);
    expect(gateway.getCurrentGateway()).toBe(CUSTOM);
  });

  it("is dropped by auto-select and by removing the host", async () => {
    const { gateway } = await restartApp();
    await gateway.forceSelect(SLOW);
    expect(await gateway.autoSelect()).toBe(FAST);

    await gateway.addCustomGateway(CUSTOM);
    await gateway.forceSelect(CUSTOM);
    await gateway.removeCustomGateway(CUSTOM);
    expect(gateway.getPinnedGateway()).toBeNull();
    expect(await gateway.ensureSelected()).toBe(FAST);
  });

  it("is not saved when the host is unreachable", async () => {
    const { gateway } = await restartApp();
    down.add(SLOW);
    expect(await gateway.forceSelect(SLOW)).toBe(false);
    expect(gateway.getPinnedGateway()).toBeNull();
  });
});

describe("automatic selection", () => {
  it("fails over and never picks an added host by itself", async () => {
    const { gateway } = await restartApp();
    await gateway.addCustomGateway(CUSTOM);
    expect(await gateway.ensureSelected()).not.toBe(CUSTOM);

    await gateway.autoSelect();
    down.add(FAST);
    expect((await gateway.apiFetch("/api/conf")).ok).toBe(true);
    expect(gateway.getCurrentGateway()).toBe(SLOW);
  });
});

describe("profile", () => {
  it("persists, uses its own hosts and keeps device data apart", async () => {
    storage.set("NIHONGO_DEVICE_ID", "prod-device");
    storage.set("NIHONGO_NOTIFICATION_TOKEN", "push");
    let app = await restartApp();
    await app.gateway.forceSelect(SLOW);
    await app.profile.saveApiProfile("dev");

    app = await restartApp();
    expect(await app.gateway.ensureSelected()).toBe(DEV);
    expect(app.gateway.getApiProfile()).toBe("dev");
    expect(app.gateway.getAllGateways()).toEqual([DEV]);
    expect(storage.has("NIHONGO_DEVICE_ID")).toBe(false);
    expect(storage.has("NIHONGO_NOTIFICATION_TOKEN")).toBe(false);

    storage.set("NIHONGO_DEVICE_ID", "dev-device");
    await app.profile.saveApiProfile("prod");
    app = await restartApp();
    expect(await app.gateway.ensureSelected()).toBe(SLOW);
    expect(storage.get("NIHONGO_DEVICE_ID")).toBe("prod-device");

    await app.profile.saveApiProfile("dev");
    expect(storage.get("NIHONGO_DEVICE_ID")).toBe("dev-device");
  });

  it("falls back to prod when the build has no dev hosts", async () => {
    storage.set("API_PROFILE", "dev");
    delete process.env.NIHONGO_API_GATEWAY_DEV;
    const { gateway } = await restartApp();
    expect(await gateway.ensureSelected()).toBe(FAST);
    expect(gateway.getApiProfile()).toBe("prod");
  });
});
