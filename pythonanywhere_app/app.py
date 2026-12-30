"""
KisanMitra — Minimal 5-Package Flask Application for PythonAnywhere.
Dependencies: Flask, python-dotenv, requests, pypdf, python-docx (+ Python stdlib sqlite3).
"""
import base64
import hmac
import json
import os
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))

from flask import Flask, g, jsonify, render_template, request, send_from_directory, session  # noqa: E402
from werkzeug.utils import secure_filename  # noqa: E402

from ai import (  # noqa: E402
    analyze_crop_image,
    detect_script_language,
    generate_crop_recommendations,
    generate_soil_advisory_text,
    run_advisor_chat,
)
from auth import (  # noqa: E402
    create_db_session,
    delete_db_session,
    get_admin_setup_state,
    hash_password,
    hash_token,
    load_current_user,
    require_admin,
    require_auth,
    verify_password,
)
from db import KNOWLEDGE_DIR, UPLOADS_DIR, db_conn, init_database, rows_to_dicts  # noqa: E402
from market import query_market_prices  # noqa: E402
from rag import (  # noqa: E402
    extract_document_text,
    index_document,
    search_knowledge_base,
    sync_knowledge_base_folder,
)
from soil import evaluate_soil_health  # noqa: E402
from weather import fetch_live_weather  # noqa: E402

app = Flask(__name__, template_folder="templates")
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
app.config["MAX_CONTENT_LENGTH"] = 12 * 1024 * 1024  # 12 MB cap
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = os.environ.get("SESSION_COOKIE_SECURE", "").lower() in ("1", "true", "yes")
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=14)

UPLOADS_REAL = os.path.realpath(UPLOADS_DIR)
KNOWLEDGE_REAL = os.path.realpath(KNOWLEDGE_DIR)

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
REPORT_EXTS = {".pdf", ".txt", ".csv", ".docx", ".jpg", ".jpeg", ".png"}
DOC_EXTS = {".pdf", ".txt", ".md", ".csv", ".docx"}
MIME_MAP = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
}

init_database()


# ---------------------------------------------------------------------------
# Security helpers & middleware
# ---------------------------------------------------------------------------

def _is_safe_http_url(url: str) -> bool:
    if not url:
        return True
    parsed = urlparse(url.strip())
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def _has_valid_image_signature(file_path: str, ext: str) -> bool:
    try:
        with open(file_path, "rb") as fh:
            head = fh.read(16)
    except OSError:
        return False
    if ext in (".jpg", ".jpeg"):
        return head.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".gif":
        return head.startswith((b"GIF87a", b"GIF89a"))
    if ext == ".webp":
        return len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    return False


def _save_upload(file_storage, target_dir: str, allowed_exts: set[str], max_bytes: int = 8 * 1024 * 1024, require_image_sig: bool = False):
    if not file_storage or not file_storage.filename:
        raise ValueError("No file provided.")
    orig_clean = secure_filename(file_storage.filename) or "upload"
    ext = os.path.splitext(orig_clean)[1].lower()
    if ext not in allowed_exts:
        raise ValueError(f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(allowed_exts))}")

    stored_name = f"{secrets.token_hex(12)}{ext}"
    base_real = os.path.realpath(target_dir)
    dest_path = os.path.realpath(os.path.join(base_real, stored_name))
    if not dest_path.startswith(base_real + os.sep):
        raise ValueError("Invalid destination path.")

    file_storage.save(dest_path)
    try:
        size = os.path.getsize(dest_path)
        if size == 0:
            raise ValueError("Uploaded file is empty.")
        if size > max_bytes:
            raise ValueError(f"File exceeds maximum size of {max_bytes // (1024 * 1024)} MB.")
        if require_image_sig and not _has_valid_image_signature(dest_path, ext):
            raise ValueError("File content does not match a valid image format.")
    except Exception:
        if os.path.exists(dest_path):
            os.unlink(dest_path)
        raise

    return stored_name, dest_path, orig_clean, ext


def _safe_float(val, default=None):
    if val is None or val == "":
        return default
    try:
        num = float(val)
        return num if num == num else default  # reject NaN
    except (TypeError, ValueError):
        return default


def _parse_json_field(raw, fallback):
    try:
        return json.loads(raw) if raw else fallback
    except (TypeError, ValueError):
        return fallback


def _get_json() -> dict:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _is_same_origin(origin_header: str) -> bool:
    if not origin_header:
        return True
    try:
        orig = urlparse(origin_header)
        req_host = request.host.lower()
        return orig.netloc.lower() == req_host and orig.scheme in ("http", "https")
    except Exception:
        return False


def _issue_session_response(user_row: dict, status_code: int = 200):
    token = create_db_session(int(user_row["id"]))
    session.permanent = True
    session["user_id"] = int(user_row["id"])
    return jsonify({
        "token": token,
        "user": {
            "id": int(user_row["id"]),
            "email": user_row["email"],
            "role": user_row["role"],
            "full_name": user_row.get("full_name", ""),
            "preferred_language": user_row.get("preferred_language", "English"),
        },
    }), status_code


@app.before_request
def _before_request():
    g.csp_nonce = secrets.token_urlsafe(16)
    load_current_user()

    # Basic CSRF check for cookie-authenticated mutations
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.path.startswith("/api/"):
        auth_header = request.headers.get("Authorization", "")
        using_bearer = auth_header.startswith("Bearer ") and len(auth_header) > 10
        origin = request.headers.get("Origin", "")
        if origin and not _is_same_origin(origin):
            return jsonify({"error": "Cross-origin state-changing request rejected."}), 403
        if not using_bearer and session.get("user_id") is not None:
            xrw = request.headers.get("X-Requested-With", "")
            if not xrw and not origin:
                return jsonify({"error": "Missing CSRF verification header."}), 403


@app.after_request
def _after_request(response):
    nonce = getattr(g, "csp_nonce", "")
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if response.content_type and "text/html" in response.content_type and nonce:
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            f"script-src 'self' 'nonce-{nonce}'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; "
            "connect-src 'self'; "
            "font-src 'self' data:; "
            "frame-ancestors 'self';"
        )
    return response


@app.errorhandler(404)
def _not_found(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Endpoint not found."}), 404
    return render_template("index.html", csp_nonce=getattr(g, "csp_nonce", "")), 200


@app.errorhandler(413)
def _too_large(_err):
    return jsonify({"error": "Uploaded file is too large (max 12 MB)."}), 413


@app.errorhandler(500)
def _server_error(_err):
    return jsonify({"error": "Internal server error. Please try again."}), 500


# ---------------------------------------------------------------------------
# Frontend entry & health
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html", csp_nonce=getattr(g, "csp_nonce", ""))


@app.route("/api/health")
def api_health():
    return jsonify({"status": "ok", "runtime": "python-flask-minimal"})


# ---------------------------------------------------------------------------
# Auth routes
# ---------------------------------------------------------------------------

@app.route("/api/auth/admin-status", methods=["GET"])
def api_admin_status():
    return jsonify(get_admin_setup_state())


@app.route("/api/auth/me", methods=["GET"])
def api_auth_me():
    return jsonify({"user": g.user, "adminSetup": get_admin_setup_state()})


@app.route("/api/auth/register", methods=["POST"])
def api_register():
    data = _get_json()
    email = str(data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")
    full_name = str(data.get("fullName") or data.get("full_name") or "").strip()[:120]
    mobile = str(data.get("mobileNumber") or data.get("mobile_number") or "").strip()[:30]
    state = str(data.get("state") or "Karnataka").strip()[:80]
    district = str(data.get("district") or "").strip()[:80]
    village = str(data.get("village") or "").strip()[:80]
    pref_lang = str(data.get("preferredLanguage") or data.get("preferred_language") or "English").strip()[:40]

    if not email or "@" not in email or len(email) > 180:
        return jsonify({"error": "Please enter a valid email address."}), 400
    if len(password) < 8:
        return jsonify({"error": "Password must be at least 8 characters long."}), 400

    pw_hash = hash_password(password)
    with db_conn() as conn:
        exists = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            return jsonify({"error": "An account with this email already exists."}), 409
        cur = conn.execute(
            "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'farmer')",
            (email, pw_hash),
        )
        user_id = int(cur.lastrowid)
        conn.execute(
            """
            INSERT INTO farmer_profiles (user_id, full_name, mobile_number, state, district, village, preferred_language)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, full_name or email.split("@")[0], mobile, state, district, village, pref_lang),
        )
        conn.execute(
            """
            INSERT INTO notifications (user_id, category, title, message, severity)
            VALUES (?, 'Welcome', 'Welcome to KisanMitra', 'Complete your farm profile to receive tailored crop, soil, and weather advisories.', 'info')
            """,
            (user_id,),
        )

    return _issue_session_response({
        "id": user_id,
        "email": email,
        "role": "farmer",
        "full_name": full_name or email.split("@")[0],
        "preferred_language": pref_lang,
    }, 201)


@app.route("/api/auth/login", methods=["POST"])
def api_login():
    data = _get_json()
    email = str(data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")
    if not email or not password:
        return jsonify({"error": "Email and password are required."}), 400

    with db_conn() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.email, u.password_hash, u.role, u.is_active,
                   COALESCE(p.full_name, '') as full_name,
                   COALESCE(p.preferred_language, 'English') as preferred_language
            FROM users u
            LEFT JOIN farmer_profiles p ON p.user_id = u.id
            WHERE u.email = ?
            """,
            (email,),
        ).fetchone()

    if not row or not verify_password(password, row["password_hash"]):
        return jsonify({"error": "Invalid email or password."}), 401
    if not row["is_active"]:
        return jsonify({"error": "This account has been deactivated. Contact the administrator."}), 403

    return _issue_session_response(dict(row))


@app.route("/api/auth/admin-claim", methods=["POST"])
def api_admin_claim():
    state = get_admin_setup_state()
    if not state["needsInitialClaim"]:
        return jsonify({"error": "Initial admin setup is already complete."}), 403

    data = _get_json()
    email = str(data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")
    full_name = str(data.get("fullName") or "Administrator").strip()[:120]

    if not email or "@" not in email:
        return jsonify({"error": "Valid administrator email is required."}), 400
    if len(password) < 8:
        return jsonify({"error": "Administrator password must be at least 8 characters."}), 400

    with db_conn() as conn:
        existing_admin = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
        if int(existing_admin) > 0:
            return jsonify({"error": "An administrator account already exists."}), 403

        existing_user = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        pw_hash = hash_password(password)
        if existing_user:
            user_id = int(existing_user["id"])
            conn.execute(
                "UPDATE users SET password_hash = ?, role = 'admin', is_active = 1, updated_at = datetime('now') WHERE id = ?",
                (pw_hash, user_id),
            )
            conn.execute(
                """
                INSERT INTO farmer_profiles (user_id, full_name, preferred_language)
                VALUES (?, ?, 'English')
                ON CONFLICT(user_id) DO UPDATE SET full_name = excluded.full_name
                """,
                (user_id, full_name),
            )
        else:
            cur = conn.execute(
                "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')",
                (email, pw_hash),
            )
            user_id = int(cur.lastrowid)
            conn.execute(
                "INSERT INTO farmer_profiles (user_id, full_name, preferred_language) VALUES (?, ?, 'English')",
                (user_id, full_name),
            )

    return _issue_session_response({
        "id": user_id,
        "email": email,
        "role": "admin",
        "full_name": full_name,
        "preferred_language": "English",
    }, 201)


@app.route("/api/auth/admin-passcode-login", methods=["POST"])
def api_admin_passcode_login():
    configured = os.environ.get("ADMIN_PASSCODE", "").strip()
    if not configured:
        return jsonify({"error": "ADMIN_PASSCODE is not configured on the server."}), 400

    data = _get_json()
    passcode = str(data.get("passcode") or "")
    if not passcode or not hmac.compare_digest(passcode.encode("utf-8"), configured.encode("utf-8")):
        return jsonify({"error": "Invalid administrator passcode."}), 401

    email = "admin@kisanmitra.local"
    with db_conn() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.email, u.role, u.is_active,
                   COALESCE(p.full_name, 'Administrator') as full_name,
                   COALESCE(p.preferred_language, 'English') as preferred_language
            FROM users u
            LEFT JOIN farmer_profiles p ON p.user_id = u.id
            WHERE u.role = 'admin' ORDER BY u.id ASC LIMIT 1
            """
        ).fetchone()
        if not row:
            cur = conn.execute(
                "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')",
                (email, hash_password(secrets.token_hex(24))),
            )
            uid = int(cur.lastrowid)
            conn.execute(
                "INSERT INTO farmer_profiles (user_id, full_name, preferred_language) VALUES (?, 'Administrator', 'English')",
                (uid,),
            )
            user_data = {"id": uid, "email": email, "role": "admin", "full_name": "Administrator", "preferred_language": "English"}
        else:
            user_data = dict(row)

    return _issue_session_response(user_data)


@app.route("/api/auth/logout", methods=["POST"])
def api_logout():
    token_hash = getattr(g, "session_token_hash", None)
    if token_hash:
        delete_db_session(token_hash)
    session.clear()
    return jsonify({"ok": True})


@app.route("/api/auth/forgot-password", methods=["POST"])
def api_forgot_password():
    data = _get_json()
    email = str(data.get("email") or "").strip().lower()
    if not email or "@" not in email:
        return jsonify({"error": "Please enter a valid email address."}), 400

    with db_conn() as conn:
        user = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if user:
            raw = secrets.token_hex(24)
            expires = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
            conn.execute(
                "INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
                (int(user["id"]), hash_token(raw), expires),
            )

    return jsonify({
        "ok": True,
        "message": "If an account exists for that email, a password reset request has been logged. Contact your administrator if SMTP email is not configured.",
    })


# ---------------------------------------------------------------------------
# Profile & Dashboard
# ---------------------------------------------------------------------------

@app.route("/api/profile", methods=["GET"])
@require_auth
def api_get_profile():
    with db_conn() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.email, u.role, u.created_at,
                   p.full_name, p.mobile_number, p.state, p.district, p.village,
                   p.preferred_language, p.land_area_acres, p.soil_type,
                   p.irrigation_availability, p.main_crops, p.updated_at
            FROM users u
            LEFT JOIN farmer_profiles p ON p.user_id = u.id
            WHERE u.id = ?
            """,
            (g.user["id"],),
        ).fetchone()
    return jsonify({"profile": dict(row) if row else None})


@app.route("/api/profile", methods=["PUT"])
@require_auth
def api_update_profile():
    data = _get_json()
    fields = {
        "full_name": str(data.get("full_name") or "").strip()[:120],
        "mobile_number": str(data.get("mobile_number") or "").strip()[:30],
        "state": str(data.get("state") or "Karnataka").strip()[:80],
        "district": str(data.get("district") or "").strip()[:80],
        "village": str(data.get("village") or "").strip()[:80],
        "preferred_language": str(data.get("preferred_language") or "English").strip()[:40],
        "land_area_acres": max(0.0, _safe_float(data.get("land_area_acres"), 0.0)),
        "soil_type": str(data.get("soil_type") or "Red Loamy").strip()[:80],
        "irrigation_availability": str(data.get("irrigation_availability") or "Borewell").strip()[:80],
        "main_crops": str(data.get("main_crops") or "").strip()[:300],
    }
    with db_conn() as conn:
        conn.execute(
            """
            INSERT INTO farmer_profiles (
              user_id, full_name, mobile_number, state, district, village,
              preferred_language, land_area_acres, soil_type, irrigation_availability, main_crops, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(user_id) DO UPDATE SET
              full_name = excluded.full_name,
              mobile_number = excluded.mobile_number,
              state = excluded.state,
              district = excluded.district,
              village = excluded.village,
              preferred_language = excluded.preferred_language,
              land_area_acres = excluded.land_area_acres,
              soil_type = excluded.soil_type,
              irrigation_availability = excluded.irrigation_availability,
              main_crops = excluded.main_crops,
              updated_at = datetime('now')
            """,
            (
                g.user["id"],
                fields["full_name"],
                fields["mobile_number"],
                fields["state"],
                fields["district"],
                fields["village"],
                fields["preferred_language"],
                fields["land_area_acres"],
                fields["soil_type"],
                fields["irrigation_availability"],
                fields["main_crops"],
            ),
        )
    return api_get_profile()


@app.route("/api/dashboard", methods=["GET"])
def api_dashboard():
    with db_conn() as conn:
        crops_count = conn.execute("SELECT COUNT(*) FROM crops").fetchone()[0]
        schemes_count = conn.execute("SELECT COUNT(*) FROM government_schemes").fetchone()[0]
        docs_count = conn.execute("SELECT COUNT(*) FROM uploaded_documents").fetchone()[0]
        events = rows_to_dicts(conn.execute("SELECT * FROM agriculture_events ORDER BY event_date ASC LIMIT 4").fetchall())
        schemes = rows_to_dicts(conn.execute("SELECT * FROM government_schemes LIMIT 4").fetchall())

        stats = {
            "farms": 0,
            "soilTests": 0,
            "diseaseReports": 0,
            "unreadAlerts": 0,
            "chatSessions": 0,
            "cropsCatalog": int(crops_count),
            "schemesCount": int(schemes_count),
            "knowledgeDocs": int(docs_count),
        }
        if g.user:
            uid = g.user["id"]
            stats["farms"] = int(conn.execute("SELECT COUNT(*) FROM farms WHERE user_id = ?", (uid,)).fetchone()[0])
            stats["soilTests"] = int(conn.execute("SELECT COUNT(*) FROM soil_tests WHERE user_id = ?", (uid,)).fetchone()[0])
            stats["diseaseReports"] = int(conn.execute("SELECT COUNT(*) FROM disease_reports WHERE user_id = ?", (uid,)).fetchone()[0])
            stats["chatSessions"] = int(conn.execute("SELECT COUNT(*) FROM chat_sessions WHERE user_id = ?", (uid,)).fetchone()[0])
            stats["unreadAlerts"] = int(
                conn.execute(
                    "SELECT COUNT(*) FROM notifications WHERE (user_id = ? OR user_id IS NULL) AND is_read = 0",
                    (uid,),
                ).fetchone()[0]
            )

    return jsonify({"stats": stats, "upcomingEvents": events, "schemes": schemes})


# ---------------------------------------------------------------------------
# Weather, Market, Catalog, Knowledge
# ---------------------------------------------------------------------------

@app.route("/api/weather", methods=["GET"])
def api_weather():
    location = (request.args.get("location") or "").strip()
    if not location and g.user:
        with db_conn() as conn:
            prow = conn.execute("SELECT district, state FROM farmer_profiles WHERE user_id = ?", (g.user["id"],)).fetchone()
        if prow:
            location = prow["district"] or prow["state"] or "Bengaluru"
    location = location or "Bengaluru"
    try:
        data = fetch_live_weather(location, g.user["id"] if g.user else None)
        return jsonify(data)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 404
    except Exception as exc:
        return jsonify({"error": f"Unable to fetch live weather right now: {exc}"}), 502


@app.route("/api/market-prices", methods=["GET"])
def api_market_prices():
    crop = request.args.get("crop", "")
    state = request.args.get("state", "")
    district = request.args.get("district", "")
    return jsonify(query_market_prices(crop, state, district))


@app.route("/api/crops", methods=["GET"])
def api_crops():
    with db_conn() as conn:
        crops = rows_to_dicts(conn.execute("SELECT * FROM crops ORDER BY name ASC").fetchall())
    return jsonify({"crops": crops})


@app.route("/api/schemes", methods=["GET"])
def api_schemes():
    q = (request.args.get("q") or "").strip().lower()
    with db_conn() as conn:
        if q:
            like = f"%{q}%"
            rows = conn.execute(
                """
                SELECT * FROM government_schemes
                WHERE LOWER(title) LIKE ? OR LOWER(short_code) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(category) LIKE ?
                ORDER BY last_updated DESC
                """,
                (like, like, like, like),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM government_schemes ORDER BY last_updated DESC").fetchall()
    return jsonify({"schemes": rows_to_dicts(rows)})


@app.route("/api/events", methods=["GET"])
def api_events():
    state = (request.args.get("state") or "").strip().lower()
    with db_conn() as conn:
        if state and state != "all":
            rows = conn.execute(
                "SELECT * FROM agriculture_events WHERE LOWER(state) LIKE ? OR state = 'All India' ORDER BY event_date ASC",
                (f"%{state}%",),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM agriculture_events ORDER BY event_date ASC").fetchall()
    return jsonify({"events": rows_to_dicts(rows)})


@app.route("/api/knowledge/search", methods=["GET"])
def api_knowledge_search():
    q = (request.args.get("q") or "").strip()
    if not q:
        with db_conn() as conn:
            docs = rows_to_dicts(
                conn.execute(
                    "SELECT id, title, category, filename, file_type, source_label, chunk_count, status, updated_at FROM uploaded_documents ORDER BY updated_at DESC"
                ).fetchall()
            )
        return jsonify({"query": "", "results": [], "documents": docs})
    results = search_knowledge_base(q, 8)
    with db_conn() as conn:
        docs = rows_to_dicts(
            conn.execute(
                "SELECT id, title, category, filename, file_type, source_label, chunk_count, status, updated_at FROM uploaded_documents ORDER BY updated_at DESC"
            ).fetchall()
        )
    return jsonify({"query": q, "results": results, "documents": docs})


# ---------------------------------------------------------------------------
# Chatbot & Home Centered Chatbot
# ---------------------------------------------------------------------------

@app.route("/api/chat/sessions", methods=["GET"])
@require_auth
def api_list_chat_sessions():
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC, id DESC",
            (g.user["id"],),
        ).fetchall()
    return jsonify({"sessions": rows_to_dicts(rows)})


@app.route("/api/chat/sessions", methods=["POST"])
@require_auth
def api_create_chat_session():
    data = _get_json()
    title = str(data.get("title") or "New Farming Conversation").strip()[:120]
    language = str(data.get("language") or "Auto").strip()[:40]
    with db_conn() as conn:
        cur = conn.execute(
            "INSERT INTO chat_sessions (user_id, title, language) VALUES (?, ?, ?)",
            (g.user["id"], title, language),
        )
        row = conn.execute("SELECT * FROM chat_sessions WHERE id = ?", (cur.lastrowid,)).fetchone()
    return jsonify({"session": dict(row)}), 201


@app.route("/api/chat/sessions/<int:session_id>", methods=["DELETE"])
@require_auth
def api_delete_chat_session(session_id: int):
    with db_conn() as conn:
        cur = conn.execute(
            "DELETE FROM chat_sessions WHERE id = ? AND user_id = ?",
            (session_id, g.user["id"]),
        )
    if cur.rowcount == 0:
        return jsonify({"error": "Chat session not found."}), 404
    return jsonify({"ok": True})


@app.route("/api/chat/sessions/<int:session_id>/messages", methods=["GET"])
@require_auth
def api_get_chat_messages(session_id: int):
    with db_conn() as conn:
        sess = conn.execute(
            "SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?",
            (session_id, g.user["id"]),
        ).fetchone()
        if not sess:
            return jsonify({"error": "Chat session not found."}), 404
        rows = conn.execute(
            "SELECT * FROM chat_messages WHERE session_id = ? AND user_id = ? ORDER BY id ASC",
            (session_id, g.user["id"]),
        ).fetchall()
    messages = []
    for r in rows:
        d = dict(r)
        d["related_docs"] = _parse_json_field(d.get("related_docs_json"), [])
        d["function_calls"] = _parse_json_field(d.get("function_calls_json"), [])
        messages.append(d)
    return jsonify({"messages": messages})


@app.route("/api/chat/sessions/<int:session_id>/messages", methods=["POST"])
@require_auth
def api_send_chat_message(session_id: int):
    data = _get_json()
    content = str(data.get("message") or "").strip()
    language = str(data.get("language") or "Auto").strip()[:40]
    if not content:
        return jsonify({"error": "Message cannot be empty."}), 400
    if len(content) > 4000:
        return jsonify({"error": "Message is too long (max 4000 characters)."}), 400

    with db_conn() as conn:
        sess = conn.execute(
            "SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?",
            (session_id, g.user["id"]),
        ).fetchone()
        if not sess:
            return jsonify({"error": "Chat session not found."}), 404
        detected = detect_script_language(content, g.user.get("preferred_language", "English") if language == "Auto" else language)
        conn.execute(
            "INSERT INTO chat_messages (session_id, user_id, role, content, language) VALUES (?, ?, 'user', ?, ?)",
            (session_id, g.user["id"], content, detected),
        )
        if sess["title"] in ("New Farming Conversation", "New Conversation", "Home Assistant Chat"):
            conn.execute(
                "UPDATE chat_sessions SET title = ?, updated_at = datetime('now') WHERE id = ?",
                (content[:60], session_id),
            )

    try:
        pref = g.user.get("preferred_language", "English") if language == "Auto" else language
        result = run_advisor_chat(g.user["id"], session_id, content, pref)
    except Exception as exc:
        return jsonify({"error": f"AI advisor error: {exc}"}), 502

    with db_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO chat_messages (session_id, user_id, role, content, language, related_docs_json, function_calls_json)
            VALUES (?, ?, 'assistant', ?, ?, ?, ?)
            """,
            (
                session_id,
                g.user["id"],
                result["reply"],
                result["detectedLanguage"],
                json.dumps(result["relatedDocs"]),
                json.dumps(result["functionCalls"]),
            ),
        )
        conn.execute(
            "UPDATE chat_sessions SET previous_interaction_id = ?, updated_at = datetime('now') WHERE id = ?",
            (result.get("interactionId"), session_id),
        )
        msg_id = int(cur.lastrowid)

    return jsonify({
        "id": msg_id,
        "reply": result["reply"],
        "detectedLanguage": result["detectedLanguage"],
        "relatedDocs": result["relatedDocs"],
        "functionCalls": result["functionCalls"],
    })


@app.route("/api/chat/home", methods=["POST"])
def api_chat_home():
    """Unified centered home chatbot supporting text, optional leaf photo, guest or signed-in persistence."""
    user = g.user
    uploaded_file = None
    saved_temp_path = None
    saved_name = None

    if request.content_type and "multipart/form-data" in request.content_type:
        message = str(request.form.get("message") or "").strip()
        language = str(request.form.get("language") or "Auto").strip()[:40]
        raw_sid = request.form.get("sessionId")
        history = _parse_json_field(request.form.get("history"), [])
        uploaded_file = request.files.get("image")
    else:
        data = _get_json()
        message = str(data.get("message") or "").strip()
        language = str(data.get("language") or "Auto").strip()[:40]
        raw_sid = data.get("sessionId")
        history = data.get("history") if isinstance(data.get("history"), list) else []

    if not message and not (uploaded_file and uploaded_file.filename):
        return jsonify({"error": "Please enter a question or attach a crop photograph."}), 400
    if len(message) > 4000:
        return jsonify({"error": "Message is too long (max 4000 characters)."}), 400

    session_id = None
    if user:
        with db_conn() as conn:
            if raw_sid:
                try:
                    sid_int = int(raw_sid)
                    existing = conn.execute(
                        "SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?",
                        (sid_int, user["id"]),
                    ).fetchone()
                    if existing:
                        session_id = sid_int
                except (TypeError, ValueError):
                    session_id = None
            if session_id is None:
                title = (message or "Crop photo inquiry")[:60]
                cur = conn.execute(
                    "INSERT INTO chat_sessions (user_id, title, language) VALUES (?, ?, ?)",
                    (user["id"], title, language),
                )
                session_id = int(cur.lastrowid)

    prompt_text = message or "Please inspect this crop photograph for diseases, pests, or nutrient deficiencies."
    pref_lang = (user.get("preferred_language", "English") if user else "English") if language == "Auto" else language
    detected_lang = detect_script_language(prompt_text, pref_lang)

    if user and session_id:
        with db_conn() as conn:
            conn.execute(
                "INSERT INTO chat_messages (session_id, user_id, role, content, language) VALUES (?, ?, 'user', ?, ?)",
                (session_id, user["id"], prompt_text, detected_lang),
            )

    disease_analysis = None
    try:
        if uploaded_file and uploaded_file.filename:
            saved_name, saved_temp_path, _orig, ext = _save_upload(
                uploaded_file, UPLOADS_DIR, IMAGE_EXTS, max_bytes=8 * 1024 * 1024, require_image_sig=True
            )
            with open(saved_temp_path, "rb") as fh:
                b64 = base64.b64encode(fh.read()).decode("ascii")
            mime = MIME_MAP.get(ext, "image/jpeg")
            disease_analysis = analyze_crop_image(user["id"] if user else None, b64, mime, prompt_text)

            if user:
                with db_conn() as conn:
                    conn.execute(
                        """
                        INSERT INTO disease_reports (
                          user_id, image_filename, crop_name, possible_disease, symptoms_json,
                          confidence_note, possible_causes, preventive_measures, suggested_treatment,
                          when_to_contact_expert, raw_analysis_json
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            user["id"],
                            saved_name,
                            str(disease_analysis.get("cropName", "")),
                            str(disease_analysis.get("possibleDisease", "")),
                            json.dumps(disease_analysis.get("visibleSymptoms") or []),
                            str(disease_analysis.get("confidenceNote", "")),
                            str(disease_analysis.get("possibleCauses", "")),
                            str(disease_analysis.get("preventiveMeasures", "")),
                            str(disease_analysis.get("suggestedTreatment", "")),
                            str(disease_analysis.get("whenToContactExpert", "")),
                            json.dumps(disease_analysis),
                        ),
                    )
            else:
                # Never keep guest uploaded photos on disk
                if os.path.exists(saved_temp_path):
                    os.unlink(saved_temp_path)
                saved_temp_path = None

            symptoms = ", ".join(disease_analysis.get("visibleSymptoms") or [])
            reply = (
                f"Possible Crop: {disease_analysis.get('cropName', 'Unknown')}\n"
                f"Preliminary Observation: {disease_analysis.get('possibleDisease', 'Inconclusive')}\n"
                f"Visible Symptoms: {symptoms or 'See image review below.'}\n\n"
                f"Likely Causes: {disease_analysis.get('possibleCauses', '')}\n"
                f"Suggested Next Steps: {disease_analysis.get('suggestedTreatment', '')}\n"
                f"Prevention: {disease_analysis.get('preventiveMeasures', '')}\n\n"
                f"When to Contact an Expert: {disease_analysis.get('whenToContactExpert', '')}\n"
                f"Note: {disease_analysis.get('confidenceNote', 'Confirm diagnosis at your nearest KVK before spraying.')}"
            )
            related_docs = []
            function_calls = [{"name": "analyze_crop_image", "summary": "Multimodal leaf inspection"}]
        else:
            safe_hist = [
                {"role": str(h.get("role", "user")), "content": str(h.get("content", ""))[:1200]}
                for h in history[-8:]
                if isinstance(h, dict) and h.get("role") in ("user", "assistant")
            ]
            ai_res = run_advisor_chat(
                user["id"] if user else None,
                session_id,
                prompt_text,
                pref_lang,
                inline_history=None if (user and session_id) else safe_hist,
            )
            reply = ai_res["reply"]
            detected_lang = ai_res["detectedLanguage"]
            related_docs = ai_res["relatedDocs"]
            function_calls = ai_res["functionCalls"]
    except ValueError as exc:
        if saved_temp_path and os.path.exists(saved_temp_path) and not user:
            os.unlink(saved_temp_path)
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        if saved_temp_path and os.path.exists(saved_temp_path) and not user:
            os.unlink(saved_temp_path)
        return jsonify({"error": f"Assistant error: {exc}"}), 502

    if user and session_id:
        with db_conn() as conn:
            conn.execute(
                """
                INSERT INTO chat_messages (session_id, user_id, role, content, language, related_docs_json, function_calls_json)
                VALUES (?, ?, 'assistant', ?, ?, ?, ?)
                """,
                (session_id, user["id"], reply, detected_lang, json.dumps(related_docs), json.dumps(function_calls)),
            )
            conn.execute("UPDATE chat_sessions SET updated_at = datetime('now') WHERE id = ?", (session_id,))

    return jsonify({
        "sessionId": session_id,
        "reply": reply,
        "detectedLanguage": detected_lang,
        "relatedDocs": related_docs,
        "functionCalls": function_calls,
        "diseaseAnalysis": disease_analysis,
        "savedToHistory": bool(user and session_id),
    })


# ---------------------------------------------------------------------------
# Crop Recommendations
# ---------------------------------------------------------------------------

@app.route("/api/recommendations", methods=["GET"])
@require_auth
def api_list_recommendations():
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM crop_recommendations WHERE user_id = ? ORDER BY created_at DESC LIMIT 20",
            (g.user["id"],),
        ).fetchall()
    out = []
    for r in rows:
        out.append({
            "id": int(r["id"]),
            "inputs": _parse_json_field(r["inputs_json"], {}),
            "result": _parse_json_field(r["recommendations_json"], {}),
            "created_at": r["created_at"],
        })
    return jsonify({"recommendations": out})


@app.route("/api/recommendations", methods=["POST"])
@require_auth
def api_create_recommendation():
    data = _get_json()
    inputs = {
        "state": str(data.get("state") or "Karnataka")[:80],
        "district": str(data.get("district") or "")[:80],
        "village": str(data.get("village") or "")[:80],
        "soilType": str(data.get("soilType") or "Red Loamy")[:80],
        "soilPh": _safe_float(data.get("soilPh"), 6.5),
        "nitrogen": _safe_float(data.get("nitrogen"), 250),
        "phosphorus": _safe_float(data.get("phosphorus"), 15),
        "potassium": _safe_float(data.get("potassium"), 160),
        "temperature": _safe_float(data.get("temperature"), 28),
        "rainfall": _safe_float(data.get("rainfall"), 700),
        "season": str(data.get("season") or "Kharif")[:40],
        "irrigationAvailability": str(data.get("irrigationAvailability") or "Borewell")[:80],
        "landAreaAcres": _safe_float(data.get("landAreaAcres"), 2.0),
    }
    try:
        result = generate_crop_recommendations(g.user["id"], inputs)
    except Exception as exc:
        return jsonify({"error": f"Recommendation failed: {exc}"}), 502

    with db_conn() as conn:
        cur = conn.execute(
            "INSERT INTO crop_recommendations (user_id, inputs_json, recommendations_json, model_notes) VALUES (?, ?, ?, ?)",
            (g.user["id"], json.dumps(inputs), json.dumps(result), "Generated via Gemini Interactions API with ICAR reference crops."),
        )
    return jsonify({"id": int(cur.lastrowid), "inputs": inputs, "result": result}), 201


# ---------------------------------------------------------------------------
# Soil Health Testing
# ---------------------------------------------------------------------------

@app.route("/api/soil-tests", methods=["GET"])
@require_auth
def api_list_soil_tests():
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM soil_tests WHERE user_id = ? ORDER BY tested_at DESC LIMIT 30",
            (g.user["id"],),
        ).fetchall()
    tests = []
    for r in rows:
        d = dict(r)
        d["deficiencies"] = _parse_json_field(d.get("deficiencies_json"), [])
        d["suitable_crops"] = _parse_json_field(d.get("suitable_crops_json"), [])
        tests.append(d)
    return jsonify({"tests": tests})


@app.route("/api/soil-tests", methods=["POST"])
@require_auth
def api_create_soil_test():
    is_multipart = bool(request.content_type and "multipart/form-data" in request.content_type)
    src = request.form if is_multipart else _get_json()

    ph = _safe_float(src.get("ph"))
    nitrogen = _safe_float(src.get("nitrogen"))
    phosphorus = _safe_float(src.get("phosphorus"))
    potassium = _safe_float(src.get("potassium"))
    if ph is None or nitrogen is None or phosphorus is None or potassium is None:
        return jsonify({"error": "pH, Nitrogen, Phosphorus, and Potassium are required numeric values."}), 400
    if not (0 <= ph <= 14):
        return jsonify({"error": "Soil pH must be between 0 and 14."}), 400

    oc = _safe_float(src.get("organicCarbon") or src.get("organic_carbon"))
    ec = _safe_float(src.get("electricalConductivity") or src.get("electrical_conductivity"))
    sample_label = str(src.get("sampleLabel") or "Field Sample").strip()[:100]
    farm_id = src.get("farmId") or src.get("farm_id")
    farm_id_int = None
    if farm_id:
        try:
            fid = int(farm_id)
            with db_conn() as conn:
                owned = conn.execute("SELECT id FROM farms WHERE id = ? AND user_id = ?", (fid, g.user["id"])).fetchone()
                if owned:
                    farm_id_int = fid
        except (TypeError, ValueError):
            farm_id_int = None

    report_filename = None
    report_orig = None
    excerpt = ""
    if is_multipart and request.files.get("report") and request.files["report"].filename:
        try:
            report_filename, dest, report_orig, ext = _save_upload(
                request.files["report"], UPLOADS_DIR, REPORT_EXTS, max_bytes=8 * 1024 * 1024
            )
            if ext in (".pdf", ".txt", ".csv", ".docx"):
                try:
                    excerpt = extract_document_text(dest, ext)[:2000]
                except Exception:
                    excerpt = ""
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400

    evaluation = evaluate_soil_health(ph, nitrogen, phosphorus, potassium, oc, ec)
    ai_note = generate_soil_advisory_text(
        g.user["id"],
        {"ph": ph, "nitrogen": nitrogen, "phosphorus": phosphorus, "potassium": potassium, "organicCarbon": oc, "electricalConductivity": ec},
        evaluation,
        excerpt,
    )

    with db_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO soil_tests (
              user_id, farm_id, sample_label, ph, nitrogen, phosphorus, potassium,
              organic_carbon, electrical_conductivity, report_filename, report_original_name,
              soil_status, deficiencies_json, suitable_crops_json, improvement_guidance,
              fertilizer_guidance, ai_analysis_text
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                g.user["id"],
                farm_id_int,
                sample_label,
                ph,
                nitrogen,
                phosphorus,
                potassium,
                oc,
                ec,
                report_filename,
                report_orig,
                evaluation["soilStatus"],
                json.dumps(evaluation["deficiencies"]),
                json.dumps(evaluation["suitableCrops"]),
                evaluation["improvementGuidance"],
                evaluation["fertilizerGuidance"],
                ai_note,
            ),
        )
        new_id = int(cur.lastrowid)

    return jsonify({
        "id": new_id,
        "evaluation": evaluation,
        "aiAnalysisText": ai_note,
        "reportFilename": report_filename,
    }), 201


# ---------------------------------------------------------------------------
# Plant Disease Detection
# ---------------------------------------------------------------------------

@app.route("/api/disease-reports", methods=["GET"])
@require_auth
def api_list_disease_reports():
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM disease_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 30",
            (g.user["id"],),
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["symptoms"] = _parse_json_field(d.get("symptoms_json"), [])
        out.append(d)
    return jsonify({"reports": out})


@app.route("/api/disease-reports", methods=["POST"])
@require_auth
def api_create_disease_report():
    file = request.files.get("image")
    if not file or not file.filename:
        return jsonify({"error": "Please upload a crop or leaf photograph."}), 400
    notes = str(request.form.get("notes") or "").strip()[:500]
    try:
        stored_name, dest_path, _orig, ext = _save_upload(
            file, UPLOADS_DIR, IMAGE_EXTS, max_bytes=8 * 1024 * 1024, require_image_sig=True
        )
        with open(dest_path, "rb") as fh:
            b64 = base64.b64encode(fh.read()).decode("ascii")
        analysis = analyze_crop_image(g.user["id"], b64, MIME_MAP.get(ext, "image/jpeg"), notes)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": f"Image analysis failed: {exc}"}), 502

    with db_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO disease_reports (
              user_id, image_filename, crop_name, possible_disease, symptoms_json,
              confidence_note, possible_causes, preventive_measures, suggested_treatment,
              when_to_contact_expert, raw_analysis_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                g.user["id"],
                stored_name,
                str(analysis.get("cropName", "")),
                str(analysis.get("possibleDisease", "")),
                json.dumps(analysis.get("visibleSymptoms") or []),
                str(analysis.get("confidenceNote", "")),
                str(analysis.get("possibleCauses", "")),
                str(analysis.get("preventiveMeasures", "")),
                str(analysis.get("suggestedTreatment", "")),
                str(analysis.get("whenToContactExpert", "")),
                json.dumps(analysis),
            ),
        )
        rep_id = int(cur.lastrowid)

    return jsonify({"id": rep_id, "imageFilename": stored_name, "analysis": analysis}), 201


# ---------------------------------------------------------------------------
# Farms & Crop Calendar
# ---------------------------------------------------------------------------

@app.route("/api/farms", methods=["GET"])
@require_auth
def api_list_farms():
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM farms WHERE user_id = ? ORDER BY created_at DESC",
            (g.user["id"],),
        ).fetchall()
    return jsonify({"farms": rows_to_dicts(rows)})


@app.route("/api/farms", methods=["POST"])
@require_auth
def api_create_farm():
    data = _get_json()
    name = str(data.get("name") or "").strip()[:100]
    area = _safe_float(data.get("land_area_acres"))
    soil_type = str(data.get("soil_type") or "Red Loamy").strip()[:80]
    irrigation = str(data.get("irrigation_type") or "Borewell").strip()[:80]
    if not name or area is None or area <= 0:
        return jsonify({"error": "Farm name and positive land area (acres) are required."}), 400

    with db_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO farms (
              user_id, name, village, district, state, land_area_acres, soil_type, soil_ph,
              irrigation_type, crops_cultivated, sowing_date, harvesting_date, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                g.user["id"],
                name,
                str(data.get("village") or "").strip()[:80],
                str(data.get("district") or "").strip()[:80],
                str(data.get("state") or "Karnataka").strip()[:80],
                area,
                soil_type,
                _safe_float(data.get("soil_ph")),
                irrigation,
                str(data.get("crops_cultivated") or "").strip()[:240],
                str(data.get("sowing_date") or "").strip()[:20] or None,
                str(data.get("harvesting_date") or "").strip()[:20] or None,
                str(data.get("notes") or "").strip()[:600],
            ),
        )
        row = conn.execute("SELECT * FROM farms WHERE id = ?", (cur.lastrowid,)).fetchone()
    return jsonify({"farm": dict(row)}), 201


@app.route("/api/farms/<int:farm_id>", methods=["PUT"])
@require_auth
def api_update_farm(farm_id: int):
    data = _get_json()
    name = str(data.get("name") or "").strip()[:100]
    area = _safe_float(data.get("land_area_acres"))
    if not name or area is None or area <= 0:
        return jsonify({"error": "Farm name and positive land area (acres) are required."}), 400

    with db_conn() as conn:
        cur = conn.execute(
            """
            UPDATE farms SET
              name = ?, village = ?, district = ?, state = ?, land_area_acres = ?,
              soil_type = ?, soil_ph = ?, irrigation_type = ?, crops_cultivated = ?,
              sowing_date = ?, harvesting_date = ?, notes = ?, updated_at = datetime('now')
            WHERE id = ? AND user_id = ?
            """,
            (
                name,
                str(data.get("village") or "").strip()[:80],
                str(data.get("district") or "").strip()[:80],
                str(data.get("state") or "Karnataka").strip()[:80],
                area,
                str(data.get("soil_type") or "Red Loamy").strip()[:80],
                _safe_float(data.get("soil_ph")),
                str(data.get("irrigation_type") or "Borewell").strip()[:80],
                str(data.get("crops_cultivated") or "").strip()[:240],
                str(data.get("sowing_date") or "").strip()[:20] or None,
                str(data.get("harvesting_date") or "").strip()[:20] or None,
                str(data.get("notes") or "").strip()[:600],
                farm_id,
                g.user["id"],
            ),
        )
        if cur.rowcount == 0:
            return jsonify({"error": "Farm not found."}), 404
        row = conn.execute("SELECT * FROM farms WHERE id = ?", (farm_id,)).fetchone()
    return jsonify({"farm": dict(row)})


@app.route("/api/farms/<int:farm_id>", methods=["DELETE"])
@require_auth
def api_delete_farm(farm_id: int):
    with db_conn() as conn:
        cur = conn.execute("DELETE FROM farms WHERE id = ? AND user_id = ?", (farm_id, g.user["id"]))
    if cur.rowcount == 0:
        return jsonify({"error": "Farm not found."}), 404
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Notifications
# ---------------------------------------------------------------------------

@app.route("/api/notifications", methods=["GET"])
@require_auth
def api_list_notifications():
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM notifications WHERE user_id = ? OR user_id IS NULL ORDER BY created_at DESC LIMIT 50",
            (g.user["id"],),
        ).fetchall()
    return jsonify({"notifications": rows_to_dicts(rows)})


@app.route("/api/notifications", methods=["POST"])
@require_auth
def api_create_notification():
    data = _get_json()
    title = str(data.get("title") or "").strip()[:120]
    message = str(data.get("message") or "").strip()[:500]
    category = str(data.get("category") or "Reminder").strip()[:60]
    severity = str(data.get("severity") or "info").strip()
    if severity not in ("info", "warning", "alert", "success"):
        severity = "info"
    due_date = str(data.get("due_date") or "").strip()[:20] or None
    if not title or not message:
        return jsonify({"error": "Title and message are required."}), 400
    with db_conn() as conn:
        cur = conn.execute(
            "INSERT INTO notifications (user_id, category, title, message, severity, due_date) VALUES (?, ?, ?, ?, ?, ?)",
            (g.user["id"], category, title, message, severity, due_date),
        )
        row = conn.execute("SELECT * FROM notifications WHERE id = ?", (cur.lastrowid,)).fetchone()
    return jsonify({"notification": dict(row)}), 201


@app.route("/api/notifications/<int:notif_id>/read", methods=["PATCH"])
@require_auth
def api_mark_notification_read(notif_id: int):
    with db_conn() as conn:
        cur = conn.execute(
            "UPDATE notifications SET is_read = 1 WHERE id = ? AND (user_id = ? OR user_id IS NULL)",
            (notif_id, g.user["id"]),
        )
    if cur.rowcount == 0:
        return jsonify({"error": "Notification not found."}), 404
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Authorized file downloads (ownership + realpath confinement)
# ---------------------------------------------------------------------------

@app.route("/api/uploads/<filename>", methods=["GET"])
@require_auth
def api_get_upload(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename:
        return jsonify({"error": "Invalid filename."}), 400
    safe_name = os.path.basename(filename)
    full_path = os.path.realpath(os.path.join(UPLOADS_REAL, safe_name))
    if not full_path.startswith(UPLOADS_REAL + os.sep) or not os.path.isfile(full_path):
        return jsonify({"error": "File not found."}), 404

    if g.user["role"] != "admin":
        with db_conn() as conn:
            soil_own = conn.execute(
                "SELECT id FROM soil_tests WHERE user_id = ? AND report_filename = ?",
                (g.user["id"], safe_name),
            ).fetchone()
            dis_own = conn.execute(
                "SELECT id FROM disease_reports WHERE user_id = ? AND image_filename = ?",
                (g.user["id"], safe_name),
            ).fetchone()
        if not soil_own and not dis_own:
            return jsonify({"error": "Access denied."}), 403

    return send_from_directory(UPLOADS_REAL, safe_name, as_attachment=False)


# ---------------------------------------------------------------------------
# Administrator Console routes
# ---------------------------------------------------------------------------

@app.route("/api/admin/overview", methods=["GET"])
@require_admin
def api_admin_overview():
    with db_conn() as conn:
        counts = {
            "farmers": int(conn.execute("SELECT COUNT(*) FROM users WHERE role = 'farmer'").fetchone()[0]),
            "chats": int(conn.execute("SELECT COUNT(*) FROM chat_messages").fetchone()[0]),
            "soilTests": int(conn.execute("SELECT COUNT(*) FROM soil_tests").fetchone()[0]),
            "diseaseReports": int(conn.execute("SELECT COUNT(*) FROM disease_reports").fetchone()[0]),
            "documents": int(conn.execute("SELECT COUNT(*) FROM uploaded_documents").fetchone()[0]),
            "chunks": int(conn.execute("SELECT COUNT(*) FROM knowledge_chunks").fetchone()[0]),
            "schemes": int(conn.execute("SELECT COUNT(*) FROM government_schemes").fetchone()[0]),
            "events": int(conn.execute("SELECT COUNT(*) FROM agriculture_events").fetchone()[0]),
            "aiCalls": int(conn.execute("SELECT COUNT(*) FROM ai_usage_logs").fetchone()[0]),
        }
        recent_logs = rows_to_dicts(
            conn.execute("SELECT feature, model, status, latency_ms, rag_chunks_used, function_calls_count, error_message, created_at FROM ai_usage_logs ORDER BY id DESC LIMIT 15").fetchall()
        )
    return jsonify({"counts": counts, "recentAiLogs": recent_logs})


@app.route("/api/admin/farmers", methods=["GET"])
@require_admin
def api_admin_farmers():
    with db_conn() as conn:
        rows = conn.execute(
            """
            SELECT u.id, u.email, u.role, u.is_active, u.created_at,
                   p.full_name, p.state, p.district, p.preferred_language, p.land_area_acres
            FROM users u
            LEFT JOIN farmer_profiles p ON p.user_id = u.id
            ORDER BY u.id DESC
            """
        ).fetchall()
    return jsonify({"farmers": rows_to_dicts(rows)})


@app.route("/api/admin/farmers/<int:farmer_id>", methods=["PATCH"])
@require_admin
def api_admin_toggle_farmer(farmer_id: int):
    data = _get_json()
    is_active = 1 if data.get("is_active") else 0
    if farmer_id == g.user["id"] and not is_active:
        return jsonify({"error": "You cannot deactivate your own admin account."}), 400
    with db_conn() as conn:
        cur = conn.execute("UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?", (is_active, farmer_id))
    if cur.rowcount == 0:
        return jsonify({"error": "User not found."}), 404
    return jsonify({"ok": True})


@app.route("/api/admin/documents", methods=["GET"])
@require_admin
def api_admin_list_documents():
    with db_conn() as conn:
        docs = rows_to_dicts(
            conn.execute(
                "SELECT id, title, category, filename, file_type, source_label, chunk_count, status, updated_at FROM uploaded_documents ORDER BY updated_at DESC"
            ).fetchall()
        )
    return jsonify({"documents": docs})


@app.route("/api/admin/documents", methods=["POST"])
@require_admin
def api_admin_upload_document():
    file = request.files.get("document")
    if not file or not file.filename:
        return jsonify({"error": "Please select a document (.pdf, .docx, .txt, .md, or .csv)."}), 400
    title = str(request.form.get("title") or "").strip()[:140]
    category = str(request.form.get("category") or "Agriculture Handbook").strip()[:80]
    try:
        stored_name, dest_path, orig_clean, ext = _save_upload(file, KNOWLEDGE_REAL, DOC_EXTS, max_bytes=10 * 1024 * 1024)
        res = index_document(
            title=title or os.path.splitext(orig_clean)[0],
            category=category,
            filename=orig_clean,
            stored_path=dest_path,
            file_type=ext.lstrip(".").upper(),
            source_label="Admin Upload",
            uploaded_by=g.user["id"],
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": f"Document indexing failed: {exc}"}), 500
    return jsonify({"ok": True, "document": res}), 201


@app.route("/api/admin/documents/sync", methods=["POST"])
@require_admin
def api_admin_sync_documents():
    try:
        res = sync_knowledge_base_folder()
    except Exception as exc:
        return jsonify({"error": f"Knowledge base sync failed: {exc}"}), 500
    return jsonify({"ok": True, "result": res})


@app.route("/api/admin/documents/<int:doc_id>", methods=["DELETE"])
@require_admin
def api_admin_delete_document(doc_id: int):
    with db_conn() as conn:
        row = conn.execute("SELECT stored_path, source_label FROM uploaded_documents WHERE id = ?", (doc_id,)).fetchone()
        if not row:
            return jsonify({"error": "Document not found."}), 404
        conn.execute("DELETE FROM uploaded_documents WHERE id = ?", (doc_id,))
    if row["source_label"] == "Admin Upload" and row["stored_path"]:
        real_p = os.path.realpath(row["stored_path"])
        if real_p.startswith(KNOWLEDGE_REAL + os.sep) and os.path.isfile(real_p):
            try:
                os.unlink(real_p)
            except OSError:
                pass
    return jsonify({"ok": True})


@app.route("/api/admin/schemes", methods=["POST"])
@require_admin
def api_admin_add_scheme():
    data = _get_json()
    title = str(data.get("title") or "").strip()[:160]
    official_url = str(data.get("official_url") or "").strip()[:300]
    if not title:
        return jsonify({"error": "Scheme title is required."}), 400
    if not _is_safe_http_url(official_url):
        return jsonify({"error": "Official URL must start with http:// or https://."}), 400
    with db_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO government_schemes (
              title, short_code, category, summary, eligibility, benefits,
              application_info, deadline_note, official_url, state_scope, last_updated
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, date('now'))
            """,
            (
                title,
                str(data.get("short_code") or "").strip()[:30],
                str(data.get("category") or "Support").strip()[:60],
                str(data.get("summary") or "").strip()[:500],
                str(data.get("eligibility") or "").strip()[:500],
                str(data.get("benefits") or "").strip()[:500],
                str(data.get("application_info") or "").strip()[:500],
                str(data.get("deadline_note") or "Open year-round").strip()[:80],
                official_url or "https://agricoop.nic.in",
                str(data.get("state_scope") or "All India").strip()[:60],
            ),
        )
    return jsonify({"ok": True, "id": int(cur.lastrowid)}), 201


@app.route("/api/admin/schemes/<int:scheme_id>", methods=["DELETE"])
@require_admin
def api_admin_delete_scheme(scheme_id: int):
    with db_conn() as conn:
        cur = conn.execute("DELETE FROM government_schemes WHERE id = ?", (scheme_id,))
    if cur.rowcount == 0:
        return jsonify({"error": "Scheme not found."}), 404
    return jsonify({"ok": True})


@app.route("/api/admin/events", methods=["POST"])
@require_admin
def api_admin_add_event():
    data = _get_json()
    title = str(data.get("title") or "").strip()[:160]
    event_date = str(data.get("event_date") or "").strip()[:20]
    reg_url = str(data.get("registration_url") or "").strip()[:300]
    if not title or not event_date:
        return jsonify({"error": "Event title and date are required."}), 400
    if not _is_safe_http_url(reg_url):
        return jsonify({"error": "Registration URL must start with http:// or https://."}), 400
    with db_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO agriculture_events (
              title, event_type, organizer, location, state, event_date,
              description, registration_url, last_updated
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, date('now'))
            """,
            (
                title,
                str(data.get("event_type") or "Workshop").strip()[:60],
                str(data.get("organizer") or "KVK").strip()[:120],
                str(data.get("location") or "").strip()[:140],
                str(data.get("state") or "All India").strip()[:60],
                event_date,
                str(data.get("description") or "").strip()[:600],
                reg_url,
            ),
        )
    return jsonify({"ok": True, "id": int(cur.lastrowid)}), 201


@app.route("/api/admin/events/<int:event_id>", methods=["DELETE"])
@require_admin
def api_admin_delete_event(event_id: int):
    with db_conn() as conn:
        cur = conn.execute("DELETE FROM agriculture_events WHERE id = ?", (event_id,))
    if cur.rowcount == 0:
        return jsonify({"error": "Event not found."}), 404
    return jsonify({"ok": True})


@app.route("/api/admin/market-prices", methods=["POST"])
@require_admin
def api_admin_add_market_price():
    data = _get_json()
    crop_name = str(data.get("crop_name") or "").strip()[:100]
    market_name = str(data.get("market_name") or "").strip()[:100]
    modal_price = _safe_float(data.get("modal_price"))
    if not crop_name or not market_name or modal_price is None:
        return jsonify({"error": "Crop name, market name, and modal price are required."}), 400
    with db_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO market_prices (
              crop_name, market_name, district, state, min_price, max_price, modal_price,
              unit, source_type, source_name, market_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Rs/Quintal', 'Admin Entry', 'Verified Mandi Update', date('now'))
            """,
            (
                crop_name,
                market_name,
                str(data.get("district") or "Local").strip()[:80],
                str(data.get("state") or "Karnataka").strip()[:80],
                _safe_float(data.get("min_price"), modal_price),
                _safe_float(data.get("max_price"), modal_price),
                modal_price,
            ),
        )
    return jsonify({"ok": True, "id": int(cur.lastrowid)}), 201


@app.route("/api/admin/market-prices/<int:price_id>", methods=["DELETE"])
@require_admin
def api_admin_delete_market_price(price_id: int):
    with db_conn() as conn:
        cur = conn.execute("DELETE FROM market_prices WHERE id = ?", (price_id,))
    if cur.rowcount == 0:
        return jsonify({"error": "Price record not found."}), 404
    return jsonify({"ok": True})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
