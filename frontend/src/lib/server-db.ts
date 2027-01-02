import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { BlobNotFoundError, del, get, list, put } from "@vercel/blob";
import type { EducationLevel, Quiz, QuizLanguage } from "@/types/quiz";
import type { Question } from "@/types/question";
import type { PerformanceGrade, QuestionResultItem, QuizResult, TopicPerformance } from "@/types/result";
import type { UserProfile, UserRole } from "@/types/user";

export interface StoredUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  role: UserRole;
  educationLevel: string;
  preferredLanguage: string;
  bio: string;
  avatarUrl?: string | null;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StoredSessionRecord {
  userId: string;
  email: string;
  expiresAt: number;
  createdAt: string;
}

interface StoredOtpRecord {
  code: string;
  attempts: number;
  lastSentAt: number;
  expiresAt: number;
}

export class AuthConflictError extends Error {}
export class AuthPermissionError extends Error {}
export class AuthUnauthorizedError extends Error {}

const PBKDF2_ITERATIONS = 120_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 15 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const LOCAL_DB_DIR = path.join(process.cwd(), ".data", "vibequiz-db");

function hasVercelBlobConfig(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

export function isSmtpConfigured(): boolean {
  const user = process.env.SMTP_USER || "";
  const pass = process.env.SMTP_PASSWORD || "";
  return Boolean(user && pass && !user.startsWith("your-") && !pass.startsWith("your-"));
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function userByEmailPath(email: string): string {
  return `db/users/by-email/${sha256Hex(email.trim().toLowerCase())}.json`;
}

function userByIdPath(userId: string): string {
  return `db/users/by-id/${userId}.json`;
}

function sessionPath(token: string): string {
  return `db/sessions/${sha256Hex(token)}.json`;
}

function otpPath(purpose: "verify_email" | "reset_password", email: string): string {
  return `db/otp/${purpose}/${sha256Hex(email.trim().toLowerCase())}.json`;
}

function quizPath(userId: string, quizId: string): string {
  const safeId = quizId.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `db/quizzes/${userId}/${safeId}.json`;
}

function resultPath(userId: string, resultId: string): string {
  const safeId = resultId.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `db/results/${userId}/${safeId}.json`;
}

async function readRecord<T>(relPath: string): Promise<T | null> {
  if (hasVercelBlobConfig()) {
    try {
      const res = await get(relPath, { access: "private", useCache: false });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      return (await new Response(res.stream).json()) as T;
    } catch (err: unknown) {
      if (
        err instanceof BlobNotFoundError ||
        (typeof err === "object" && err !== null && "status" in err && (err as { status?: number }).status === 404)
      ) {
        return null;
      }
      throw err;
    }
  }

  try {
    const raw = await fs.readFile(path.join(LOCAL_DB_DIR, relPath), "utf-8");
    return JSON.parse(raw) as T;
  } catch (err: unknown) {
    if (typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

async function writeRecord<T>(relPath: string, data: T): Promise<void> {
  const payload = JSON.stringify(data);
  if (hasVercelBlobConfig()) {
    await put(relPath, payload, {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
    });
    return;
  }

  const fullPath = path.join(LOCAL_DB_DIR, relPath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, payload, "utf-8");
}

async function deleteRecord(relPath: string): Promise<void> {
  if (hasVercelBlobConfig()) {
    try {
      await del(relPath);
    } catch {
      // Ignore missing blob on delete
    }
    return;
  }

  try {
    await fs.unlink(path.join(LOCAL_DB_DIR, relPath));
  } catch {
    // Ignore missing local file
  }
}

async function listRecordPaths(prefix: string): Promise<string[]> {
  if (hasVercelBlobConfig()) {
    const paths: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, limit: 1000, cursor });
      for (const item of page.blobs) {
        if (item.pathname.endsWith(".json")) {
          paths.push(item.pathname);
        }
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return paths;
  }

  const dir = path.join(LOCAL_DB_DIR, prefix);
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.endsWith(".json"))
      .map((e) => `${prefix.replace(/\/+$/, "")}/${e.name}`);
  } catch {
    return [];
  }
}

export function validateEmail(email: string): string {
  const normalized = (email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(normalized)) {
    throw new Error("Please provide a valid email address.");
  }
  return normalized;
}

export function validatePasswordStrength(password: string): void {
  if (!password || password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error("Password must be at least 8 characters and include an uppercase letter and a number.");
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const digest = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 32, "sha256").toString("hex");
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${salt}$${digest}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const [scheme, iterRaw, salt, expectedHex] = storedHash.split("$");
    if (scheme !== "pbkdf2_sha256" || !salt || !expectedHex) return false;
    const iterations = Number(iterRaw);
    if (!Number.isFinite(iterations) || iterations <= 0) return false;
    const derived = crypto.pbkdf2Sync(password, salt, iterations, 32, "sha256");
    const expected = Buffer.from(expectedHex, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function toPublicUser(record: StoredUserRecord): UserProfile {
  return {
    id: record.id,
    fullName: record.fullName,
    email: record.email,
    avatarUrl: record.avatarUrl || undefined,
    role: record.role,
    educationLevel: record.educationLevel,
    preferredLanguage: record.preferredLanguage,
    bio: record.bio || "",
    createdAt: record.createdAt,
  };
}

async function createSession(record: StoredUserRecord): Promise<string> {
  const token = `vq_${crypto.randomBytes(32).toString("base64url")}`;
  const session: StoredSessionRecord = {
    userId: record.id,
    email: record.email,
    expiresAt: Date.now() + SESSION_TTL_MS,
    createdAt: new Date().toISOString(),
  };
  await writeRecord(sessionPath(token), session);
  return token;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (!auth) return null;
  const idx = auth.indexOf(" ");
  if (idx <= 0) return null;
  const scheme = auth.slice(0, idx).toLowerCase();
  const token = auth.slice(idx + 1).trim();
  return scheme === "bearer" && token ? token : null;
}

export async function getAuthenticatedContext(
  req: Request
): Promise<{ user: UserProfile; record: StoredUserRecord; token: string } | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  const session = await readRecord<StoredSessionRecord>(sessionPath(token));
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    await deleteRecord(sessionPath(token));
    return null;
  }

  const record = await readRecord<StoredUserRecord>(userByEmailPath(session.email));
  if (!record) return null;

  return { user: toPublicUser(record), record, token };
}

export async function registerUser(
  fullName: string,
  email: string,
  password: string,
  autoVerify = false
): Promise<{ user: UserProfile; token: string | null }> {
  const normalized = validateEmail(email);
  validatePasswordStrength(password);
  const trimmedName = (fullName || "").trim();
  if (trimmedName.length < 2) {
    throw new Error("Full name must be at least 2 characters.");
  }

  const existing = await readRecord<StoredUserRecord>(userByEmailPath(normalized));
  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);

  if (existing) {
    if (existing.emailVerified) {
      throw new AuthConflictError("An account with this email already exists.");
    }
    const updated: StoredUserRecord = {
      ...existing,
      fullName: trimmedName,
      passwordHash,
      emailVerified: autoVerify,
      updatedAt: now,
    };
    await writeRecord(userByEmailPath(normalized), updated);
    await writeRecord(userByIdPath(updated.id), { email: normalized });
    const token = autoVerify ? await createSession(updated) : null;
    return { user: toPublicUser(updated), token };
  }

  const record: StoredUserRecord = {
    id: `usr_${crypto.randomBytes(8).toString("hex")}`,
    email: normalized,
    passwordHash,
    fullName: trimmedName,
    role: "student",
    educationLevel: "undergraduate",
    preferredLanguage: "english",
    bio: "",
    avatarUrl: null,
    emailVerified: autoVerify,
    createdAt: now,
    updatedAt: now,
  };

  await writeRecord(userByEmailPath(normalized), record);
  await writeRecord(userByIdPath(record.id), { email: normalized });
  const token = autoVerify ? await createSession(record) : null;
  return { user: toPublicUser(record), token };
}

export async function authenticateUser(
  email: string,
  password: string
): Promise<{ user: UserProfile; token: string }> {
  const normalized = (email || "").trim().toLowerCase();
  const record = normalized ? await readRecord<StoredUserRecord>(userByEmailPath(normalized)) : null;

  if (!record || !verifyPassword(password, record.passwordHash)) {
    throw new AuthUnauthorizedError("Invalid email or password.");
  }

  if (isSmtpConfigured() && !record.emailVerified) {
    throw new AuthPermissionError(
      "Email not verified. Please check your inbox and verify your account before signing in."
    );
  }

  const token = await createSession(record);
  return { user: toPublicUser(record), token };
}

export async function getUserByEmail(email: string): Promise<StoredUserRecord | null> {
  const normalized = (email || "").trim().toLowerCase();
  if (!normalized) return null;
  return readRecord<StoredUserRecord>(userByEmailPath(normalized));
}

export async function issueSessionForEmail(
  email: string
): Promise<{ user: UserProfile; token: string } | null> {
  const normalized = (email || "").trim().toLowerCase();
  if (!normalized) return null;
  const record = await readRecord<StoredUserRecord>(userByEmailPath(normalized));
  if (!record) return null;

  const updated: StoredUserRecord = {
    ...record,
    emailVerified: true,
    updatedAt: new Date().toISOString(),
  };
  await writeRecord(userByEmailPath(normalized), updated);
  const token = await createSession(updated);
  return { user: toPublicUser(updated), token };
}

export async function revokeSessionToken(token: string | null): Promise<void> {
  if (!token) return;
  await deleteRecord(sessionPath(token));
}

export async function updateUserProfile(
  record: StoredUserRecord,
  updates: {
    fullName?: string | null;
    educationLevel?: string | null;
    preferredLanguage?: string | null;
    bio?: string | null;
  }
): Promise<UserProfile> {
  const updated: StoredUserRecord = {
    ...record,
    fullName: updates.fullName?.trim() ? updates.fullName.trim() : record.fullName,
    educationLevel: (updates.educationLevel as EducationLevel | string) || record.educationLevel,
    preferredLanguage: (updates.preferredLanguage as QuizLanguage | string) || record.preferredLanguage,
    bio: updates.bio !== undefined && updates.bio !== null ? updates.bio : record.bio,
    updatedAt: new Date().toISOString(),
  };
  await writeRecord(userByEmailPath(record.email), updated);
  return toPublicUser(updated);
}

export async function changeUserPassword(
  record: StoredUserRecord,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!verifyPassword(currentPassword, record.passwordHash)) {
    throw new Error("Current password is incorrect.");
  }
  validatePasswordStrength(newPassword);
  const updated: StoredUserRecord = {
    ...record,
    passwordHash: hashPassword(newPassword),
    updatedAt: new Date().toISOString(),
  };
  await writeRecord(userByEmailPath(record.email), updated);
}

export async function resetPasswordForEmail(email: string, newPassword: string): Promise<void> {
  const normalized = (email || "").trim().toLowerCase();
  const record = await readRecord<StoredUserRecord>(userByEmailPath(normalized));
  if (!record) {
    throw new Error("No account found with that email address.");
  }
  validatePasswordStrength(newPassword);
  const updated: StoredUserRecord = {
    ...record,
    passwordHash: hashPassword(newPassword),
    updatedAt: new Date().toISOString(),
  };
  await writeRecord(userByEmailPath(normalized), updated);
}

export async function checkOtpCooldown(
  email: string,
  purpose: "verify_email" | "reset_password"
): Promise<number | null> {
  const existing = await readRecord<StoredOtpRecord>(otpPath(purpose, email));
  if (existing && existing.lastSentAt) {
    const elapsed = Date.now() - existing.lastSentAt;
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      return Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
    }
  }
  return null;
}

export async function storeOtpCode(
  email: string,
  purpose: "verify_email" | "reset_password",
  code: string
): Promise<void> {
  const now = Date.now();
  await writeRecord<StoredOtpRecord>(otpPath(purpose, email), {
    code: code.trim(),
    attempts: 0,
    lastSentAt: now,
    expiresAt: now + OTP_TTL_MS,
  });
}

export async function verifyStoredOtpCode(
  email: string,
  purpose: "verify_email" | "reset_password",
  submittedCode: string
): Promise<boolean> {
  const key = otpPath(purpose, email);
  const record = await readRecord<StoredOtpRecord>(key);
  if (!record) return false;

  if (Date.now() > record.expiresAt || record.attempts >= MAX_OTP_ATTEMPTS) {
    await deleteRecord(key);
    return false;
  }

  const expectedBuf = Buffer.from(record.code.trim());
  const actualBuf = Buffer.from(submittedCode.trim());
  if (expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    await deleteRecord(key);
    return true;
  }

  const nextAttempts = record.attempts + 1;
  if (nextAttempts >= MAX_OTP_ATTEMPTS) {
    await deleteRecord(key);
  } else {
    await writeRecord<StoredOtpRecord>(key, { ...record, attempts: nextAttempts });
  }
  return false;
}

export function stripQuizAnswers(quiz: Quiz): Quiz {
  return {
    ...quiz,
    questions: (quiz.questions || []).map((q) => {
      const rest: Question = {
        id: q.id,
        quizId: q.quizId,
        order: q.order,
        type: q.type,
        difficulty: q.difficulty,
        questionText: q.questionText,
        scenarioContext: q.scenarioContext,
        options: q.options,
        topicTag: q.topicTag,
        points: q.points,
      };
      return rest;
    }),
  };
}

export async function saveUserQuiz(userId: string, quiz: Quiz): Promise<Quiz> {
  const now = new Date().toISOString();
  const quizId = quiz.id || `quiz_${Date.now()}`;
  const stored: Quiz = {
    ...quiz,
    id: quizId,
    userId,
    questionCount: quiz.questionCount || quiz.questions?.length || 0,
    createdAt: quiz.createdAt || now,
    updatedAt: now,
  };
  await writeRecord(quizPath(userId, quizId), stored);
  return stored;
}

export async function getUserQuiz(userId: string, quizId: string): Promise<Quiz | null> {
  return readRecord<Quiz>(quizPath(userId, quizId));
}

export async function listUserQuizzes(userId: string): Promise<Quiz[]> {
  const paths = await listRecordPaths(`db/quizzes/${userId}/`);
  const loaded = await Promise.all(paths.map((p) => readRecord<Quiz>(p)));
  return loaded
    .filter((q): q is Quiz => Boolean(q))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function deleteUserQuiz(userId: string, quizId: string): Promise<boolean> {
  const existing = await getUserQuiz(userId, quizId);
  if (!existing) return false;
  await deleteRecord(quizPath(userId, quizId));
  return true;
}

export async function saveUserResult(userId: string, result: QuizResult): Promise<QuizResult> {
  const resultId = result.id || `res_${Date.now()}`;
  const stored: QuizResult = {
    ...result,
    id: resultId,
    completedAt: result.completedAt || new Date().toISOString(),
  };
  await writeRecord(resultPath(userId, resultId), stored);
  return stored;
}

export async function getUserResult(userId: string, resultId: string): Promise<QuizResult | null> {
  return readRecord<QuizResult>(resultPath(userId, resultId));
}

export async function listUserResults(userId: string): Promise<QuizResult[]> {
  const paths = await listRecordPaths(`db/results/${userId}/`);
  const loaded = await Promise.all(paths.map((p) => readRecord<QuizResult>(p)));
  return loaded
    .filter((r): r is QuizResult => Boolean(r))
    .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
}

export async function clearUserData(userId: string): Promise<{ deletedQuizzes: number; deletedResults: number }> {
  const [qPaths, rPaths] = await Promise.all([
    listRecordPaths(`db/quizzes/${userId}/`),
    listRecordPaths(`db/results/${userId}/`),
  ]);
  await Promise.all([...qPaths.map((p) => deleteRecord(p)), ...rPaths.map((p) => deleteRecord(p))]);
  return { deletedQuizzes: qPaths.length, deletedResults: rPaths.length };
}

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

function normalizeText(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isQuestionAnswerCorrect(q: Question, userAns: string | string[]): boolean {
  if (q.type === "multiple-select") {
    const expected = (Array.isArray(q.correctAnswer) ? q.correctAnswer : [q.correctAnswer ?? ""])
      .map((x) => String(x).trim().toLowerCase())
      .filter(Boolean)
      .sort();
    const actual = (Array.isArray(userAns) ? userAns : [userAns])
      .map((x) => String(x).trim().toLowerCase())
      .filter(Boolean)
      .sort();
    return expected.length > 0 && expected.length === actual.length && expected.every((v, i) => v === actual[i]);
  }
  if (q.type === "true-false") {
    return normalizeTrueFalse(userAns) === normalizeTrueFalse(q.correctAnswer);
  }
  if (q.type === "fill-in-the-blank") {
    const expected = normalizeText(q.correctAnswer);
    return Boolean(expected) && normalizeText(userAns) === expected;
  }
  if (q.type === "short-answer") {
    const expected = normalizeText(q.correctAnswer);
    const actual = normalizeText(userAns);
    if (!expected || !actual) return false;
    if (actual === expected) return true;
    if (expected.length >= 4 && (actual.includes(expected) || (actual.length >= 4 && expected.includes(actual)))) {
      return true;
    }
    const keywords = (expected.match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3);
    if (keywords.length === 0) return actual === expected;
    const userWords = new Set(actual.match(/[a-z0-9]+/g) || []);
    const matched = keywords.filter((kw) => userWords.has(kw) || actual.includes(kw));
    const needed = keywords.length <= 2 ? 1 : Math.max(2, Math.ceil(keywords.length / 2));
    return matched.length >= needed;
  }
  return normalizeText(userAns) === normalizeText(q.correctAnswer);
}

export async function evaluateQuizSubmission(
  userId: string,
  quizId: string,
  userAnswers: Record<string, string | string[]>,
  timeSpentSeconds: number,
  attemptId?: string,
  quizSnapshot?: Quiz | null
): Promise<QuizResult> {
  const authoritative = await getUserQuiz(userId, quizId);
  const quiz = authoritative || quizSnapshot;
  if (!quiz || !Array.isArray(quiz.questions) || quiz.questions.length === 0) {
    throw new Error("Quiz not found or contains no questions.");
  }

  let correctCount = 0;
  let incorrectCount = 0;
  let unattemptedCount = 0;
  let totalScore = 0;
  let maxScore = 0;
  const topicStats: Record<string, { total: number; correct: number }> = {};
  const questionResults: QuestionResultItem[] = [];

  for (const q of quiz.questions) {
    const points = Number(q.points) || 1;
    maxScore += points;
    const tag = q.topicTag || quiz.topic || "General";
    if (!topicStats[tag]) topicStats[tag] = { total: 0, correct: 0 };
    topicStats[tag].total += 1;

    const userAns = userAnswers[q.id];
    const isEmpty =
      userAns === undefined ||
      userAns === null ||
      (Array.isArray(userAns) ? userAns.length === 0 : String(userAns).trim().length === 0);

    if (isEmpty) {
      unattemptedCount += 1;
      questionResults.push({
        question: q,
        userAnswer: null,
        isCorrect: false,
        scoreAwarded: 0,
        maxScore: points,
        explanation: q.explanation || "No explanation recorded.",
      });
      continue;
    }

    const isCorrect = isQuestionAnswerCorrect(q, userAns);
    if (isCorrect) {
      correctCount += 1;
      totalScore += points;
      topicStats[tag].correct += 1;
    } else {
      incorrectCount += 1;
    }

    questionResults.push({
      question: q,
      userAnswer: userAns,
      isCorrect,
      scoreAwarded: isCorrect ? points : 0,
      maxScore: points,
      explanation: q.explanation || "No explanation provided.",
    });
  }

  const scorePercentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
  const attemptedCount = correctCount + incorrectCount;
  const accuracy = attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0;

  let grade: PerformanceGrade = "F";
  if (scorePercentage >= 90) grade = "A+";
  else if (scorePercentage >= 80) grade = "A";
  else if (scorePercentage >= 70) grade = "B";
  else if (scorePercentage >= 60) grade = "C";
  else if (scorePercentage >= 50) grade = "D";

  const topicBreakdown: TopicPerformance[] = Object.entries(topicStats).map(([topic, stat]) => {
    const acc = stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0;
    return {
      topic,
      totalQuestions: stat.total,
      correctCount: stat.correct,
      accuracy: acc,
      status: acc >= 75 ? "strong" : acc < 60 ? "weak" : "moderate",
    };
  });

  const strongTopics = topicBreakdown.filter((t) => t.status === "strong").map((t) => t.topic);
  const weakTopics = topicBreakdown.filter((t) => t.status === "weak").map((t) => t.topic);
  const recommendations: string[] = [];

  if (weakTopics.length > 0) {
    recommendations.push(`Focus revision on '${weakTopics.join(", ")}' where accuracy fell below 60%.`);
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
    quizId: quiz.id || quizId,
    quizTitle: quiz.title || "Quiz",
    subject: quiz.subject || "General",
    topic: quiz.topic || "General",
    completedAt: new Date().toISOString(),
    timeSpentSeconds: Math.max(1, Math.round(timeSpentSeconds || 1)),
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

  return saveUserResult(userId, result);
}
