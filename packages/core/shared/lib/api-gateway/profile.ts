import {
  API_GATEWAY_CUSTOM,
  API_GATEWAY_LAST_GOOD,
  API_GATEWAY_PINNED,
  API_GATEWAY_REMOTE,
  API_PROFILE,
  DEVICE_ID,
  FAILED_TO_REQUEST_NOTIFICATION_TOKEN,
  NOTIFICATION_TOKEN,
  PENDING_SIGN_OUT,
  REMOTE_CONFIG,
} from "@nihongo/core/shared/constants/storageKeys";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type ApiProfile = "prod" | "dev";

const PROFILE_KEYS = [
  API_GATEWAY_CUSTOM,
  API_GATEWAY_LAST_GOOD,
  API_GATEWAY_PINNED,
  API_GATEWAY_REMOTE,
  DEVICE_ID,
  FAILED_TO_REQUEST_NOTIFICATION_TOKEN,
  NOTIFICATION_TOKEN,
  PENDING_SIGN_OUT,
  REMOTE_CONFIG,
];

const parseGateways = (raw: string | undefined): string[] =>
  String(raw ?? "")
    .replace(/^\s*\[/, "")
    .replace(/\]\s*$/, "")
    .split(",")
    .map((entry) =>
      entry
        .trim()
        .replace(/^['"]|['"]$/g, "")
        .replace(/\/+$/, ""),
    )
    .filter((url) => /^https?:\/\//.test(url));

export const getProfileGateways = (profile: ApiProfile): string[] =>
  parseGateways(
    profile === "dev" ? process.env.NIHONGO_API_GATEWAY_DEV : process.env.NIHONGO_API_GATEWAY,
  );

export const hasDevProfile = (): boolean => getProfileGateways("dev").length > 0;

export const readApiProfile = async (): Promise<ApiProfile> => {
  const saved = await AsyncStorage.getItem(API_PROFILE);
  return saved === "dev" && hasDevProfile() ? "dev" : "prod";
};

export const saveApiProfile = async (next: ApiProfile): Promise<void> => {
  const current = await readApiProfile();
  if (current === next) return;

  const stashed = (profile: ApiProfile, key: string) => `${key}@${profile}`;

  const currentValues = await AsyncStorage.multiGet(PROFILE_KEYS);
  const nextValues = await AsyncStorage.multiGet(PROFILE_KEYS.map((key) => stashed(next, key)));

  const toSet: [string, string][] = [[API_PROFILE, next]];
  const toRemove: string[] = [];

  PROFILE_KEYS.forEach((key, index) => {
    const currentValue = currentValues[index][1];
    const nextValue = nextValues[index][1];

    if (currentValue === null) toRemove.push(stashed(current, key));
    else toSet.push([stashed(current, key), currentValue]);

    if (nextValue === null) toRemove.push(key);
    else toSet.push([key, nextValue]);
  });

  await AsyncStorage.multiSet(toSet);
  if (toRemove.length > 0) await AsyncStorage.multiRemove(toRemove);
};
