import { Chapter } from "../types";

type Dump = { data: Chapter[] };

const dumps: Record<string, () => Dump> = {
  ru: () => require("./ru").dumpRu,
  en: () => require("./en").dumpEn,
  de: () => require("./de").dumpDe,
  fr: () => require("./fr").dumpFr,
  id: () => require("./id").dumpId,
  ko: () => require("./ko").dumpKo,
  it: () => require("./it").dumpIt,
  "es-ES": () => require("./es-ES").dumpEsES,
  "es-MX": () => require("./es-MX").dumpEsMX,
  "pt-BR": () => require("./pt-BR").dumpPtBR,
  "pt-PT": () => require("./pt-PT").dumpPtPT,
  "zh-CN": () => require("./zh-CN").dumpZhCN,
  "zh-HK": () => require("./zh-HK").dumpZhHK,
  "zh-TW": () => require("./zh-TW").dumpZhTW,
};

export function getDump(lang: string): Chapter[] | null {
  return dumps[lang]?.().data ?? null;
}
