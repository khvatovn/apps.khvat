import React, { ReactNode, useEffect, useState } from "react";

import {
  API_GATEWAY_CUSTOM,
  API_GATEWAY_LAST_GOOD,
  API_GATEWAY_PINNED,
  API_GATEWAY_REMOTE,
} from "@nihongo/core/shared/constants/storageKeys";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";

import { getTokenRegion } from "../auth/claims";
import { resetConnections } from "../connections";

import { ApiProfile, getProfileGateways, readApiProfile } from "./profile";
import { parseRemoteGateways, readRemoteGateways, RemoteGateways } from "./remote-gateways";

const PING_TIMEOUT = 4_000;
const REQUEST_TIMEOUT = 60_000;
const STALL_TIMEOUT = 5_000;
const BODY_STALL_TIMEOUT = 10_000;
const PROBE_CACHE_TTL = 30_000;

type PingBody = { ok?: boolean; region?: string };

const REGION_ALIASES: Record<string, string> = { my: "asia", jp: "asia", fi: "eu" };

const sameRegion = (a: string, b: string): boolean =>
  (REGION_ALIASES[a] ?? a) === (REGION_ALIASES[b] ?? b);

const isIdempotent = (method: string = "GET"): boolean =>
  ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());

export type ProbeResult = { ok: true; region: string; ms: number } | { ok: false };
export type GatewayStatus = { url: string; region: string } & ProbeResult;

class ApiGatewayService {
  // * Текущий, самый быстрый url api-gateway
  private _current: string | null = null;

  // * Хранит промис текущей (или уже завершённой) загрузки (для loadCustomGateways)
  private _customGatewaysLoading: Promise<void> | null = null;

  // * Хранит все gateway которые добваил пользователь
  private _customGateways: string[] = [];

  // * Хранит промис идущего выбора
  private _selection: Promise<string> | null = null;

  // * Кэш последнего опроса всех gateway — probeAll ходит в сеть по всем url сразу
  private _probeCache: { at: number; statuses: Promise<GatewayStatus>[] } | null = null;

  private _profile: ApiProfile = "prod";

  private _pinned: string | null = null;

  private _remote: RemoteGateways | null = null;

  constructor() {}

  // * Получение активного, выбранного gateway
  getCurrentGateway = (): string | null => this._current;

  // * Получение только base gateways (из .env)
  getBaseGateways = (): string[] => [
    ...new Set([
      ...getProfileGateways(this._profile),
      ...(this._remote?.gateways ?? []).map(({ url }) => url),
    ]),
  ];

  isGatewayDisabled = (url: string): boolean =>
    this._remote?.gateways.some((gateway) => gateway.url === url && gateway.disabled) ?? false;

  getProfile = (): ApiProfile => this._profile;

  getPinnedGateway = (): string | null => this._pinned;

  // * Получение всех gateways в формате [url1, url2, url3], и добавленных пользователем, и base
  getAllGateways = (): string[] => [
    ...new Set([...this.getBaseGateways(), ...this._customGateways]),
  ];

  probeGateway = async (base: string): Promise<ProbeResult> => {
    const start = Date.now();

    try {
      const { region } = await this.requestPing(base);
      return { ok: true, region: region ?? "—", ms: Date.now() - start };
    } catch {
      return { ok: false };
    }
  };

  requestPing = async (base: string): Promise<PingBody> => {
    const controller = new AbortController();
    let isTimedOut = false;
    const timer = setTimeout(() => {
      isTimedOut = true;
      controller.abort();
    }, PING_TIMEOUT);

    try {
      const response = await fetch(`${base}/api/ping`, { signal: controller.signal });
      if (!response.ok) throw new Error(`ping ${base}: HTTP ${response.status}`);

      const body = (await response.json()) as PingBody;
      if (body?.ok !== true) throw new Error(`ping ${base}: not ok`);

      return body;
    } catch (error) {
      if (isTimedOut) await resetConnections();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  // * Ping
  ping = async (base: string): Promise<string> => {
    await this.requestPing(base);
    return base;
  };

  selectFastest = (urls: string[], exclude?: string): Promise<string> => {
    const candidates = urls.filter((url) => url !== exclude);
    return Promise.any((candidates.length > 0 ? candidates : urls).map(this.ping));
  };

  private selectAvailable = async (exclude?: string): Promise<string> => {
    const urls = this.getBaseGateways();
    const others = urls.filter((url) => url !== exclude);
    const candidates = others.length > 0 ? others : urls;
    const active = candidates.filter((url) => !this.isGatewayDisabled(url));
    const disabled = candidates.filter(this.isGatewayDisabled);

    if (active.length === 0) return this.selectFastest(disabled);

    try {
      return await this.selectFastest(active);
    } catch (error) {
      if (disabled.length === 0) throw error;
      return this.selectFastest(disabled);
    }
  };

  applyRemoteGateways = async (value: unknown): Promise<void> => {
    const next = parseRemoteGateways(value);
    if (!next) return;

    await this.loadCustomGateways();
    if (this._remote && next.version < this._remote.version) return;

    const serialized = JSON.stringify(next);
    if (serialized === JSON.stringify(this._remote)) return;

    this._remote = next;
    this._probeCache = null;
    await AsyncStorage.setItem(API_GATEWAY_REMOTE, serialized).catch(() => {});

    await this._selection?.catch(() => {});
    await this.reselect();
  };

  probeAll = (urls: string[]): Promise<GatewayStatus>[] =>
    urls.map(async (url) => ({ url, region: "unknown", ...(await this.probeGateway(url)) }));

  // * То же самое, но с коротким кэшем: параллельные вызовы шарят один опрос
  private probeAllCached = (): Promise<GatewayStatus>[] => {
    const now = Date.now();

    if (this._probeCache && now - this._probeCache.at < PROBE_CACHE_TTL) {
      return this._probeCache.statuses;
    }

    const urls = [...new Set([...(this._pinned ? [this._pinned] : []), ...this.getBaseGateways()])];
    const statuses = this.probeAll(urls);
    this._probeCache = { at: now, statuses };

    return statuses;
  };

  // * Шлюз региона, в котором лежат данные пользователя (регион берётся из клейма токена)
  resolveUserGateway = async (): Promise<string | null> => {
    await this.loadCustomGateways();
    const region = await getTokenRegion();
    if (!region) return null;

    const statuses = this.probeAllCached();
    const isUserGateway = (status: GatewayStatus): boolean =>
      status.ok && sameRegion(status.region, region);

    if (this._pinned) {
      const pinned = await statuses[0];
      if (isUserGateway(pinned)) return pinned.url;
    }

    return Promise.any(
      statuses.map(async (pending) => {
        const status = await pending;
        if (!isUserGateway(status)) throw new Error(`${status.url}: not a user gateway`);
        return status.url;
      }),
    ).catch(() => null);
  };

  forceSelect = async (url: string): Promise<boolean> => {
    try {
      await this.ping(url);
      await this.pin(url);
      return true;
    } catch {
      return false;
    }
  };

  private pin = async (url: string | null): Promise<void> => {
    this._pinned = url;
    this._probeCache = null;
    if (url) this._current = url;

    if (url) await AsyncStorage.setItem(API_GATEWAY_PINNED, url);
    else await AsyncStorage.removeItem(API_GATEWAY_PINNED);
  };

  // * Выбирает gateway заново, например если текущей умер
  reselect = (exclude?: string): Promise<string> => {
    if (!this._selection) {
      const runSelection = async (exclude?: string): Promise<string> => {
        await this.loadCustomGateways();
        if (this._pinned) return this.setCurrent(this._pinned);

        const fastest = await this.selectAvailable(exclude);
        return this.setCurrent(this._pinned ?? fastest);
      };

      this._selection = runSelection(exclude).finally(() => {
        this._selection = null;
      });
    }
    return this._selection;
  };

  // * Если мертвый gateway всё ещё активный, выбрать новый, исключив этот
  invalidate = async (deadUrl: string): Promise<string> => {
    if (this._current && this._current !== deadUrl) return this._current;

    if (this._selection) {
      const selected = await this._selection.catch(() => null);
      if (selected && (selected !== deadUrl || this._pinned)) return selected;
    }

    return this.reselect(deadUrl);
  };

  private isDead = async (base: string): Promise<boolean> => {
    const others = this.getBaseGateways().filter((url) => url !== base);
    if (others.length === 0) return false;

    const responds = (check: Promise<string>): Promise<boolean> =>
      check.then(
        () => true,
        () => false,
      );

    const [isAlive, hasReplacement] = await Promise.all([
      responds(this.ping(base)),
      responds(this.selectFastest(others)),
    ]);
    if (isAlive || hasReplacement) return !isAlive;

    return responds(this.selectFastest([base, ...others]));
  };

  // * Достаёт из localStorage все api gateway
  private readCustomGateways = async (): Promise<void> => {
    this._profile = await readApiProfile();
    this._pinned = await AsyncStorage.getItem(API_GATEWAY_PINNED);
    this._remote = readRemoteGateways(await AsyncStorage.getItem(API_GATEWAY_REMOTE));
    const raw = await AsyncStorage.getItem(API_GATEWAY_CUSTOM);
    this._customGateways = raw ? (JSON.parse(raw) as string[]) : [];
  };

  private loadCustomGateways = (): Promise<void> => {
    if (!this._customGatewaysLoading) {
      this._customGatewaysLoading = this.readCustomGateways().catch(() => {
        this._customGateways = [];
        this._customGatewaysLoading = null;
      });
    }
    return this._customGatewaysLoading;
  };

  autoSelect = async (): Promise<string> => {
    await this.loadCustomGateways();
    await this.pin(null);
    this._current = null;
    return this.reselect();
  };

  // * Сохраняет Gateways
  private saveCustomGateways = async () => {
    await AsyncStorage.setItem(API_GATEWAY_CUSTOM, JSON.stringify(this._customGateways));
  };

  // * Добавление нового Gateway
  addCustomGateway = async (url: string): Promise<string[]> => {
    await this.loadCustomGateways();

    const normalizeUrl = (url: string): string => {
      const trimmed = url.trim().replace(/\/+$/, "");
      if (!trimmed) return "";
      return /^https?:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
    };

    const normalized = normalizeUrl(url);
    if (!normalized) throw new Error("empty url");

    if (!this.getAllGateways().includes(normalized)) {
      this._customGateways = [...this._customGateways, normalized];
      await this.saveCustomGateways();
    }

    return this.getAllGateways();
  };

  // * Удаляет Gateway
  removeCustomGateway = async (url: string): Promise<string[]> => {
    await this.loadCustomGateways();

    this._customGateways = this._customGateways.filter((gateway) => gateway !== url);
    await this.saveCustomGateways();

    if (this._pinned === url) await this.pin(null);
    if (this._current === url) this._current = null;

    return this.getAllGateways();
  };

  // * Сеттит текущий url к которому будут идти запросы
  private setCurrent = (url: string): string => {
    this._current = url;
    AsyncStorage.setItem(API_GATEWAY_LAST_GOOD, url).catch(() => {});
    return url;
  };

  // * Возвращает базовый URL шлюза, с которым можно работать прямо сейчас
  ensureSelected = async (): Promise<string> => {
    if (this._current) return this._current;

    const readLastGood = async (): Promise<string | null> => {
      await this.loadCustomGateways();

      const lastGood = await AsyncStorage.getItem(API_GATEWAY_LAST_GOOD);
      return lastGood && this.getBaseGateways().includes(lastGood) ? lastGood : null;
    };

    const lastGood = await readLastGood();

    if (this._current) return this._current;

    if (this._pinned) {
      this._current = this._pinned;
      return this._pinned;
    }

    if (lastGood) {
      this._current = lastGood;
      return lastGood;
    }

    return this.reselect();
  };

  private bufferBody = async (response: Response, abort: () => void): Promise<void> => {
    let isStalled = false;
    const reader = response.clone().body?.getReader();
    if (!reader) return;

    const readChunk = async (): Promise<boolean> => {
      let timer: ReturnType<typeof setTimeout> | undefined;

      const stalled = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          isStalled = true;
          reject(new Error("response body stalled"));
          abort();
        }, BODY_STALL_TIMEOUT);
      });

      try {
        const { done } = await Promise.race([reader.read(), stalled]);
        return !done;
      } catch (error) {
        if (isStalled) await resetConnections();
        throw error;
      } finally {
        clearTimeout(timer);
      }
    };

    while (await readChunk());
  };

  private request = async (
    base: string,
    path: string,
    init: RequestInit | undefined,
    timeout: number,
  ): Promise<Response> => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, timeout);

    let isSettled = false;
    const abortIfDead = async () => {
      const isDead = await this.isDead(base);
      if (isDead && !isSettled) abort();
    };

    const isWatched = !this._pinned && !(init?.body instanceof FormData);
    const stallTimer = isWatched ? setTimeout(abortIfDead, STALL_TIMEOUT) : undefined;

    if (init?.signal?.aborted) abort();
    init?.signal?.addEventListener("abort", abort, { once: true });

    const settle = () => {
      isSettled = true;
      clearTimeout(timer);
      clearTimeout(stallTimer);
    };

    try {
      const response = await fetch(`${base}${path}`, { ...init, signal: controller.signal });
      settle();

      try {
        await this.bufferBody(response, abort);
      } catch (error) {
        if (isIdempotent(init?.method) || init?.signal?.aborted) throw error;
        if (!this._pinned) this.invalidate(base).catch(() => {});
      }

      return response;
    } finally {
      settle();
      init?.signal?.removeEventListener("abort", abort);
    }
  };

  apiFetch = async (
    path: string,
    init?: RequestInit,
    options?: ApiFetchOptions,
  ): Promise<Response> => {
    const timeout = options?.timeout ?? REQUEST_TIMEOUT;
    const base = await this.ensureSelected();

    const allowFailover = options?.failover !== false && !this._pinned;

    let failedResponse: Response | null = null;
    let failure: unknown;

    try {
      const response = await this.request(base, path, init, timeout);

      const shouldFailover = response.status >= 500 && isIdempotent(init?.method);
      if (!shouldFailover || !allowFailover) return response;
      failedResponse = response;
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      if (!allowFailover) {
        if (!this._pinned) this.invalidate(base).catch(() => {});
        throw error;
      }
      failure = error;
    }

    const fallback = await this.invalidate(base).catch(() => null);
    console.log("[api] fail", { from: base, to: fallback, path });

    if (!fallback) {
      if (failedResponse) return failedResponse;
      throw failure;
    }

    try {
      return await this.request(fallback, path, init, timeout);
    } catch (error) {
      if (failedResponse && !init?.signal?.aborted) return failedResponse;
      throw error;
    }
  };
}

const apiGatewayService = new ApiGatewayService();

export const addCustomGateway = apiGatewayService.addCustomGateway;
export const applyRemoteGateways = apiGatewayService.applyRemoteGateways;
export const autoSelect = apiGatewayService.autoSelect;
export const ensureSelected = apiGatewayService.ensureSelected;
export const forceSelect = apiGatewayService.forceSelect;
export const getAllGateways = apiGatewayService.getAllGateways;
export const getCurrentGateway = apiGatewayService.getCurrentGateway;
export const getBaseGateways = apiGatewayService.getBaseGateways;
export const getApiProfile = apiGatewayService.getProfile;
export const getPinnedGateway = apiGatewayService.getPinnedGateway;
export const isGatewayDisabled = apiGatewayService.isGatewayDisabled;
export const removeCustomGateway = apiGatewayService.removeCustomGateway;
export const probeGateway = apiGatewayService.probeGateway;
export const apiFetch = apiGatewayService.apiFetch;
export const ping = apiGatewayService.ping;
export const selectFastest = apiGatewayService.selectFastest;
export const refreshSelection = (): Promise<string> => apiGatewayService.reselect();
export const resolveUserGateway = apiGatewayService.resolveUserGateway;

// ? Создаёт url с gateway на котором находятся данные пользователя
export const useUserGatewayUrl = (path: string): string | undefined => {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    let active = true;

    apiGatewayService
      .resolveUserGateway()
      .then((base) => {
        if (active && base) setUrl(`${base}${path}`);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [path]);

  if (path == "") return "";

  return url;
};

// ? Создаёт url c самым выбранным gateway который быстрее всего
export const useGatewayUrl = (path: string): string | undefined => {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    let active = true;

    apiGatewayService
      .ensureSelected()
      .then((base) => {
        if (active) setUrl(`${base}${path}`);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [path]);

  return url;
};

// ? Абсолютный url отдаёт как есть, имя файла (uuid.png) — c самым быстрым gateway: {gateway}/file/{name}
export const useFileUrl = (src: string): string | undefined => {
  const isAbsolute = /^https?:\/\//i.test(src);
  const gatewayUrl = useGatewayUrl(isAbsolute ? "" : `/media/lessons/${src}`);

  return isAbsolute ? src : gatewayUrl;
};

export type ApiFetchOptions = {
  timeout?: number;
  failover?: boolean;
};

export const ApiGatewayProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  useEffect(() => {
    apiGatewayService.ensureSelected().catch(() => {});
    refreshSelection().catch(() => {});

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshSelection().catch(() => {});
    });

    return () => subscription.remove();
  }, []);

  return <>{children}</>;
};
