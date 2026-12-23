import { requireOptionalNativeModule } from "expo";

type ConnectionResetNative = { reset: () => Promise<void> };

const CANCEL_GRACE = 100;

const native = requireOptionalNativeModule<ConnectionResetNative>("ConnectionReset");

export const resetConnections = async (): Promise<void> => {
  if (!native) return;

  await new Promise((resolve) => setTimeout(resolve, CANCEL_GRACE));
  await native.reset().catch(() => {});
};
