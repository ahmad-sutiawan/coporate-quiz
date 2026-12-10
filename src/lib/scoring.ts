import type { Question } from "@/types/quiz";

export interface ScoreEvaluationInput {
  question: Question;
  selectedOptionIds?: string[];
  textAnswer?: string;
  responseMs: number;
  currentStreak: number;
}

export interface ScoreEvaluationResult {
  isCorrect: boolean;
  pointsEarned: number;
  newStreak: number;
  normalizedChoiceKey: string;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Pure server-side scoring engine.
 * Formula:
 *   basePoints (50% of question.points) + speedBonus (up to 50% based on remaining time) + streakBonus (up to +200)
 * Poll questions always grant 0 points and mark isCorrect=true for participation tracking.
 */
export function evaluateAnswer(input: ScoreEvaluationInput): ScoreEvaluationResult {
  const { question, selectedOptionIds = [], textAnswer = "", responseMs, currentStreak } = input;

  if (question.type === "POLL") {
    const choiceKey = selectedOptionIds[0] || "NONE";
    return {
      isCorrect: true,
      pointsEarned: 0,
      newStreak: currentStreak,
      normalizedChoiceKey: choiceKey,
    };
  }

  let isCorrect = false;
  let accuracyRatio = 0; // 0..1 (supports partial credit for MULTI_SELECT)
  let normalizedChoiceKey = "NONE";

  if (question.type === "MULTIPLE_CHOICE" || question.type === "TRUE_FALSE") {
    const picked = selectedOptionIds[0] ?? "";
    normalizedChoiceKey = picked || "NONE";
    isCorrect = picked !== "" && question.correctOptionIds.includes(picked);
    accuracyRatio = isCorrect ? 1 : 0;
  } else if (question.type === "MULTI_SELECT") {
    const uniquePicked = Array.from(new Set(selectedOptionIds)).sort();
    normalizedChoiceKey = uniquePicked.join(",") || "NONE";
    const correctSet = new Set(question.correctOptionIds);

    if (uniquePicked.length > 0 && correctSet.size > 0) {
      let hits = 0;
      let wrong = 0;
      for (const id of uniquePicked) {
        if (correctSet.has(id)) hits++;
        else wrong++;
      }
      if (hits === correctSet.size && wrong === 0) {
        isCorrect = true;
        accuracyRatio = 1;
      } else if (hits > 0 && wrong === 0) {
        // Partial credit when all picked options are valid subsets
        isCorrect = false;
        accuracyRatio = hits / correctSet.size;
      }
    }
  } else if (question.type === "SHORT_TEXT") {
    const normalized = normalizeText(textAnswer);
    normalizedChoiceKey = normalized || "(kosong)";
    const accepted = (question.acceptedTexts ?? []).map(normalizeText).filter(Boolean);
    isCorrect = normalized !== "" && accepted.includes(normalized);
    accuracyRatio = isCorrect ? 1 : 0;
  }

  if (accuracyRatio <= 0 || question.points <= 0) {
    return {
      isCorrect,
      pointsEarned: 0,
      newStreak: 0,
      normalizedChoiceKey,
    };
  }

  const maxMs = Math.max(question.timeLimitSec * 1000, 1000);
  const clampedMs = Math.max(0, Math.min(responseMs, maxMs));
  const speedRatio = 1 - clampedMs / maxMs; // 1.0 = instant, 0.0 = last millisecond

  const basePortion = question.points * 0.5;
  const speedPortion = question.points * 0.5 * speedRatio;
  const newStreak = isCorrect ? currentStreak + 1 : 0;
  const streakBonus = isCorrect && newStreak >= 2 ? Math.min((newStreak - 1) * 50, 200) : 0;

  const pointsEarned = Math.round((basePortion + speedPortion) * accuracyRatio + streakBonus);

  return {
    isCorrect,
    pointsEarned,
    newStreak,
    normalizedChoiceKey,
  };
}
