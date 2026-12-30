"""
Standalone knowledge-base sync script for PythonAnywhere Scheduled Tasks tab.
Run once daily/hourly instead of running APScheduler inside WSGI workers.
Example command in PythonAnywhere Tasks tab:
    /home/YOUR_USERNAME/.virtualenvs/kisanmitra/bin/python /home/YOUR_USERNAME/pythonanywhere_app/sync_kb.py
"""
import os
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

from db import init_database  # noqa: E402
from rag import sync_knowledge_base_folder  # noqa: E402

if __name__ == "__main__":
    init_database()
    result = sync_knowledge_base_folder()
    print(f"Knowledge base sync complete: scanned={result['scanned']}, indexed={result['indexed']}")
