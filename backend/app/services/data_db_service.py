import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.database import get_db


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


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


def save_quiz(quiz: Dict[str, Any], user_id: Optional[str] = None) -> Dict[str, Any]:
    now = _now_iso()
    quiz_id = str(quiz.get("id") or f"quiz_{int(datetime.now().timestamp() * 1000)}")
    questions = quiz.get("questions") or []
    tags = quiz.get("tags") or []
    owner_id = user_id or (quiz.get("userId") if str(quiz.get("userId", "")).startswith("usr_") else None)

    with get_db() as conn:
        # Ensure owner exists before inserting FK
        if owner_id:
            found = conn.execute("SELECT id FROM users WHERE id = ?", (owner_id,)).fetchone()
            if not found:
                owner_id = None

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
                owner_id,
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


def list_quizzes(user_id: Optional[str] = None) -> List[Dict[str, Any]]:
    with get_db() as conn:
        if user_id:
            rows = conn.execute(
                "SELECT * FROM quizzes WHERE user_id = ? ORDER BY created_at DESC",
                (user_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM quizzes WHERE user_id IS NULL ORDER BY created_at DESC"
            ).fetchall()
        return [_row_to_quiz(r) for r in rows]


def get_quiz(quiz_id: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM quizzes WHERE id = ?", (quiz_id,)).fetchone()
        return _row_to_quiz(row) if row else None


def delete_quiz(quiz_id: str, user_id: Optional[str] = None) -> bool:
    with get_db() as conn:
        if user_id:
            cur = conn.execute("DELETE FROM quizzes WHERE id = ? AND user_id = ?", (quiz_id, user_id))
        else:
            cur = conn.execute("DELETE FROM quizzes WHERE id = ?", (quiz_id,))
        return cur.rowcount > 0


def save_result(result: Dict[str, Any], user_id: Optional[str] = None) -> Dict[str, Any]:
    now = _now_iso()
    result_id = str(result.get("id") or f"res_{int(datetime.now().timestamp() * 1000)}")
    owner_id = user_id

    with get_db() as conn:
        if owner_id:
            found = conn.execute("SELECT id FROM users WHERE id = ?", (owner_id,)).fetchone()
            if not found:
                owner_id = None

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
                owner_id,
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


def list_results(user_id: Optional[str] = None) -> List[Dict[str, Any]]:
    with get_db() as conn:
        if user_id:
            rows = conn.execute(
                "SELECT * FROM quiz_results WHERE user_id = ? ORDER BY completed_at DESC",
                (user_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM quiz_results WHERE user_id IS NULL ORDER BY completed_at DESC"
            ).fetchall()
        return [_row_to_result(r) for r in rows]


def get_result(result_id: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM quiz_results WHERE id = ?", (result_id,)).fetchone()
        return _row_to_result(row) if row else None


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
