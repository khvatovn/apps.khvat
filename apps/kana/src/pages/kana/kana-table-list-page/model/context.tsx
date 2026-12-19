import React, { createContext, useState, useEffect, useCallback, useMemo, ReactNode } from "react";

import {
  KANA_STATISTICS,
  KANA_STATISTICS_ENABLED,
} from "@nihongo/core/shared/constants/storageKeys";
import { FIELD_KANA, recordProgress, useProgress } from "@nihongo/core/shared/lib/progress";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { StatisticChapter, StatisticLevel } from "./types";

import { KanaAlphabet } from "@/shared/constants/kana";

const TOTAL_SUFFIX = "/total";
const CORRECT_SUFFIX = "/correct";
const NO_COUNTERS: Record<string, number> = {};

export interface StatisticsContextType {
  statistics: { hiragana: StatisticChapter; katakana: StatisticChapter };
  isEnabled: boolean;
  recalculateOnce: (chapter: KanaAlphabet, id: string, isCorrect: boolean) => void;
  toggleStatistics: () => void;
}

const StatisticsContext = createContext<StatisticsContextType | null>(null);

const statKey = (chapter: KanaAlphabet, id: string) => `${id}/${chapter}`;

const calculateLevel = (correct: number, total: number): StatisticLevel => {
  const avg = (correct * 100) / total;
  if (avg >= 81) return StatisticLevel.Green;
  if (avg >= 51) return StatisticLevel.Yellow;
  return StatisticLevel.Red;
};

const toLevels = (counters: Record<string, number>) => {
  const result = {
    hiragana: {} as StatisticChapter,
    katakana: {} as StatisticChapter,
  };

  for (const [key, total] of Object.entries(counters)) {
    if (!key.endsWith(TOTAL_SUFFIX) || total <= 0) continue;

    const base = key.slice(0, -TOTAL_SUFFIX.length);
    const separator = base.lastIndexOf("/");
    const id = base.slice(0, separator);
    const chapter = base.slice(separator + 1);

    if (chapter !== KanaAlphabet.Hiragana && chapter !== KanaAlphabet.Katakana) continue;

    const correct = Math.min(counters[`${base}${CORRECT_SUFFIX}`] ?? 0, total);
    result[chapter][id] = { level: calculateLevel(correct, total) };
  }

  return result;
};

const readEnabled = async (): Promise<boolean> => {
  const stored = await AsyncStorage.getItem(KANA_STATISTICS_ENABLED);
  if (stored !== null) return stored === "true";

  const legacy = await AsyncStorage.getItem(KANA_STATISTICS);
  if (!legacy) return true;

  return (JSON.parse(legacy) as { isEnabled?: boolean }).isEnabled ?? true;
};

export const StatisticsProvider = ({ children }: { children: ReactNode }) => {
  const [isEnabled, setIsEnabled] = useState(true);
  const counters = useProgress().counters[FIELD_KANA] ?? NO_COUNTERS;

  useEffect(() => {
    readEnabled()
      .then(setIsEnabled)
      .catch(() => console.log("error restore"));
  }, []);

  const recalculateOnce = useCallback((chapter: KanaAlphabet, id: string, isCorrect: boolean) => {
    const key = statKey(chapter, id);

    recordProgress([
      { op: "add", field: FIELD_KANA, key: `${key}${TOTAL_SUFFIX}`, n: 1 },
      ...(isCorrect
        ? [{ op: "add" as const, field: FIELD_KANA, key: `${key}${CORRECT_SUFFIX}`, n: 1 }]
        : []),
    ]);
  }, []);

  const toggleStatistics = useCallback(() => {
    setIsEnabled((current) => {
      const next = !current;
      AsyncStorage.setItem(KANA_STATISTICS_ENABLED, String(next));
      return next;
    });
  }, []);

  const statistics = useMemo(() => toLevels(counters), [counters]);

  const value = useMemo(
    () => ({ statistics, isEnabled, recalculateOnce, toggleStatistics }),
    [statistics, isEnabled, recalculateOnce, toggleStatistics],
  );

  return <StatisticsContext.Provider value={value}>{children}</StatisticsContext.Provider>;
};

export { StatisticsContext };
