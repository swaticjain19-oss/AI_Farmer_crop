"""
PythonAnywhere WSGI configuration file.
Copy the contents below into your PythonAnywhere Web tab WSGI configuration file
(replace YOUR_USERNAME and path if you uploaded to a different folder).
"""
import os
import sys

PROJECT_DIR = os.path.dirname(os.path.abspath(__file__))
if PROJECT_DIR not in sys.path:
    sys.path.insert(0, PROJECT_DIR)

from dotenv import load_dotenv
load_dotenv(os.path.join(PROJECT_DIR, ".env"))

from app import app as application  # noqa: E402,F401
