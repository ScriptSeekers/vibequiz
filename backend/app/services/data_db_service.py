import copy
import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.database import get_db


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def strip_quiz_answers(quiz: Dict[str, Any]) -> Dict[str, Any]:
    sanitized = copy.deepcopy(quiz)
    clean_questions: List[Dict[str, Any]] = []
    for q in sanitized.get("questions") or []:
        if isinstance(q, dict):
            clean_q = {k: v for k, v in q.items() if k not in {"correctAnswer", "explanation"}}
            clean_questions.append(clean_q)
    sanitized["questions"] = clean_questions
    return sanitized


def _row_to_quiz(row: Any) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "subject": row["subject"],
        "topic": row["topic"],
        "educationLevel": row["education_level"],
        "difficulty": row["difficulty"],
        "language": row["language"],
        "timeLimitMinutes": row["time_limit_minutes"],
        "questionCount": row["question_count"],
        "questions": json.loads(row["questions_json"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "userId": row["user_id"] or "anonymous",
        "tags": json.loads(row["tags_json"]),
        "customInstructions": row["custom_instructions"],
        "sourceDocumentName": row["source_document_name"],
        "isDraft": bool(row["is_draft"]),
    }


def _row_to_result(row: Any) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "quizId": row["quiz_id"],
        "quizTitle": row["quiz_title"],
        "subject": row["subject"],
        "topic": row["topic"],
        "completedAt": row["completed_at"],
        "timeSpentSeconds": row["time_spent_seconds"],
        "totalQuestions": row["total_questions"],
        "correctAnswers": row["correct_answers"],
        "incorrectAnswers": row["incorrect_answers"],
        "unattemptedQuestions": row["unattempted_questions"],
        "score": row["score"],
        "maxScore": row["max_score"],
        "scorePercentage": row["score_percentage"],
        "accuracy": row["accuracy"],
        "grade": row["grade"],
        "topicBreakdown": json.loads(row["topic_breakdown_json"]),
        "weakTopics": json.loads(row["weak_topics_json"]),
        "strongTopics": json.loads(row["strong_topics_json"]),
        "recommendations": json.loads(row["recommendations_json"]),
        "questionResults": json.loads(row["question_results_json"]),
    }


def save_quiz(quiz: Dict[str, Any], user_id: str) -> Dict[str, Any]:
    if not user_id:
        raise ValueError("Authentication required to save quizzes.")
    now = _now_iso()
    quiz_id = str(quiz.get("id") or f"quiz_{int(datetime.now().timestamp() * 1000)}")
    questions = quiz.get("questions") or []
    tags = quiz.get("tags") or []

    with get_db() as conn:
        found = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
        if not found:
            raise ValueError("Authenticated user does not exist.")

        existing = conn.execute("SELECT user_id FROM quizzes WHERE id = ?", (quiz_id,)).fetchone()
        if existing and existing["user_id"] != user_id:
            raise PermissionError("You do not have permission to modify this quiz.")

        conn.execute(
            """
            INSERT INTO quizzes (
                id, user_id, title, subject, topic, education_level, difficulty,
                language, time_limit_minutes, question_count, questions_json,
                tags_json, custom_instructions, source_document_name, is_draft,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                subject = excluded.subject,
                topic = excluded.topic,
                education_level = excluded.education_level,
                difficulty = excluded.difficulty,
                language = excluded.language,
                time_limit_minutes = excluded.time_limit_minutes,
                question_count = excluded.question_count,
                questions_json = excluded.questions_json,
                tags_json = excluded.tags_json,
                custom_instructions = excluded.custom_instructions,
                source_document_name = excluded.source_document_name,
                is_draft = excluded.is_draft,
                updated_at = excluded.updated_at
            """,
            (
                quiz_id,
                user_id,
                str(quiz.get("title") or f"{quiz.get('subject', 'Quiz')}: {quiz.get('topic', 'General')}"),
                str(quiz.get("subject") or "General"),
                str(quiz.get("topic") or "General"),
                str(quiz.get("educationLevel") or "undergraduate"),
                str(quiz.get("difficulty") or "medium"),
                str(quiz.get("language") or "english"),
                int(quiz.get("timeLimitMinutes") or 0),
                int(quiz.get("questionCount") or len(questions)),
                json.dumps(questions),
                json.dumps(tags),
                quiz.get("customInstructions"),
                quiz.get("sourceDocumentName"),
                1 if quiz.get("isDraft") else 0,
                str(quiz.get("createdAt") or now),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM quizzes WHERE id = ?", (quiz_id,)).fetchone()
        return _row_to_quiz(row)


def list_quizzes(user_id: str) -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM quizzes WHERE user_id = ? ORDER BY created_at DESC",
            (user_id,),
        ).fetchall()
        return [_row_to_quiz(r) for r in rows]


def get_quiz(quiz_id: str, user_id: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM quizzes WHERE id = ?", (quiz_id,)).fetchone()
        if not row:
            return None
        if row["user_id"] != user_id:
            raise PermissionError("You do not have access to this quiz.")
        return _row_to_quiz(row)


def delete_quiz(quiz_id: str, user_id: str) -> bool:
    with get_db() as conn:
        row = conn.execute("SELECT user_id FROM quizzes WHERE id = ?", (quiz_id,)).fetchone()
        if not row:
            return False
        if row["user_id"] != user_id:
            raise PermissionError("You do not have permission to delete this quiz.")
        cur = conn.execute("DELETE FROM quizzes WHERE id = ? AND user_id = ?", (quiz_id, user_id))
        return cur.rowcount > 0


def save_result(result: Dict[str, Any], user_id: str) -> Dict[str, Any]:
    if not user_id:
        raise ValueError("Authentication required to save results.")
    now = _now_iso()
    result_id = str(result.get("id") or f"res_{int(datetime.now().timestamp() * 1000)}")

    with get_db() as conn:
        found = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
        if not found:
            raise ValueError("Authenticated user does not exist.")

        existing = conn.execute("SELECT user_id FROM quiz_results WHERE id = ?", (result_id,)).fetchone()
        if existing and existing["user_id"] != user_id:
            raise PermissionError("You do not have permission to modify this result.")

        conn.execute(
            """
            INSERT INTO quiz_results (
                id, user_id, quiz_id, quiz_title, subject, topic, completed_at,
                time_spent_seconds, total_questions, correct_answers, incorrect_answers,
                unattempted_questions, score, max_score, score_percentage, accuracy,
                grade, topic_breakdown_json, weak_topics_json, strong_topics_json,
                recommendations_json, question_results_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                score = excluded.score,
                max_score = excluded.max_score,
                score_percentage = excluded.score_percentage,
                accuracy = excluded.accuracy,
                grade = excluded.grade,
                topic_breakdown_json = excluded.topic_breakdown_json,
                weak_topics_json = excluded.weak_topics_json,
                strong_topics_json = excluded.strong_topics_json,
                recommendations_json = excluded.recommendations_json,
                question_results_json = excluded.question_results_json
            """,
            (
                result_id,
                user_id,
                str(result.get("quizId") or ""),
                str(result.get("quizTitle") or "Quiz"),
                str(result.get("subject") or "General"),
                str(result.get("topic") or "General"),
                str(result.get("completedAt") or now),
                int(result.get("timeSpentSeconds") or 0),
                int(result.get("totalQuestions") or 0),
                int(result.get("correctAnswers") or 0),
                int(result.get("incorrectAnswers") or 0),
                int(result.get("unattemptedQuestions") or 0),
                float(result.get("score") or 0),
                float(result.get("maxScore") or 0),
                float(result.get("scorePercentage") or 0),
                float(result.get("accuracy") or 0),
                str(result.get("grade") or "F"),
                json.dumps(result.get("topicBreakdown") or []),
                json.dumps(result.get("weakTopics") or []),
                json.dumps(result.get("strongTopics") or []),
                json.dumps(result.get("recommendations") or []),
                json.dumps(result.get("questionResults") or []),
            ),
        )
        row = conn.execute("SELECT * FROM quiz_results WHERE id = ?", (result_id,)).fetchone()
        return _row_to_result(row)


def list_results(user_id: str) -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM quiz_results WHERE user_id = ? ORDER BY completed_at DESC",
            (user_id,),
        ).fetchall()
        return [_row_to_result(r) for r in rows]


def get_result(result_id: str, user_id: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM quiz_results WHERE id = ?", (result_id,)).fetchone()
        if not row:
            return None
        if row["user_id"] != user_id:
            raise PermissionError("You do not have access to this result.")
        return _row_to_result(row)


def _normalize_tf(val: Any) -> str:
    s = str(val or "").strip().lower()
    if s in {"true", "opt_true", "opt_a", "t", "1", "yes"}:
        return "opt_true"
    if s in {"false", "opt_false", "opt_b", "f", "0", "no"}:
        return "opt_false"
    return s


def _normalize_text(val: Any) -> str:
    return re.sub(r"\s+", " ", str(val or "")).strip().lower()


def _is_answer_correct(q: Dict[str, Any], user_ans: Any) -> bool:
    if user_ans is None or (isinstance(user_ans, str) and not user_ans.strip()) or (isinstance(user_ans, list) and len(user_ans) == 0):
        return False

    q_type = str(q.get("type") or "single-choice")
    correct_ans = q.get("correctAnswer")

    if q_type == "multiple-select":
        expected = sorted(str(x).strip().lower() for x in (correct_ans if isinstance(correct_ans, list) else [correct_ans]))
        actual = sorted(str(x).strip().lower() for x in (user_ans if isinstance(user_ans, list) else [user_ans]))
        return expected == actual

    if q_type == "true-false":
        return _normalize_tf(user_ans) == _normalize_tf(correct_ans)

    if q_type == "fill-in-the-blank":
        return _normalize_text(user_ans) == _normalize_text(correct_ans)

    if q_type == "short-answer":
        expected_str = _normalize_text(correct_ans)
        user_str = _normalize_text(user_ans)
        if not expected_str or not user_str:
            return False
        if user_str == expected_str:
            return True
        if len(expected_str) >= 4 and (expected_str in user_str or (len(user_str) >= 4 and user_str in expected_str)):
            return True
        keywords = [w for w in re.findall(r"[a-z0-9]+", expected_str) if len(w) >= 3]
        if not keywords:
            return user_str == expected_str
        user_words = set(re.findall(r"[a-z0-9]+", user_str))
        matched = sum(1 for kw in keywords if kw in user_words or kw in user_str)
        needed = 1 if len(keywords) <= 2 else max(2, (len(keywords) + 1) // 2)
        return matched >= needed

    # single-choice / scenario-based
    return _normalize_text(user_ans) == _normalize_text(correct_ans)


def evaluate_quiz_submission(
    quiz_id: str,
    user_id: str,
    user_answers: Dict[str, Any],
    time_spent_seconds: int,
    attempt_id: Optional[str] = None,
    quiz_snapshot: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Grade a quiz submission server-side using the authoritative SQLite quiz record
    when present (or quiz_snapshot if the quiz was only held client-side), persist
    the graded QuizResult under user_id, and return it.
    """
    authoritative_quiz = get_quiz(quiz_id, user_id)
    quiz = authoritative_quiz or quiz_snapshot
    if not quiz or not isinstance(quiz.get("questions"), list) or len(quiz["questions"]) == 0:
        raise ValueError("Quiz not found or contains no questions.")

    questions: List[Dict[str, Any]] = quiz["questions"]
    max_score = sum(int(q.get("points") or 1) for q in questions) or len(questions)
    total_questions = len(questions)
    score = 0
    correct_count = 0
    incorrect_count = 0
    unattempted_count = 0
    topic_stats: Dict[str, Dict[str, int]] = {}
    question_results: List[Dict[str, Any]] = []

    for q in questions:
        qid = str(q.get("id") or "")
        points = int(q.get("points") or 1)
        user_ans = user_answers.get(qid)
        is_empty = user_ans is None or (isinstance(user_ans, str) and not user_ans.strip()) or (isinstance(user_ans, list) and len(user_ans) == 0)
        is_correct = False if is_empty else _is_answer_correct(q, user_ans)

        if is_empty:
            unattempted_count += 1
        elif is_correct:
            correct_count += 1
            score += points
        else:
            incorrect_count += 1

        topic_tag = str(q.get("topicTag") or quiz.get("topic") or "General")
        bucket = topic_stats.setdefault(topic_tag, {"correct": 0, "total": 0})
        bucket["total"] += 1
        if is_correct:
            bucket["correct"] += 1

        question_results.append(
            {
                "question": q,
                "userAnswer": None if is_empty else user_ans,
                "isCorrect": is_correct,
                "scoreAwarded": points if is_correct else 0,
                "maxScore": points,
                "explanation": q.get("explanation") or "No explanation provided.",
            }
        )

    score_pct = round((score / max_score) * 100) if max_score > 0 else 0
    attempted_count = correct_count + incorrect_count
    accuracy = round((correct_count / attempted_count) * 100) if attempted_count > 0 else 0

    if score_pct >= 90:
        grade = "A+"
    elif score_pct >= 80:
        grade = "A"
    elif score_pct >= 70:
        grade = "B"
    elif score_pct >= 60:
        grade = "C"
    elif score_pct >= 50:
        grade = "D"
    else:
        grade = "F"

    topic_breakdown: List[Dict[str, Any]] = []
    weak_topics: List[str] = []
    strong_topics: List[str] = []
    for tag, stat in topic_stats.items():
        pct = round((stat["correct"] / stat["total"]) * 100) if stat["total"] > 0 else 0
        status = "strong" if pct >= 75 else "weak" if pct < 60 else "moderate"
        topic_breakdown.append(
            {
                "topic": tag,
                "totalQuestions": stat["total"],
                "correctCount": stat["correct"],
                "accuracy": pct,
                "status": status,
            }
        )
        if status == "weak":
            weak_topics.append(tag)
        elif status == "strong":
            strong_topics.append(tag)

    recommendations: List[str] = []
    if weak_topics:
        recommendations.append(
            f"Focus revision on '{', '.join(weak_topics[:3])}' where accuracy fell below 60%."
        )
    if unattempted_count > 0:
        recommendations.append(
            f"Practice pacing strategies to avoid leaving {unattempted_count} questions unattempted before time expires."
        )
    if score_pct >= 85:
        recommendations.append(
            f"Outstanding command of foundational concepts in {', '.join(strong_topics[:2]) or str(quiz.get('topic') or 'this topic')}. Ready to advance to Hard or Mixed problem tiers."
        )
    else:
        recommendations.append(
            "Review the step-by-step explanations below to address conceptual misconceptions before attempting your next quiz."
        )

    safe_result_id = attempt_id or f"res_{int(datetime.now().timestamp() * 1000)}"
    evaluated_payload = {
        "id": safe_result_id,
        "quizId": quiz.get("id") or quiz_id,
        "quizTitle": quiz.get("title") or "Quiz",
        "subject": quiz.get("subject") or "General",
        "topic": quiz.get("topic") or "General",
        "completedAt": _now_iso(),
        "timeSpentSeconds": max(1, int(time_spent_seconds or 1)),
        "totalQuestions": total_questions,
        "correctAnswers": correct_count,
        "incorrectAnswers": incorrect_count,
        "unattemptedQuestions": unattempted_count,
        "score": score,
        "maxScore": max_score,
        "scorePercentage": score_pct,
        "accuracy": accuracy,
        "grade": grade,
        "topicBreakdown": topic_breakdown,
        "weakTopics": weak_topics,
        "strongTopics": strong_topics,
        "recommendations": recommendations,
        "questionResults": question_results,
    }
    return save_result(evaluated_payload, user_id=user_id)


def clear_user_data(user_id: str) -> Dict[str, int]:
    with get_db() as conn:
        q_cur = conn.execute("DELETE FROM quizzes WHERE user_id = ?", (user_id,))
        r_cur = conn.execute("DELETE FROM quiz_results WHERE user_id = ?", (user_id,))
        return {"deletedQuizzes": q_cur.rowcount, "deletedResults": r_cur.rowcount}


def get_database_counts() -> Dict[str, int]:
    with get_db() as conn:
        users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        quizzes = conn.execute("SELECT COUNT(*) FROM quizzes").fetchone()[0]
        results = conn.execute("SELECT COUNT(*) FROM quiz_results").fetchone()[0]
        return {"users": users, "quizzes": quizzes, "results": results}
