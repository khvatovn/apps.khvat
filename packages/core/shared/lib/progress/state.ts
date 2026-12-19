export type ProgressState = {
  counters: Record<string, Record<string, number>>;
  sets: Record<string, string[]>;
  values: Record<string, Record<string, unknown>>;
};

export type ProgressOp =
  | { op: "add"; field: string; key: string; n: number }
  | { op: "max"; field: string; key: string; n: number }
  | { op: "set_add"; field: string; key: string }
  | { op: "put"; field: string; key: string; value: unknown };

export const MAX_ADD = 1_000_000;

export const emptyState = (): ProgressState => ({ counters: {}, sets: {}, values: {} });

export const normalizeState = (raw: Partial<ProgressState> | null | undefined): ProgressState => ({
  counters: raw?.counters ?? {},
  sets: raw?.sets ?? {},
  values: raw?.values ?? {},
});

export const applyOps = (state: ProgressState, ops: ProgressOp[]): ProgressState => {
  if (!ops.length) return state;

  const counters = { ...state.counters };
  const sets = { ...state.sets };
  const values = { ...state.values };
  const touchedCounters = new Set<string>();
  const touchedValues = new Set<string>();

  for (const op of ops) {
    switch (op.op) {
      case "add":
      case "max": {
        if (!touchedCounters.has(op.field)) {
          counters[op.field] = { ...counters[op.field] };
          touchedCounters.add(op.field);
        }
        const current = counters[op.field][op.key] ?? 0;
        counters[op.field][op.key] = op.op === "add" ? current + op.n : Math.max(current, op.n);
        break;
      }
      case "set_add": {
        const members = sets[op.field] ?? [];
        if (!members.includes(op.key)) sets[op.field] = [...members, op.key];
        break;
      }
      case "put": {
        if (!touchedValues.has(op.field)) {
          values[op.field] = { ...values[op.field] };
          touchedValues.add(op.field);
        }
        if (op.value === null || op.value === undefined) delete values[op.field][op.key];
        else values[op.field][op.key] = op.value;
        break;
      }
    }
  }

  return { counters, sets, values };
};

const sameTarget = (a: ProgressOp, b: ProgressOp) => a.field === b.field && a.key === b.key;

export const compactOps = (queue: ProgressOp[], ops: ProgressOp[]): ProgressOp[] => {
  const result = [...queue];

  for (const op of ops) {
    let last = -1;
    for (let i = result.length - 1; i >= 0; i -= 1) {
      if (sameTarget(result[i], op)) {
        last = i;
        break;
      }
    }

    const previous = last >= 0 ? result[last] : null;

    if (previous && previous.op === op.op) {
      if (op.op === "add" && previous.op === "add") {
        result[last] = { ...previous, n: Math.min(previous.n + op.n, MAX_ADD) };
        continue;
      }
      if (op.op === "max" && previous.op === "max") {
        result[last] = { ...previous, n: Math.max(previous.n, op.n) };
        continue;
      }
      if (op.op === "set_add") continue;
      if (op.op === "put") {
        result[last] = op;
        continue;
      }
    }

    result.push(op);
  }

  return result;
};
