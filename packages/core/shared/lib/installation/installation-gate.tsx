import React, { ReactNode, useEffect, useState } from "react";

import { isAndroid } from "@nihongo/core/shared/constants/platformUtil";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";

import { detachRestoredBackup } from "./restored-backup";

export const InstallationGate: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(!isAndroid);

  useEffect(() => {
    if (!isAndroid) return;

    detachRestoredBackup({
      storage: {
        get: (key) => AsyncStorage.getItem(key),
        set: (key, value) => AsyncStorage.setItem(key, value),
        remove: (keys) => AsyncStorage.multiRemove(keys),
      },
      getInstalledAt: async () => String((await Application.getInstallationTimeAsync()).getTime()),
      newId: () => Crypto.randomUUID(),
    })
      .catch((error) => console.log("error detach restored backup", error))
      .finally(() => setReady(true));
  }, []);

  if (!ready) return null;

  return <>{children}</>;
};
