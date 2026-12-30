import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from app.config import settings


def _connect() -> sqlite3.Connection:
    db_path = Path(settings.SQLITE_DB_PATH)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    try:
        conn.execute("PRAGMA journal_mode = WAL;")
    except sqlite3.OperationalError:
        pass
    return conn


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _migrate_verification_codes(conn: sqlite3.Connection) -> None:
    """Ensure verification_codes supports composite (email, purpose) key, attempt tracking, and cooldown."""
    cols = {row["name"] for row in conn.execute("PRAGMA table_info(verification_codes)").fetchall()}
    if not cols:
        return
    if "attempts" not in cols or "last_sent_at" not in cols:
        conn.executescript(
            """
            DROP TABLE IF EXISTS verification_codes_old;
            ALTER TABLE verification_codes RENAME TO verification_codes_old;
            CREATE TABLE verification_codes (
                email TEXT NOT NULL,
                purpose TEXT NOT NULL DEFAULT 'verify_email',
                code TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                last_sent_at REAL NOT NULL DEFAULT 0,
                expires_at REAL NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (email, purpose)
            );
            INSERT OR IGNORE INTO verification_codes (email, purpose, code, attempts, last_sent_at, expires_at, created_at)
            SELECT email, COALESCE(purpose, 'verify_email'), code, 0, 0, expires_at, created_at
            FROM verification_codes_old;
            DROP TABLE verification_codes_old;
            """
        )


def init_db() -> None:
    """Create all SQLite tables and indexes idempotently."""
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'student',
                education_level TEXT NOT NULL DEFAULT 'undergraduate',
                preferred_language TEXT NOT NULL DEFAULT 'english',
                bio TEXT,
                avatar_url TEXT,
                email_verified INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                expires_at REAL NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS verification_codes (
                email TEXT NOT NULL,
                purpose TEXT NOT NULL DEFAULT 'verify_email',
                code TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                last_sent_at REAL NOT NULL DEFAULT 0,
                expires_at REAL NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (email, purpose)
            );

            CREATE TABLE IF NOT EXISTS quizzes (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                title TEXT NOT NULL,
                subject TEXT NOT NULL,
                topic TEXT NOT NULL,
                education_level TEXT NOT NULL,
                difficulty TEXT NOT NULL,
                language TEXT NOT NULL DEFAULT 'english',
                time_limit_minutes INTEGER NOT NULL DEFAULT 15,
                question_count INTEGER NOT NULL,
                questions_json TEXT NOT NULL,
                tags_json TEXT NOT NULL DEFAULT '[]',
                custom_instructions TEXT,
                source_document_name TEXT,
                is_draft INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS quiz_results (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                quiz_id TEXT NOT NULL,
                quiz_title TEXT NOT NULL,
                subject TEXT NOT NULL,
                topic TEXT NOT NULL,
                completed_at TEXT NOT NULL,
                time_spent_seconds INTEGER NOT NULL DEFAULT 0,
                total_questions INTEGER NOT NULL,
                correct_answers INTEGER NOT NULL,
                incorrect_answers INTEGER NOT NULL,
                unattempted_questions INTEGER NOT NULL,
                score REAL NOT NULL,
                max_score REAL NOT NULL,
                score_percentage REAL NOT NULL,
                accuracy REAL NOT NULL,
                grade TEXT NOT NULL,
                topic_breakdown_json TEXT NOT NULL DEFAULT '[]',
                weak_topics_json TEXT NOT NULL DEFAULT '[]',
                strong_topics_json TEXT NOT NULL DEFAULT '[]',
                recommendations_json TEXT NOT NULL DEFAULT '[]',
                question_results_json TEXT NOT NULL DEFAULT '[]',
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
            );

            CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
            CREATE INDEX IF NOT EXISTS idx_quizzes_user_created ON quizzes (user_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_results_user_completed ON quiz_results (user_id, completed_at DESC);
            """
        )
        _migrate_verification_codes(conn)
