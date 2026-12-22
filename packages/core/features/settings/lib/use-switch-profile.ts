import { useEraseData } from "@nihongo/core/features/settings/lib/use-erase-data";
import { signOutDevice } from "@nihongo/core/shared/contexts/device-registration";
import { ApiProfile, saveApiProfile } from "@nihongo/core/shared/lib/api-gateway/profile";
import { getRefreshToken, logout } from "@nihongo/core/shared/lib/auth";
import { reloadAppAsync } from "expo";

const SIGN_OUT_TIMEOUT = 5_000;

export const useSwitchProfile = () => {
  const eraseData = useEraseData();

  return async (next: ApiProfile) => {
    if (await getRefreshToken()) {
      await logout({ timeout: SIGN_OUT_TIMEOUT, notify: false });
      await signOutDevice(SIGN_OUT_TIMEOUT);
    }

    await eraseData({ reset: false });
    await saveApiProfile(next);
    await reloadAppAsync("API profile changed");
  };
};
