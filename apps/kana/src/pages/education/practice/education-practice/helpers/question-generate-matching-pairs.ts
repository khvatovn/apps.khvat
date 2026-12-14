import { transliterateByIndex } from "@nihongo/core/shared/helpers/wordsRomanji";

import {
  Maybe,
  PracticeQuestion,
} from "@/pages/education/practice/education-practice/lib/types/questions";
import { Kana, PracticeType } from "@/shared/constants/kana";
import { Word } from "@/shared/data/words";
import { shuffleArray } from "@/shared/helpers/letters";

interface questionGenerateMatchingPairsProps {
  katakanaWords: Word[];
  hiraganaWords: Word[];

  kana: Kana.Hiragana | Kana.Katakana;

  lang: "en" | "ru";

  transliterations: number;
}

const PAIRS_COUNT = 3;

const pickWords = (words: Word[], transliterations: number) => {
  const picked = new Map<string, Word>();

  for (const word of shuffleArray(words)) {
    const transliteration = transliterateByIndex(word.kana, transliterations);
    if (!picked.has(transliteration)) picked.set(transliteration, word);
    if (picked.size === PAIRS_COUNT) break;
  }

  return [...picked].map(([transliteration, word]) => ({ word, transliteration }));
};

const questionGenerateMatchingPairs = ({
  katakanaWords,
  hiraganaWords,
  kana,
  lang,
  transliterations,
}: questionGenerateMatchingPairsProps): Maybe<PracticeQuestion[PracticeType.MatchingPairs]> => {
  const preferred = kana === Kana.Hiragana ? hiraganaWords : katakanaWords;
  const other = kana === Kana.Hiragana ? katakanaWords : hiraganaWords;
  const otherKana = kana === Kana.Hiragana ? Kana.Katakana : Kana.Hiragana;

  const preferredWords = pickWords(preferred, transliterations);
  const isPreferred = preferredWords.length === PAIRS_COUNT;

  const questionKana = isPreferred ? kana : otherKana;
  const words = isPreferred ? preferredWords : pickWords(other, transliterations);

  if (words.length < PAIRS_COUNT) return null;

  const wordsPairs = words.map(({ word, transliteration }) => ({
    kana: word.kana,
    translate: word[lang],
    transliteration,
  }));

  return {
    pairs: wordsPairs,
    questionKana,
  };
};

export default questionGenerateMatchingPairs;
