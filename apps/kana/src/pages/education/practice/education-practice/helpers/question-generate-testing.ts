import { ILetter } from "@nihongo/core/shared/data/lettersTable";

import {
  Maybe,
  PracticeQuestion,
} from "@/pages/education/practice/education-practice/lib/types/questions";
import { Kana, PracticeType } from "@/shared/constants/kana";
import { uniqueBy } from "@/shared/helpers/array";
import { shuffleArray } from "@/shared/helpers/letters";

interface questionGenerateTestingProps {
  availableHiraganaLetters: ILetter[];
  availableKatakanaLetters: ILetter[];

  addedHiraganaLetters: string[];
  addedKatakanaLetters: string[];

  questionKanaTemplate: Kana[];

  transliterations: number;
}

const getQuestion = (
  availableQuestionLetters: ILetter[],
  addedQuestionLetters: string[],
): ILetter | null => {
  const filtered = availableQuestionLetters.filter(
    (letter) => !addedQuestionLetters.includes(letter.id),
  );
  if (filtered.length === 0) return null;

  return filtered[Math.floor(Math.random() * filtered.length)];
};

const getAnswers = (
  availableAnswerLetters: ILetter[],
  answer: ILetter,
  getKey: (letter: ILetter) => string,
): ILetter[] => {
  const wrongAnswers = uniqueBy(
    shuffleArray(availableAnswerLetters.filter((letter) => getKey(letter) !== getKey(answer))),
    getKey,
  ).slice(0, 3);

  return shuffleArray([...wrongAnswers, answer]);
};

const questionGenerateTesting = ({
  availableHiraganaLetters,
  availableKatakanaLetters,
  addedHiraganaLetters,
  addedKatakanaLetters,
  questionKanaTemplate,
  transliterations,
}: questionGenerateTestingProps): Maybe<PracticeQuestion[PracticeType.Testing]> => {
  if (questionKanaTemplate.length !== 2) return null;

  const questionKana = questionKanaTemplate[0];
  const answersKana = questionKanaTemplate[1];

  const getAvailableLetters = () => {
    if (questionKana === Kana.Hiragana) return availableHiraganaLetters;
    if (questionKana === Kana.Katakana) return availableKatakanaLetters;

    if (questionKana === Kana.Romaji) {
      if (answersKana === Kana.Hiragana) return availableHiraganaLetters;
      if (answersKana === Kana.Katakana) return availableKatakanaLetters;
    }

    return [];
  };

  const getAddedQuestions = () => {
    if (questionKana === Kana.Hiragana) return addedHiraganaLetters;
    if (questionKana === Kana.Katakana) return addedKatakanaLetters;

    if (questionKana === Kana.Romaji) {
      if (answersKana === Kana.Hiragana) return addedHiraganaLetters;
      if (answersKana === Kana.Katakana) return addedKatakanaLetters;
    }

    return [];
  };

  const getAvailableAnswers = () => {
    if (answersKana === Kana.Hiragana) return availableHiraganaLetters;

    if (answersKana === Kana.Romaji) {
      if (questionKana === Kana.Hiragana) return availableHiraganaLetters;
    }

    return availableKatakanaLetters;
  };

  const availableQuestionLetters = getAvailableLetters();
  const availableAnswerLetters = getAvailableAnswers();
  const addedQuestionLetters = getAddedQuestions();

  const questionLetter = getQuestion(availableQuestionLetters, addedQuestionLetters);

  if (!questionLetter) return null;

  const hasRomaji = questionKanaTemplate.includes(Kana.Romaji);
  const getKey = (letter: ILetter) =>
    hasRomaji ? letter.transliterations[transliterations] : letter.id;

  const answersLetters = getAnswers(availableAnswerLetters, questionLetter, getKey);

  const question: PracticeQuestion[PracticeType.Testing] = {
    question: questionLetter,
    answers: answersLetters,
    questionKana,
    answersKana,
  };

  return question;
};

export default questionGenerateTesting;
