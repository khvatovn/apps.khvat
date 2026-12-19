import React, { createContext, useState, useEffect, useCallback, useMemo, ReactNode } from "react";

import { LESSONS_LIST } from "@nihongo/core/shared/constants/storageKeys";
import { useRegisterEraseSource } from "@nihongo/core/shared/contexts/erase-data/erase-data-context";
import { FIELD_LESSONS, recordProgress, useProgress } from "@nihongo/core/shared/lib/progress";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { getLessons } from "./api";
import { getDump } from "./dump";
import { Chapter, Lesson } from "./types";

const NO_LESSONS: string[] = [];

export interface LessonsContextType {
  chapters: Chapter[];
  completedLessonsKeys: string[];
  lang: string;
  loading: boolean;
  loadLessons: (lang: string, signal?: AbortSignal) => Promise<void>;
  completeLesson: (lessonKey: string) => void;
  openedLessonId: string | null;
  setOpenedLessonId: (lessonId: string | null) => void;
}

const LessonsContext = createContext<LessonsContextType | null>(null);

function pickNewerLesson(a: Lesson, b: Lesson): Lesson {
  const dateA = new Date(a.last_updated).getTime() || 0;
  const dateB = new Date(b.last_updated).getTime() || 0;
  return dateA >= dateB ? a : b;
}

type Source = Chapter[] | null | undefined;

function mergeChapters(listed: Source[], versions: Source[] = []): Chapter[] {
  const chaptersById = new Map<string, Chapter>();
  const best = new Map<string, { lesson: Lesson; chapterId: string }>();

  const consider = (lesson: Lesson, chapterId: string) => {
    const existing = best.get(lesson.lesson_key);
    if (!existing || pickNewerLesson(existing.lesson, lesson) === lesson) {
      best.set(lesson.lesson_key, { lesson, chapterId });
    }
  };

  for (const chapters of listed) {
    for (const chapter of chapters ?? []) {
      if (!chaptersById.has(chapter.id)) chaptersById.set(chapter.id, chapter);
      for (const lesson of chapter.lessons) consider(lesson, chapter.id);
    }
  }

  for (const chapters of versions) {
    for (const chapter of chapters ?? []) {
      for (const lesson of chapter.lessons) {
        if (best.has(lesson.lesson_key)) consider(lesson, chapter.id);
      }
    }
  }

  const lessonsByChapter = new Map<string, Lesson[]>();
  for (const { lesson, chapterId } of best.values()) {
    const id = chaptersById.has(lesson.topic_id) ? lesson.topic_id : chapterId;
    if (!chaptersById.has(id)) continue;
    lessonsByChapter.set(id, [...(lessonsByChapter.get(id) ?? []), lesson]);
  }

  return [...chaptersById.values()]
    .map((chapter) => ({
      ...chapter,
      lessons: (lessonsByChapter.get(chapter.id) ?? []).sort(
        (a, b) => a.lesson_order - b.lesson_order,
      ),
    }))
    .filter((chapter) => chapter.lessons.length > 0)
    .sort((a, b) => a.topic_order - b.topic_order);
}

export const LessonsProvider = ({ children }: { children: ReactNode }) => {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [lang, setLang] = useState<string>("en");
  const [loading, setLoading] = useState(false);
  const [openedLessonId, setOpenedLessonId] = useState<string | null>(null);

  const completedLessonsKeys = useProgress().sets[FIELD_LESSONS] ?? NO_LESSONS;

  useEffect(() => {
    const restore = async () => {
      try {
        const lessonsRaw = await AsyncStorage.getItem(LESSONS_LIST);

        if (lessonsRaw) {
          const obj = JSON.parse(lessonsRaw);
          setChapters(obj.lessons ?? []);
          setLang(obj.lang ?? "en");
        }
      } catch {
        console.log("error restore");
      }
    };

    restore();
  }, []);

  const loadLessons = useCallback(async (newLang: string, signal?: AbortSignal) => {
    setLoading(true);

    const lessonsRaw = await AsyncStorage.getItem(LESSONS_LIST).catch(() => null);
    const lessonsObj = lessonsRaw ? JSON.parse(lessonsRaw) : null;
    const cachedChapters: Chapter[] | null =
      lessonsObj?.lang === newLang ? lessonsObj.lessons : null;
    const dumpChapters = (getDump(newLang) as Chapter[]) ?? [];

    try {
      const { data: serverLessons, status } = await getLessons(newLang, signal);

      if (signal?.aborted) return;

      if (status === 200) {
        const merged = mergeChapters([serverLessons, dumpChapters], [cachedChapters]);
        setChapters(merged);
        setLang(newLang);
        AsyncStorage.setItem(LESSONS_LIST, JSON.stringify({ lang: newLang, lessons: merged }));
      } else if (cachedChapters) {
        setChapters(mergeChapters([cachedChapters, dumpChapters]));
        setLang(newLang);
      } else {
        setChapters(dumpChapters);
        setLang(newLang);
      }
    } catch {
      if (signal?.aborted) return;

      if (cachedChapters) {
        setChapters(mergeChapters([cachedChapters, dumpChapters]));
        setLang(newLang);
      } else {
        setChapters(dumpChapters);
        setLang(newLang);
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  const completeLesson = useCallback(
    (lessonKey: string) => {
      if (completedLessonsKeys.includes(lessonKey)) return;

      recordProgress([{ op: "set_add", field: FIELD_LESSONS, key: lessonKey }]);
    },
    [completedLessonsKeys],
  );

  const dataSize = useMemo(
    () => new Blob([JSON.stringify({ chapters, lang })]).size,
    [chapters, lang],
  );

  useRegisterEraseSource({
    clear: async () => {
      setChapters([]);
      setLang("en");
      setLoading(false);
      await AsyncStorage.removeItem(LESSONS_LIST);
    },
    getSize: () => dataSize,
  });

  const value = useMemo(
    () => ({
      chapters,
      completedLessonsKeys,
      lang,
      loading,
      loadLessons,
      completeLesson,
      openedLessonId,
      setOpenedLessonId,
    }),
    [chapters, completedLessonsKeys, lang, loading, loadLessons, completeLesson, openedLessonId],
  );

  return <LessonsContext.Provider value={value}>{children}</LessonsContext.Provider>;
};

export { LessonsContext };
