import { resultsService } from "@/services/results.service";
import { PerformanceTrendPoint, SubjectPerformancePoint } from "@/mocks/quizzes";
import { QuizResult } from "@/types/result";

function toLocalDateKey(input: Date | string): string {
  const d = typeof input === "string" ? new Date(input) : input;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function computeStudyStreak(results: QuizResult[]): number {
  if (!results || results.length === 0) return 0;
  const uniqueDates = new Set(results.map((r) => toLocalDateKey(r.completedAt)));
  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterday);

  let cursor: Date;
  if (uniqueDates.has(todayKey)) {
    cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  } else if (uniqueDates.has(yesterdayKey)) {
    cursor = yesterday;
  } else {
    return 0;
  }

  let streak = 0;
  while (uniqueDates.has(toLocalDateKey(cursor))) {
    streak += 1;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
  }
  return streak;
}

export function computeRollingScoreTrend(
  results: QuizResult[],
  limit = 10
): PerformanceTrendPoint[] {
  if (!results || results.length === 0) return [];
  const chronological = [...results].reverse().slice(-limit);
  let runningSum = 0;
  return chronological.map((r, idx) => {
    const score = Math.round(r.scorePercentage || 0);
    runningSum += score;
    const d = new Date(r.completedAt);
    return {
      date: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      score,
      platformAvg: Math.round(runningSum / (idx + 1)),
    };
  });
}

export interface DifficultyBreakdownPoint {
  difficulty: "Easy" | "Medium" | "Hard";
  accuracy: number;
  attemptedCount: number;
}

export interface TopicMasteryItem {
  topic: string;
  subject: string;
  accuracy: number;
  attempts: number;
  status: "strong" | "moderate" | "weak";
}

export interface AnalyticsSummary {
  averageScore: number;
  totalQuizzes: number;
  questionsAttempted: number;
  completionRate: number;
  studyStreakDays: number;
  scoreTrend: PerformanceTrendPoint[];
  subjectPerformance: SubjectPerformancePoint[];
  difficultyBreakdown: DifficultyBreakdownPoint[];
  strongTopics: TopicMasteryItem[];
  weakTopics: TopicMasteryItem[];
}

export interface IAnalyticsService {
  getSummary(): Promise<AnalyticsSummary>;
}

class DynamicAnalyticsService implements IAnalyticsService {
  async getSummary(): Promise<AnalyticsSummary> {
    const results = await resultsService.getAllResults();

    if (!results || results.length === 0) {
      return {
        averageScore: 0,
        totalQuizzes: 0,
        questionsAttempted: 0,
        completionRate: 0,
        studyStreakDays: 0,
        scoreTrend: [],
        subjectPerformance: [],
        difficultyBreakdown: [
          { difficulty: "Easy", accuracy: 0, attemptedCount: 0 },
          { difficulty: "Medium", accuracy: 0, attemptedCount: 0 },
          { difficulty: "Hard", accuracy: 0, attemptedCount: 0 },
        ],
        strongTopics: [],
        weakTopics: [],
      };
    }

    const totalQuizzes = results.length;
    const questionsAttempted = results.reduce(
      (sum, r) => sum + (r.totalQuestions || 0),
      0
    );
    const averageScore = Math.round(
      results.reduce((sum, r) => sum + (r.scorePercentage || 0), 0) / totalQuizzes
    );
    const completionRate = 100;

    // Calculate consecutive calendar-day streak in local timezone
    const streak = computeStudyStreak(results);

    // Chronological score trend (last 10 attempts) with rolling baseline
    const scoreTrend: PerformanceTrendPoint[] = computeRollingScoreTrend(results, 10);

    // Subject performance breakdown
    const subjMap: Record<string, { totalScore: number; count: number }> = {};
    for (const r of results) {
      const s = r.subject || "General";
      if (!subjMap[s]) subjMap[s] = { totalScore: 0, count: 0 };
      subjMap[s].totalScore += r.scorePercentage;
      subjMap[s].count += 1;
    }
    const subjectPerformance: SubjectPerformancePoint[] = Object.entries(subjMap).map(
      ([subject, info]) => ({
        subject,
        score: Math.round(info.totalScore / info.count),
        quizzesCount: info.count,
      })
    );

    // Topic mastery & weak spots
    const topicStats: Record<
      string,
      { subject: string; correct: number; total: number; attempts: number }
    > = {};
    for (const r of results) {
      for (const tb of r.topicBreakdown || []) {
        if (!topicStats[tb.topic]) {
          topicStats[tb.topic] = {
            subject: r.subject || "General",
            correct: 0,
            total: 0,
            attempts: 0,
          };
        }
        topicStats[tb.topic].correct += tb.correctCount;
        topicStats[tb.topic].total += tb.totalQuestions;
        topicStats[tb.topic].attempts += 1;
      }
    }

    const allTopics: TopicMasteryItem[] = Object.entries(topicStats).map(([topic, stats]) => {
      const acc = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
      return {
        topic,
        subject: stats.subject,
        accuracy: acc,
        attempts: stats.attempts,
        status: acc >= 75 ? "strong" : acc < 60 ? "weak" : "moderate",
      };
    });

    const strongTopics = allTopics.filter((t) => t.status === "strong").slice(0, 5);
    const weakTopics = allTopics.filter((t) => t.status === "weak").slice(0, 5);

    const diffBuckets: Record<"easy" | "medium" | "hard", { correct: number; total: number }> = {
      easy: { correct: 0, total: 0 },
      medium: { correct: 0, total: 0 },
      hard: { correct: 0, total: 0 },
    };

    for (const r of results) {
      for (const qr of r.questionResults || []) {
        const rawDiff = (qr.question?.difficulty || "medium").toLowerCase();
        const key: "easy" | "medium" | "hard" =
          rawDiff === "easy" ? "easy" : rawDiff === "hard" ? "hard" : "medium";
        diffBuckets[key].total += 1;
        if (qr.isCorrect) diffBuckets[key].correct += 1;
      }
    }

    const difficultyBreakdown: DifficultyBreakdownPoint[] = (
      [
        { label: "Easy", key: "easy" },
        { label: "Medium", key: "medium" },
        { label: "Hard", key: "hard" },
      ] as const
    ).map(({ label, key }) => {
      const bucket = diffBuckets[key];
      return {
        difficulty: label,
        accuracy: bucket.total > 0 ? Math.round((bucket.correct / bucket.total) * 100) : 0,
        attemptedCount: bucket.total,
      };
    });

    return {
      averageScore,
      totalQuizzes,
      questionsAttempted,
      completionRate,
      studyStreakDays: streak,
      scoreTrend,
      subjectPerformance,
      difficultyBreakdown,
      strongTopics,
      weakTopics,
    };
  }
}

export const analyticsService: IAnalyticsService = new DynamicAnalyticsService();
