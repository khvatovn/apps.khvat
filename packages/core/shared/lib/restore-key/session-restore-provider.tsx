import React, { ReactNode, useState } from "react";

import { restoreKey } from "@nihongo/core/shared/lib/restore-key";

export const SessionRestoreProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  useState(() => restoreKey.start());

  return <>{children}</>;
};
