import { Quiz } from "@/types/quiz";
import { QuizResult, QuestionResultItem, TopicPerformance, PerformanceGrade } from "@/types/result";
import {
  fetchWithRetry,
  getApiUrl,
  getAuthHeaders,
  getAuthToken,
  getScopedStorageKey,
  isExternalBackendConfigured,
} from "@/lib/api";

function normalizeTrueFalse(value: unknown): string {
  const s = String(value ?? "").trim().toLowerCase();
  if (s === "true" || s === "opt_true" || s === "opt_a" || s === "t" || s === "1" || s === "yes") {
    return "opt_true";
  }
  if (s === "false" || s === "opt_false" || s === "opt_b" || s === "f" || s === "0" || s === "no") {
    return "opt_false";
  }
  return s;
}

export interface IResultsService {
  evaluateQuiz(
    quiz: Quiz,
    userAnswers: Record<string, string | string[]>,
    timeSpentSeconds: number,
    attemptId?: string
  ): Promise<QuizResult>;
  getResultById(resultId: string): Promise<QuizResult | null>;
  saveResult(result: QuizResult): Promise<void>;
  getAllResults(): Promise<QuizResult[]>;
}

const STORAGE_RESULTS_KEY = "vibe_quiz_saved_results";

class MockResultsService implements IResultsService {
  private getStorageKey(): string {
    return getScopedStorageKey(STORAGE_RESULTS_KEY);
  }

  private getStoredResults(): Record<string, QuizResult> {
    if (typeof window === "undefined") return {};
    try {
      const scoped = localStorage.getItem(this.getStorageKey());
      if (scoped) return JSON.parse(scoped);
      const legacy = localStorage.getItem(STORAGE_RESULTS_KEY);
      if (legacy) {
        localStorage.setItem(this.getStorageKey(), legacy);
        localStorage.removeItem(STORAGE_RESULTS_KEY);
        return JSON.parse(legacy);
      }
      return {};
    } catch {
      return {};
    }
  }

  private saveStoredResults(results: Record<string, QuizResult>) {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(this.getStorageKey(), JSON.stringify(results));
    } catch (e) {
      console.warn("Could not save results to localStorage", e);
    }
  }

  async evaluateQuiz(
    quiz: Quiz,
    userAnswers: Record<string, string | string[]>,
    timeSpentSeconds: number,
    attemptId?: string
  ): Promise<QuizResult> {
    if (typeof window !== "undefined" && isExternalBackendConfigured() && getAuthToken()) {
      try {
        const res = await fetchWithRetry(getApiUrl("/api/results/evaluate"), {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify({
            quizId: quiz.id,
            userAnswers,
            timeSpentSeconds,
            attemptId,
            quizSnapshot: quiz,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.result) {
            const all = this.getStoredResults();
            all[data.result.id] = data.result;
            this.saveStoredResults(all);
            return data.result;
          }
        }
      } catch (e) {
        console.warn("Server-side evaluation unavailable, using local fallback:", e);
      }
    }

    // Client-side fallback evaluation for offline/guest sessions
    const questionResults: QuestionResultItem[] = [];
    let correctCount = 0;
    let incorrectCount = 0;
    let unattemptedCount = 0;
    let totalScore = 0;
    let maxScore = 0;

    const topicStats: Record<string, { total: number; correct: number }> = {};

    for (const q of quiz.questions) {
      maxScore += q.points;
      const userAns = userAnswers[q.id];

      if (!topicStats[q.topicTag]) {
        topicStats[q.topicTag] = { total: 0, correct: 0 };
      }
      topicStats[q.topicTag].total += 1;

      // Unattempted check
      const isUnattempted =
        userAns === undefined ||
        userAns === null ||
        (Array.isArray(userAns) ? userAns.length === 0 : String(userAns).trim().length === 0);

      if (isUnattempted) {
        unattemptedCount += 1;
        questionResults.push({
          question: q,
          userAnswer: null,
          isCorrect: false,
          scoreAwarded: 0,
          maxScore: q.points,
          explanation: q.explanation || "No explanation recorded.",
        });
        continue;
      }

      // Check correctness by question type
      let isCorrect = false;

      if (q.type === "multiple-select") {
        const correctKeys: string[] = Array.isArray(q.correctAnswer)
          ? q.correctAnswer.filter((k): k is string => Boolean(k))
          : q.correctAnswer
          ? [q.correctAnswer]
          : [];
        const userKeys: string[] = Array.isArray(userAns)
          ? userAns.filter((k): k is string => Boolean(k))
          : userAns
          ? [userAns]
          : [];

        const hasAllCorrect = correctKeys.length > 0 && correctKeys.every((k) => userKeys.includes(k));
        const hasNoExtras = userKeys.every((k) => correctKeys.includes(k));
        isCorrect = hasAllCorrect && hasNoExtras;
      } else if (q.type === "fill-in-the-blank") {
        const targetStr = String(q.correctAnswer ?? "").replace(/\s+/g, " ").toLowerCase().trim();
        const userStr = String(userAns).replace(/\s+/g, " ").toLowerCase().trim();
        isCorrect = Boolean(targetStr) && targetStr === userStr;
      } else if (q.type === "short-answer") {
        const targetStr = String(q.correctAnswer ?? "").replace(/\s+/g, " ").toLowerCase().trim();
        const userStr = String(userAns).replace(/\s+/g, " ").toLowerCase().trim();
        if (!targetStr || !userStr) {
          isCorrect = false;
        } else if (
          userStr === targetStr ||
          (targetStr.length >= 4 && (userStr.includes(targetStr) || (userStr.length >= 4 && targetStr.includes(userStr))))
        ) {
          isCorrect = true;
        } else {
          const keywords = (targetStr.match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3);
          const userWords = new Set(userStr.match(/[a-z0-9]+/g) || []);
          const matches = keywords.filter((w) => userWords.has(w) || userStr.includes(w));
          const required = keywords.length <= 2 ? 1 : Math.max(2, Math.ceil(keywords.length / 2));
          isCorrect = keywords.length > 0 && matches.length >= required;
        }
      } else if (q.type === "true-false") {
        isCorrect = normalizeTrueFalse(q.correctAnswer) === normalizeTrueFalse(userAns);
      } else {
        // Single choice, Scenario
        isCorrect = String(q.correctAnswer ?? "").trim().toLowerCase() === String(userAns).trim().toLowerCase();
      }

      if (isCorrect) {
        correctCount += 1;
        totalScore += q.points;
        topicStats[q.topicTag].correct += 1;
      } else {
        incorrectCount += 1;
      }

      questionResults.push({
        question: q,
        userAnswer: userAns,
        isCorrect,
        scoreAwarded: isCorrect ? q.points : 0,
        maxScore: q.points,
        explanation: q.explanation || "No explanation provided.",
      });
    }

    const scorePercentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
    const attemptedCount = correctCount + incorrectCount;
    const accuracy = attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0;

    // Determine performance grade
    let grade: PerformanceGrade = "F";
    if (scorePercentage >= 90) grade = "A+";
    else if (scorePercentage >= 80) grade = "A";
    else if (scorePercentage >= 70) grade = "B";
    else if (scorePercentage >= 60) grade = "C";
    else if (scorePercentage >= 50) grade = "D";

    // Build topic breakdowns
    const topicBreakdown: TopicPerformance[] = Object.entries(topicStats).map(([topic, stats]) => {
      const acc = Math.round((stats.correct / stats.total) * 100);
      return {
        topic,
        totalQuestions: stats.total,
        correctCount: stats.correct,
        accuracy: acc,
        status: acc >= 75 ? "strong" : acc < 60 ? "weak" : "moderate",
      };
    });

    const strongTopics = topicBreakdown.filter((t) => t.status === "strong").map((t) => t.topic);
    const weakTopics = topicBreakdown.filter((t) => t.status === "weak").map((t) => t.topic);

    // Contextual recommendations
    const recommendations: string[] = [];
    if (weakTopics.length > 0) {
      recommendations.push(
        `Focus revision on '${weakTopics.join(", ")}' where accuracy fell below 60%.`
      );
    }
    if (unattemptedCount > 0) {
      recommendations.push(
        `Practice pacing strategies to avoid leaving ${unattemptedCount} questions unattempted before time expires.`
      );
    }
    if (scorePercentage >= 85) {
      recommendations.push(
        "Outstanding command of foundational concepts. Ready to advance to Hard or Mixed problem tiers."
      );
    } else {
      recommendations.push(
        "Review the step-by-step explanations below to address conceptual misconceptions before attempting your next quiz."
      );
    }

    const result: QuizResult = {
      id: attemptId || `res_${Date.now()}`,
      quizId: quiz.id,
      quizTitle: quiz.title,
      subject: quiz.subject,
      topic: quiz.topic,
      completedAt: new Date().toISOString(),
      timeSpentSeconds,
      totalQuestions: quiz.questions.length,
      correctAnswers: correctCount,
      incorrectAnswers: incorrectCount,
      unattemptedQuestions: unattemptedCount,
      score: totalScore,
      maxScore,
      scorePercentage,
      accuracy,
      grade,
      topicBreakdown,
      weakTopics,
      strongTopics,
      recommendations,
      questionResults,
    };

    await this.saveResult(result);
    return result;
  }

  async saveResult(result: QuizResult): Promise<void> {
    const all = this.getStoredResults();
    all[result.id] = result;
    this.saveStoredResults(all);

    if (typeof window !== "undefined" && isExternalBackendConfigured() && getAuthToken()) {
      try {
        await fetchWithRetry(getApiUrl("/api/results"), {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify(result),
        });
      } catch (e) {
        console.warn("Could not sync quiz result to SQLite backend:", e);
      }
    }
  }

  async getResultById(resultId: string): Promise<QuizResult | null> {
    if (typeof window !== "undefined" && isExternalBackendConfigured() && getAuthToken()) {
      try {
        const res = await fetchWithRetry(getApiUrl(`/api/results/${encodeURIComponent(resultId)}`), {
          headers: getAuthHeaders(),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.result) return data.result;
        }
      } catch {
        // Fallback to local cache
      }
    }
    const all = this.getStoredResults();
    return all[resultId] || null;
  }

  async getAllResults(): Promise<QuizResult[]> {
    const localMap = this.getStoredResults();
    if (typeof window !== "undefined" && isExternalBackendConfigured() && getAuthToken()) {
      try {
        const res = await fetchWithRetry(getApiUrl("/api/results"), {
          headers: getAuthHeaders(),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.results)) {
            const remoteIds = new Set(data.results.map((r: QuizResult) => r.id));
            const merged = [...data.results];
            for (const localRes of Object.values(localMap)) {
              if (!remoteIds.has(localRes.id)) {
                merged.push(localRes);
                void fetch(getApiUrl("/api/results"), {
                  method: "POST",
                  headers: getAuthHeaders(),
                  body: JSON.stringify(localRes),
                }).catch(() => {});
              }
            }
            return merged.sort(
              (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
            );
          }
        }
      } catch {
        // Fallback to local cache
      }
    }
    return Object.values(localMap).sort(
      (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
    );
  }
}

export const resultsService: IResultsService = new MockResultsService();
