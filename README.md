# KisanMitra — AI-Powered Farmer Crop Advisor

A full-stack multilingual agricultural advisory web application for Indian farmers powered by Google Gemini (`@google/genai`), Retrieval Augmented Generation (RAG), real function calling, SQLite persistence, live Open-Meteo weather advisories, and official AGMARKNET / GOI MSP market price integration.

## Runtime Architecture

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons, Web Speech API (voice input & text-to-speech playback)
- **Backend**: Express + TypeScript (`server.ts`) running Vite middleware in development and static serving in production on port `3000`
- **Database**: Persistent SQLite (`database/crop_advisor.db`) via Node 22 built-in `node:sqlite` with parameterized prepared statements across 15 core tables:
  1. `users`
  2. `farmer_profiles`
  3. `farms`
  4. `soil_tests`
  5. `crops`
  6. `crop_recommendations`
  7. `chat_sessions`
  8. `chat_messages`
  9. `uploaded_documents` (+ `knowledge_chunks`)
  10. `disease_reports`
  11. `market_prices`
  12. `weather_records`
  13. `government_schemes`
  14. `agriculture_events`
  15. `notifications`
  (plus `sessions`, `password_resets`, `admin_config`, and `ai_usage_logs`)
- **AI & Tools (`server/ai.ts`)**: Server-side `@google/genai` Interactions API (`gemini-helium`) with 11 function-calling tools:
  - `recommend_crop`, `analyze_soil`, `detect_crop_disease`, `get_weather`, `get_market_price`, `get_government_schemes`, `get_agriculture_events`, `get_crop_calendar`, `get_farmer_profile`, `get_chat_history`, `search_knowledge_base`
- **RAG Pipeline (`server/rag.ts`)**: Supports `.pdf`, `.docx`, `.txt`, `.csv`, and `.md` documents with overlapping chunking, Gemini embeddings (`gemini-embedding-2`) + lexical hybrid scoring, and automatic non-destructive periodic sync of `knowledge_base/`.

## Environment Variables

Configure these in `.env` or your host Secrets panel (see `.env.example`):

- `GEMINI_API_KEY` *(required)*: Server-side Google Gemini API key.
- `DATA_GOV_API_KEY` *(optional)*: Free official API key from [data.gov.in](https://data.gov.in/) to enable live daily AGMARKNET mandi prices. Without it, the app clearly discloses that only official GOI MSP reference benchmarks and admin-logged records are shown.
- `ADMIN_PASSCODE` *(optional)*: Server passcode for Admin Console access. If unset on first run, an inline first-run admin setup form lets you claim the administrator account once.

## Running Locally

```bash
npm install
npm run dev
```

For production builds:

```bash
npm run build
npm start
```

## Security Notes

- API keys remain exclusively on the server and are never sent to the browser.
- Passwords are hashed with per-user salted `scrypt` and verified with `crypto.timingSafeEqual`.
- All SQL queries use parameterized prepared statements.
- File uploads are restricted by extension, MIME type, size limit, and path-confined strictly inside `uploads/`.
- Admin routes enforce server-side role verification.
