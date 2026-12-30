# KisanMitra — Minimal PythonAnywhere Deployment Guide

This folder contains the complete AI Farmer Crop Advisor ("KisanMitra") converted to **Flask + SQLite (stdlib)** using **only 5 Python packages**:

- `Flask>=3.0.3`
- `python-dotenv>=1.0.1`
- `requests>=2.32.3`
- `pypdf>=4.3.1`
- `python-docx>=1.1.2`

## What Was Replaced (Zero Heavy ML Packages)

| Original Requirement | Minimal Replacement |
|---|---|
| SQLAlchemy / Flask-Migrate | Python built-in `sqlite3` (`db.py`) |
| Flask-Login / bcrypt | `werkzeug.security` (included with Flask) + SQLite sessions (`auth.py`) |
| Google GenAI SDK | Direct Gemini Interactions & Embedding REST calls via `requests` (`ai.py`, `rag.py`) |
| ChromaDB / LangChain / Sentence Transformers | Overlapping chunker + Gemini `gemini-embedding-2` cosine similarity + BM25 hybrid retrieval in SQLite (`rag.py`) |
| pandas | Python built-in `csv` module |
| APScheduler | Standalone `sync_kb.py` run via PythonAnywhere **Tasks** tab |
| Speech / TTS packages | Browser Web Speech API (`templates/index.html`) |

## Step-by-Step Deployment on PythonAnywhere

### 1. Upload Files
Upload the contents of `pythonanywhere_app/` to:
```
/home/YOUR_USERNAME/pythonanywhere_app/
```

### 2. Create Virtualenv & Install the 5 Packages
Open a **Bash console** on PythonAnywhere:
```bash
mkvirtualenv kisanmitra --python=/usr/bin/python3.11
cd ~/pythonanywhere_app
pip install -r requirements.txt
```

### 3. Configure `.env`
Copy `.env.example` to `.env` and fill in your values:
```bash
cp .env.example .env
nano .env
```
Required / recommended variables:
- `GEMINI_API_KEY` — Your Google Gemini API key
- `SECRET_KEY` — A long random secret string (e.g., `python -c "import secrets; print(secrets.token_hex(32))"`)
- `SESSION_COOKIE_SECURE=true` — Recommended on PythonAnywhere HTTPS
- `DATA_GOV_API_KEY` — Optional free key from `https://data.gov.in/` for live daily AGMARKNET mandi prices
- `ADMIN_PASSCODE` — Optional passcode for Administrator Console sign-in (if left blank, use the first-run **Setup Admin** tab in the Login modal once)

### 4. Index the Starter Knowledge Base
Run once after uploading (and whenever you add new PDF/DOCX/TXT/CSV handbooks to `knowledge_base/`):
```bash
python sync_kb.py
```

### 5. Configure the Web Tab
1. Go to the **Web** tab → **Add a new web app** → **Manual configuration** → **Python 3.11**.
2. Set **Source code** to `/home/YOUR_USERNAME/pythonanywhere_app`.
3. Set **Virtualenv** to `/home/YOUR_USERNAME/.virtualenvs/kisanmitra`.
4. Open the **WSGI configuration file**, delete its contents, and paste the contents of `wsgi.py` (update `PROJECT_DIR` to `/home/YOUR_USERNAME/pythonanywhere_app`).
5. Click **Reload**.

### 6. Schedule Periodic Knowledge-Base Sync (Optional)
In the **Tasks** tab, add a daily task:
```bash
/home/YOUR_USERNAME/.virtualenvs/kisanmitra/bin/python /home/YOUR_USERNAME/pythonanywhere_app/sync_kb.py
```

## Important Note About PythonAnywhere Free Accounts
PythonAnywhere free accounts restrict outbound HTTPS traffic to an allowlist. Because this app calls:
- `generativelanguage.googleapis.com` (Gemini AI & embeddings)
- `geocoding-api.open-meteo.com` & `api.open-meteo.com` (live weather)
- `api.data.gov.in` (optional live AGMARKNET mandi prices)

you may need a **paid PythonAnywhere plan** for unrestricted outbound HTTPS requests to these APIs.

## Local Smoke Test
```bash
python -m pip install -r requirements.txt
python app.py
```
Then open `http://127.0.0.1:5000`.
