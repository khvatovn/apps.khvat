import { MAX_ADD, ProgressOp } from "./state";

export const FIELD_LESSONS = "completed_lessons";
export const FIELD_DAYS = "practice_days";
export const FIELD_KANA = "kana_statistics";

export type LegacyStorage = {
  studyActivity: string | null;
  completedLessons: string | null;
  kanaStatistics: string | null;
};

export type Migration = {
  owner: string | null;
  ops: ProgressOp[];
};

type Owned<T> = { data: T; owner: string | null; synced: boolean };

type KanaEntry = { correct: number; total: number };

const ALPHABETS = ["hiragana", "katakana"] as const;

const parse = <T>(raw: string | null): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

const readDays = (raw: string | null): Owned<Record<string, number>> | null => {
  const parsed = parse<{ days?: Record<string, number>; synced?: boolean; owner?: string | null }>(
    raw,
  );
  if (!parsed) return null;
  return { data: parsed.days ?? {}, owner: parsed.owner ?? null, synced: Boolean(parsed.synced) };
};

const readLessons = (raw: string | null): Owned<string[]> | null => {
  const parsed = parse<string[] | { keys?: string[]; owner?: string | null }>(raw);
  if (!parsed) return null;
  if (Array.isArray(parsed)) return { data: parsed, owner: null, synced: false };
  return { data: parsed.keys ?? [], owner: parsed.owner ?? null, synced: false };
};

const readKana = (raw: string | null): Owned<Record<string, KanaEntry>> | null => {
  const parsed = parse<{
    raw?: Record<string, { correct?: number; total?: number }>;
    rawStatistics?: Record<string, Record<string, { values?: number[] }>>;
    owner?: string | null;
    synced?: boolean;
  }>(raw);
  if (!parsed) return null;

  if (parsed.raw) {
    const data: Record<string, KanaEntry> = {};
    for (const [key, entry] of Object.entries(parsed.raw)) {
      data[key] = { correct: count(entry?.correct), total: count(entry?.total) };
    }
    return { data, owner: parsed.owner ?? null, synced: Boolean(parsed.synced) };
  }

  const data: Record<string, KanaEntry> = {};
  for (const alphabet of ALPHABETS) {
    for (const [id, entry] of Object.entries(parsed.rawStatistics?.[alphabet] ?? {})) {
      const history = entry?.values ?? [];
      if (!history.length) continue;
      data[`${id}/${alphabet}`] = {
        correct: history.filter((value) => value > 0).length,
        total: history.length,
      };
    }
  }
  return { data, owner: null, synced: false };
};

const counterOp = (synced: boolean, field: string, key: string, n: number): ProgressOp | null => {
  if (n <= 0) return null;
  if (synced) return { op: "max", field, key, n };
  return { op: "add", field, key, n: Math.min(n, MAX_ADD) };
};

export const migrateLegacy = (storage: LegacyStorage): Migration => {
  const days = readDays(storage.studyActivity);
  const lessons = readLessons(storage.completedLessons);
  const kana = readKana(storage.kanaStatistics);

  const owner = days?.owner ?? lessons?.owner ?? kana?.owner ?? null;
  const belongs = (item: { owner: string | null }) => item.owner === null || item.owner === owner;

  const ops: ProgressOp[] = [];
  const push = (op: ProgressOp | null) => {
    if (op) ops.push(op);
  };

  if (lessons && belongs(lessons)) {
    for (const key of new Set(lessons.data)) {
      if (key) ops.push({ op: "set_add", field: FIELD_LESSONS, key });
    }
  }

  if (days && belongs(days)) {
    for (const [day, n] of Object.entries(days.data)) {
      push(counterOp(days.synced, FIELD_DAYS, day, count(n)));
    }
  }

  if (kana && belongs(kana)) {
    for (const [key, entry] of Object.entries(kana.data)) {
      if (entry.total <= 0) continue;
      push(counterOp(kana.synced, FIELD_KANA, `${key}/total`, entry.total));
      push(
        counterOp(kana.synced, FIELD_KANA, `${key}/correct`, Math.min(entry.correct, entry.total)),
      );
    }
  }

  return { owner, ops };
};
