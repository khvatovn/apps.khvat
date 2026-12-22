import { completeAuth } from "@nihongo/core/features/auth/lib/completeAuth";
import { isAndroid } from "@nihongo/core/shared/constants/platformUtil";
import { apiFetch } from "@nihongo/core/shared/lib/api-gateway";
import { authFetch, getRefreshToken } from "@nihongo/core/shared/lib/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo";

import { createRestoreKey, RestoreKeyNative } from "./restore-key";

export const restoreKey = createRestoreKey({
  native: isAndroid ? requireOptionalNativeModule<RestoreKeyNative>("RestoreKey") : null,
  storage: {
    get: (key) => AsyncStorage.getItem(key),
    set: (key, value) => AsyncStorage.setItem(key, value),
    remove: (keys) => AsyncStorage.multiRemove(keys),
  },
  getSession: () => getRefreshToken(),
  request: (path, { body, signedIn }) =>
    (signedIn ? authFetch : apiFetch)(
      path,
      { method: "POST", headers: { "Content-Type": "application/json" }, body },
      { failover: false },
    ),
  onRestored: (accessToken, refreshToken) => completeAuth(accessToken, refreshToken),
});
