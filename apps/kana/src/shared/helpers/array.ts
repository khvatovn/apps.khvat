export function isUniformArray<T>(arr: Array<T>, item: T) {
  return arr.length > 0 && arr.every((el) => el === item);
}

export const uniqueBy = <T, K>(array: T[], getKey: (item: T) => K): T[] => {
  const keys = new Set<K>();

  return array.filter((item) => {
    const key = getKey(item);
    if (keys.has(key)) return false;

    keys.add(key);
    return true;
  });
};
