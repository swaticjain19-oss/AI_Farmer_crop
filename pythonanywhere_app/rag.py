import csv
import hashlib
import json
import math
import os
import re
from collections import Counter
import requests
from pypdf import PdfReader
from docx import Document
from db import db_conn, KNOWLEDGE_DIR

STOPWORDS = {
    "the", "and", "for", "are", "but", "not", "you", "all", "can", "had", "her", "was", "one", "our", "out",
    "day", "get", "has", "him", "his", "how", "man", "new", "now", "old", "see", "two", "way", "who", "did",
    "its", "let", "put", "say", "she", "too", "use", "with", "that", "this", "from", "have", "been", "will",
    "what", "when", "your", "more", "some", "such", "than", "into", "they", "their", "about", "which", "would",
    "there", "could", "should", "other", "then", "them", "these", "also", "each", "only", "over", "very", "after",
}

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"


def tokenize(text: str) -> list[str]:
    words = re.findall(r"[^\W_]{2,}", text.lower(), flags=re.UNICODE)
    return [w for w in words if w not in STOPWORDS]


def chunk_text(text: str, max_chars: int = 750, overlap: int = 120) -> list[str]:
    cleaned = re.sub(r"[ \t]+", " ", text.replace("\r\n", "\n")).strip()
    if not cleaned:
        return []
    paragraphs = re.split(r"\n{2,}", cleaned)
    chunks: list[str] = []
    buf = ""

    for para in paragraphs:
        trimmed = para.strip()
        if not trimmed:
            continue
        if len(buf) + len(trimmed) + 2 <= max_chars:
            buf = f"{buf}\n\n{trimmed}" if buf else trimmed
        else:
            if buf:
                chunks.append(buf)
                buf = f"{buf[-overlap:]}\n\n{trimmed}"
            else:
                idx = 0
                step = max(1, max_chars - overlap)
                while idx < len(trimmed):
                    chunks.append(trimmed[idx : idx + max_chars])
                    idx += step
                buf = ""
    if buf.strip():
        chunks.append(buf.strip())
    return chunks


def extract_document_text(file_path: str, ext: str) -> str:
    ext = ext.lower()
    if ext in (".txt", ".md"):
        with open(file_path, "r", encoding="utf-8", errors="replace") as fh:
            return fh.read()
    if ext == ".csv":
        lines = []
        with open(file_path, "r", encoding="utf-8", errors="replace", newline="") as fh:
            reader = csv.reader(fh)
            for row in reader:
                lines.append(" | ".join(cell.strip() for cell in row if cell.strip()))
        return "\n".join(lines)
    if ext == ".pdf":
        reader = PdfReader(file_path)
        pages = [page.extract_text() or "" for page in reader.pages]
        return "\n\n".join(p.strip() for p in pages if p.strip())
    if ext == ".docx":
        doc = Document(file_path)
        parts = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                vals = [c.text.strip() for c in row.cells if c.text.strip()]
                if vals:
                    parts.append(" | ".join(vals))
        return "\n".join(parts)
    raise ValueError(f"Unsupported file format: {ext}")


def _compute_embedding(text: str) -> list[float] | None:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        res = requests.post(
            f"{GEMINI_API_BASE}/models/gemini-embedding-2:embedContent",
            headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
            json={"content": {"parts": [{"text": text[:2000]}]}},
            timeout=10,
        )
        if not res.ok:
            return None
        values = res.json().get("embedding", {}).get("values")
        if isinstance(values, list) and values:
            return [float(x) for x in values]
    except Exception:
        return None
    return None


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


def index_document(
    title: str,
    category: str,
    filename: str,
    stored_path: str,
    file_type: str,
    source_label: str = "Admin Upload",
    uploaded_by: int | None = None,
) -> dict:
    with open(stored_path, "rb") as fh:
        content_hash = hashlib.sha256(fh.read()).hexdigest()

    with db_conn() as conn:
        existing = conn.execute(
            "SELECT id, content_hash FROM uploaded_documents WHERE filename = ? AND source_label = ?",
            (filename, source_label),
        ).fetchone()
        if existing and existing["content_hash"] == content_hash:
            cnt = conn.execute(
                "SELECT COUNT(*) FROM knowledge_chunks WHERE document_id = ?",
                (existing["id"],),
            ).fetchone()[0]
            return {"id": int(existing["id"]), "chunkCount": int(cnt)}

    text = extract_document_text(stored_path, os.path.splitext(filename)[1])
    chunks = chunk_text(text)

    with db_conn() as conn:
        if existing:
            doc_id = int(existing["id"])
            conn.execute("DELETE FROM knowledge_chunks WHERE document_id = ?", (doc_id,))
            conn.execute(
                """
                UPDATE uploaded_documents
                SET title = ?, category = ?, stored_path = ?, file_type = ?,
                    content_hash = ?, chunk_count = ?, status = 'indexed', updated_at = datetime('now')
                WHERE id = ?
                """,
                (title, category, stored_path, file_type, content_hash, len(chunks), doc_id),
            )
        else:
            cur = conn.execute(
                """
                INSERT INTO uploaded_documents
                (title, category, filename, stored_path, file_type, source_label, content_hash, chunk_count, uploaded_by, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'indexed')
                """,
                (title, category, filename, stored_path, file_type, source_label, content_hash, len(chunks), uploaded_by),
            )
            doc_id = int(cur.lastrowid)

        for idx, chunk in enumerate(chunks):
            tokens = tokenize(chunk)
            emb = _compute_embedding(chunk) if idx < 20 else None
            conn.execute(
                """
                INSERT INTO knowledge_chunks (document_id, chunk_index, content, embedding_json, tokens_json)
                VALUES (?, ?, ?, ?, ?)
                """,
                (doc_id, idx, chunk, json.dumps(emb) if emb else None, json.dumps(tokens)),
            )

    return {"id": doc_id, "chunkCount": len(chunks)}


def search_knowledge_base(query: str, top_k: int = 4) -> list[dict]:
    q_tokens = tokenize(query)
    if not q_tokens and not query.strip():
        return []
    q_set = set(q_tokens)
    q_emb = _compute_embedding(query)

    with db_conn() as conn:
        rows = conn.execute(
            """
            SELECT kc.document_id, kc.content, kc.embedding_json, kc.tokens_json,
                   ud.title, ud.filename, ud.category
            FROM knowledge_chunks kc
            JOIN uploaded_documents ud ON ud.id = kc.document_id
            """
        ).fetchall()

    scored = []
    for row in rows:
        lex_score = 0.0
        try:
            tokens = json.loads(row["tokens_json"] or "[]")
            if tokens and q_set:
                freq = Counter(tokens)
                for qt in q_set:
                    f = freq.get(qt, 0)
                    if f > 0:
                        lex_score += 1.0 + math.log(1.0 + f)
                lex_score /= math.sqrt(max(10, len(tokens)) / 25.0)
        except Exception:
            lex_score = 0.0

        emb_score = 0.0
        if q_emb and row["embedding_json"]:
            try:
                vec = json.loads(row["embedding_json"])
                emb_score = max(0.0, _cosine_similarity(q_emb, vec))
            except Exception:
                emb_score = 0.0

        final_score = (emb_score * 0.65 + min(1.0, lex_score / 4.0) * 0.35) if (q_emb and row["embedding_json"]) else lex_score
        if final_score > 0.08:
            scored.append({
                "documentId": int(row["document_id"]),
                "title": row["title"],
                "filename": row["filename"],
                "category": row["category"],
                "excerpt": row["content"][:600],
                "score": round(final_score, 3),
            })

    scored.sort(key=lambda item: item["score"], reverse=True)
    return scored[:top_k]


def sync_knowledge_base_folder() -> dict:
    allowed = {".txt", ".csv", ".pdf", ".docx", ".md"}
    scanned = 0
    indexed = 0
    if not os.path.isdir(KNOWLEDGE_DIR):
        return {"scanned": 0, "indexed": 0}

    base_real = os.path.realpath(KNOWLEDGE_DIR)
    for name in sorted(os.listdir(KNOWLEDGE_DIR)):
        ext = os.path.splitext(name)[1].lower()
        if ext not in allowed:
            continue
        full_path = os.path.realpath(os.path.join(KNOWLEDGE_DIR, name))
        if not full_path.startswith(base_real + os.sep) or not os.path.isfile(full_path):
            continue
        scanned += 1
        title = re.sub(r"[_-]+", " ", os.path.splitext(name)[0]).title()
        res = index_document(
            title=title,
            category="Agriculture Handbook",
            filename=name,
            stored_path=full_path,
            file_type=ext.lstrip(".").upper(),
            source_label="Knowledge Base Sync",
            uploaded_by=None,
        )
        if res["chunkCount"] > 0:
            indexed += 1

    return {"scanned": scanned, "indexed": indexed}
