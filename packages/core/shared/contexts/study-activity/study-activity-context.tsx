import React, { createContext, useCallback, useContext, useMemo, ReactNode } from "react";

import { useRegisterEraseSource } from "@nihongo/core/shared/contexts/erase-data/erase-data-context";
import {
  FIELD_DAYS,
  clearProgress,
  recordProgress,
  syncProgress,
  useProgress,
} from "@nihongo/core/shared/lib/progress";

export type StudyDays = Record<string, number>;

export interface StudyActivityContextType {
  days: StudyDays;
  registerStudyDay: () => void;
  sync: () => Promise<void>;
}

const EMPTY_DAYS: StudyDays = {};

const StudyActivityContext = createContext<StudyActivityContextType | null>(null);

export const toDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const StudyActivityProvider = ({ children }: { children: ReactNode }) => {
  const progress = useProgress();
  const days = progress.counters[FIELD_DAYS] ?? EMPTY_DAYS;

  const registerStudyDay = useCallback(() => {
    recordProgress([{ op: "add", field: FIELD_DAYS, key: toDateKey(new Date()), n: 1 }]);
  }, []);

  const dataSize = useMemo(() => new Blob([JSON.stringify(progress)]).size, [progress]);

  useRegisterEraseSource({
    clear: clearProgress,
    getSize: () => dataSize,
  });

  const value = useMemo(
    () => ({ days, registerStudyDay, sync: syncProgress }),
    [days, registerStudyDay],
  );

  return <StudyActivityContext.Provider value={value}>{children}</StudyActivityContext.Provider>;
};

export const useStudyActivity = () => {
  const context = useContext(StudyActivityContext);

  if (!context) throw new Error("StudyActivityProvider is missing");

  return context;
};
