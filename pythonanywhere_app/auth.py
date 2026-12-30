import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps
from flask import request, jsonify, g, session
from werkzeug.security import generate_password_hash, check_password_hash
from db import db_conn

SESSION_DAYS = 14


def hash_password(password: str) -> str:
    return generate_password_hash(password)


def verify_password(password: str, stored_hash: str) -> bool:
    return check_password_hash(stored_hash, password)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_db_session(user_id: int) -> str:
    raw = secrets.token_hex(32)
    expires = (datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)).isoformat()
    with db_conn() as conn:
        conn.execute(
            "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            (hash_token(raw), user_id, expires),
        )
    return raw


def delete_db_session(token_hash: str) -> None:
    with db_conn() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))


def load_current_user() -> None:
    g.user = None
    g.session_token_hash = None

    raw_token = None
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        raw_token = auth_header[7:].strip()

    user_id = None
    if raw_token:
        t_hash = hash_token(raw_token)
        with db_conn() as conn:
            row = conn.execute(
                """
                SELECT s.token_hash, s.expires_at, u.id, u.email, u.role, u.is_active,
                       COALESCE(p.full_name, '') as full_name,
                       COALESCE(p.preferred_language, 'English') as preferred_language
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                LEFT JOIN farmer_profiles p ON p.user_id = u.id
                WHERE s.token_hash = ?
                """,
                (t_hash,),
            ).fetchone()
        if row and row["is_active"]:
            if datetime.fromisoformat(row["expires_at"]) > datetime.now(timezone.utc):
                g.user = {
                    "id": int(row["id"]),
                    "email": row["email"],
                    "role": row["role"],
                    "is_active": int(row["is_active"]),
                    "full_name": row["full_name"],
                    "preferred_language": row["preferred_language"],
                }
                g.session_token_hash = t_hash
                return
            delete_db_session(t_hash)

    # Flask HttpOnly cookie session fallback
    uid = session.get("user_id")
    if uid is not None:
        user_id = int(uid)
        with db_conn() as conn:
            row = conn.execute(
                """
                SELECT u.id, u.email, u.role, u.is_active,
                       COALESCE(p.full_name, '') as full_name,
                       COALESCE(p.preferred_language, 'English') as preferred_language
                FROM users u
                LEFT JOIN farmer_profiles p ON p.user_id = u.id
                WHERE u.id = ?
                """,
                (user_id,),
            ).fetchone()
        if row and row["is_active"]:
            g.user = dict(row)


def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not getattr(g, "user", None):
            return jsonify({"error": "Authentication required. Please sign in."}), 401
        return fn(*args, **kwargs)
    return wrapper


def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = getattr(g, "user", None)
        if not user:
            return jsonify({"error": "Authentication required."}), 401
        if user.get("role") != "admin":
            return jsonify({"error": "Administrator access required."}), 403
        return fn(*args, **kwargs)
    return wrapper


def get_admin_setup_state() -> dict:
    has_env = bool(os.environ.get("ADMIN_PASSCODE", "").strip())
    with db_conn() as conn:
        cnt = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
    has_admin = int(cnt) > 0
    return {
        "hasEnvPasscode": has_env,
        "hasAdminAccount": has_admin,
        "needsInitialClaim": (not has_env) and (not has_admin),
    }
