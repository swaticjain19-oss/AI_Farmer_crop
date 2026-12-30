import json
import os
import re
import time
import requests
from db import db_conn, rows_to_dicts
from rag import search_knowledge_base
from weather import fetch_live_weather
from market import query_market_prices
from soil import evaluate_soil_health

GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-helium")


def _get_api_key() -> str:
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not configured in .env on the server.")
    return key


def _call_interactions(payload: dict, timeout: int = 45) -> dict:
    api_key = _get_api_key()
    res = requests.post(
        GEMINI_INTERACTIONS_URL,
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
            "User-Agent": "aistudio-build",
        },
        json=payload,
        timeout=timeout,
    )
    if not res.ok:
        detail = res.text[:300]
        raise RuntimeError(f"Gemini API error (HTTP {res.status_code}): {detail}")
    return res.json()


def _extract_output_text(interaction: dict) -> str:
    if isinstance(interaction.get("output_text"), str):
        return interaction["output_text"].strip()
    parts = []
    for step in interaction.get("steps") or []:
        if step.get("type") == "model_output":
            for block in step.get("content") or []:
                if block.get("type") == "text" and block.get("text"):
                    parts.append(block["text"])
    return "\n".join(parts).strip()


def _log_usage(
    user_id: int | None,
    feature: str,
    status: str = "ok",
    error_message: str | None = None,
    function_calls_count: int = 0,
    rag_chunks_used: int = 0,
    latency_ms: int = 0,
) -> None:
    try:
        with db_conn() as conn:
            conn.execute(
                """
                INSERT INTO ai_usage_logs
                (user_id, feature, model, status, error_message, function_calls_count, rag_chunks_used, latency_ms)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, feature, GEMINI_MODEL, status, error_message, function_calls_count, rag_chunks_used, latency_ms),
            )
    except Exception:
        pass


def detect_script_language(text: str, fallback: str = "English") -> str:
    if re.search(r"[\u0C80-\u0CFF]", text):
        return "Kannada"
    if re.search(r"[\u0900-\u097F]", text):
        return "Hindi / Marathi"
    if re.search(r"[\u0C00-\u0C7F]", text):
        return "Telugu"
    if re.search(r"[\u0B80-\u0BFF]", text):
        return "Tamil"
    if re.search(r"[\u0D00-\u0D7F]", text):
        return "Malayalam"
    if re.search(r"[\u0980-\u09FF]", text):
        return "Bengali"
    if re.search(r"[\u0A80-\u0AFF]", text):
        return "Gujarati"
    if re.search(r"[\u0A00-\u0A7F]", text):
        return "Punjabi"
    return fallback or "English"


ADVISOR_TOOLS = [
    {
        "type": "function",
        "name": "recommend_crop",
        "description": "Recommend suitable Indian crops from the database given soil type, season, pH, or state.",
        "parameters": {
            "type": "object",
            "properties": {
                "soil_type": {"type": "string"},
                "season": {"type": "string"},
                "soil_ph": {"type": "number"},
                "state": {"type": "string"},
            },
        },
    },
    {
        "type": "function",
        "name": "analyze_soil",
        "description": "Analyze soil health parameters (pH, N, P, K, organic carbon, EC) using ICAR reference ranges.",
        "parameters": {
            "type": "object",
            "properties": {
                "ph": {"type": "number"},
                "nitrogen": {"type": "number"},
                "phosphorus": {"type": "number"},
                "potassium": {"type": "number"},
                "organic_carbon": {"type": "number"},
                "electrical_conductivity": {"type": "number"},
            },
            "required": ["ph", "nitrogen", "phosphorus", "potassium"],
        },
    },
    {
        "type": "function",
        "name": "detect_crop_disease",
        "description": "Fetch the farmer's recent crop leaf disease scan reports from SQLite.",
        "parameters": {"type": "object", "properties": {"crop_name": {"type": "string"}}},
    },
    {
        "type": "function",
        "name": "get_weather",
        "description": "Fetch live Open-Meteo weather forecast and agricultural advisories for an Indian location.",
        "parameters": {"type": "object", "properties": {"location": {"type": "string"}}, "required": ["location"]},
    },
    {
        "type": "function",
        "name": "get_market_price",
        "description": "Check official AGMARKNET mandi prices or GOI MSP reference benchmarks.",
        "parameters": {
            "type": "object",
            "properties": {
                "crop": {"type": "string"},
                "state": {"type": "string"},
                "district": {"type": "string"},
            },
        },
    },
    {
        "type": "function",
        "name": "get_government_schemes",
        "description": "Search official Indian government agricultural schemes and eligibility details.",
        "parameters": {"type": "object", "properties": {"query": {"type": "string"}}},
    },
    {
        "type": "function",
        "name": "get_agriculture_events",
        "description": "Fetch upcoming KVK trainings, workshops, and exhibitions.",
        "parameters": {"type": "object", "properties": {"state": {"type": "string"}}},
    },
    {
        "type": "function",
        "name": "get_crop_calendar",
        "description": "Fetch the signed-in farmer's plots, crops, sowing and harvesting dates.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "get_farmer_profile",
        "description": "Fetch the signed-in farmer's profile details.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "get_chat_history",
        "description": "Search the signed-in farmer's previous chat messages.",
        "parameters": {"type": "object", "properties": {"keyword": {"type": "string"}}},
    },
    {
        "type": "function",
        "name": "search_knowledge_base",
        "description": "Search indexed agricultural handbooks via SQLite RAG.",
        "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]},
    },
]


def _execute_tool(name: str, args: dict, user_id: int | None) -> dict:
    if name == "recommend_crop":
        soil = str(args.get("soil_type") or "").lower()
        season = str(args.get("season") or "").lower()
        ph = args.get("soil_ph")
        with db_conn() as conn:
            all_crops = rows_to_dicts(conn.execute("SELECT * FROM crops").fetchall())
        matched = [
            c for c in all_crops
            if (not season or season in c["season"].lower() or "all" in c["season"].lower())
            and (not soil or soil in c["suitable_soils"].lower())
            and (not isinstance(ph, (int, float)) or (c["ph_min"] - 0.3 <= ph <= c["ph_max"] + 0.3))
        ]
        chosen = (matched or all_crops)[:5]
        return {
            "source": "ICAR-aligned local crop catalog",
            "matches": [
                {
                    "name": c["name"],
                    "season": c["season"],
                    "suitable_soils": c["suitable_soils"],
                    "duration_days": c["duration_days"],
                    "water_requirement": c["water_requirement"],
                    "npk_ratio": c["npk_ratio"],
                    "guidance_summary": c["guidance_summary"],
                    "risk_notes": c["risk_notes"],
                }
                for c in chosen
            ],
        }

    if name == "analyze_soil":
        return evaluate_soil_health(
            ph=float(args.get("ph", 6.5)),
            nitrogen=float(args.get("nitrogen", 250)),
            phosphorus=float(args.get("phosphorus", 15)),
            potassium=float(args.get("potassium", 150)),
            organic_carbon=float(args["organic_carbon"]) if isinstance(args.get("organic_carbon"), (int, float)) else None,
            electrical_conductivity=float(args["electrical_conductivity"]) if isinstance(args.get("electrical_conductivity"), (int, float)) else None,
        )

    if name == "detect_crop_disease":
        if not user_id:
            return {"note": "Sign in required to access saved leaf scan reports."}
        crop = str(args.get("crop_name") or "").strip().lower()
        with db_conn() as conn:
            if crop:
                rows = conn.execute(
                    "SELECT crop_name, possible_disease, confidence_note, suggested_treatment, created_at FROM disease_reports WHERE user_id = ? AND LOWER(crop_name) LIKE ? ORDER BY created_at DESC LIMIT 5",
                    (user_id, f"%{crop}%"),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT crop_name, possible_disease, confidence_note, suggested_treatment, created_at FROM disease_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 5",
                    (user_id,),
                ).fetchall()
        return {"reports": rows_to_dicts(rows)}

    if name == "get_weather":
        try:
            return fetch_live_weather(str(args.get("location") or "Bengaluru"), user_id)
        except Exception as exc:
            return {"unavailable": True, "reason": str(exc)}

    if name == "get_market_price":
        return query_market_prices(
            crop=str(args.get("crop") or ""),
            state=str(args.get("state") or ""),
            district=str(args.get("district") or ""),
        )

    if name == "get_government_schemes":
        q = str(args.get("query") or "").strip().lower()
        with db_conn() as conn:
            if q:
                like = f"%{q}%"
                rows = conn.execute(
                    "SELECT title, short_code, category, summary, benefits, official_url, last_updated FROM government_schemes WHERE LOWER(title) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(short_code) LIKE ? LIMIT 6",
                    (like, like, like),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT title, short_code, category, summary, benefits, official_url, last_updated FROM government_schemes LIMIT 6"
                ).fetchall()
        return {"schemes": rows_to_dicts(rows)}

    if name == "get_agriculture_events":
        st = str(args.get("state") or "").strip().lower()
        with db_conn() as conn:
            if st:
                rows = conn.execute(
                    "SELECT title, event_type, organizer, location, state, event_date, registration_url FROM agriculture_events WHERE LOWER(state) LIKE ? OR state = 'All India' ORDER BY event_date ASC LIMIT 6",
                    (f"%{st}%",),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT title, event_type, organizer, location, state, event_date, registration_url FROM agriculture_events ORDER BY event_date ASC LIMIT 6"
                ).fetchall()
        return {"events": rows_to_dicts(rows)}

    if name == "get_crop_calendar":
        if not user_id:
            return {"note": "Sign in required to access your farm calendar."}
        with db_conn() as conn:
            rows = conn.execute(
                "SELECT name, land_area_acres, soil_type, irrigation_type, crops_cultivated, sowing_date, harvesting_date FROM farms WHERE user_id = ? ORDER BY sowing_date ASC",
                (user_id,),
            ).fetchall()
        return {"farms": rows_to_dicts(rows)}

    if name == "get_farmer_profile":
        if not user_id:
            return {"note": "Guest visitor; no saved profile."}
        with db_conn() as conn:
            row = conn.execute(
                "SELECT u.email, p.full_name, p.state, p.district, p.village, p.preferred_language, p.land_area_acres, p.soil_type, p.irrigation_availability, p.main_crops FROM users u LEFT JOIN farmer_profiles p ON p.user_id = u.id WHERE u.id = ?",
                (user_id,),
            ).fetchone()
        return {"profile": dict(row) if row else None}

    if name == "get_chat_history":
        if not user_id:
            return {"messages": []}
        kw = str(args.get("keyword") or "").strip().lower()
        with db_conn() as conn:
            if kw:
                rows = conn.execute(
                    "SELECT role, content, language, created_at FROM chat_messages WHERE user_id = ? AND LOWER(content) LIKE ? ORDER BY created_at DESC LIMIT 8",
                    (user_id, f"%{kw}%"),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT role, content, language, created_at FROM chat_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 8",
                    (user_id,),
                ).fetchall()
        return {"messages": rows_to_dicts(rows)}

    if name == "search_knowledge_base":
        return {"sources": search_knowledge_base(str(args.get("query") or ""), 4)}

    return {"error": f"Unknown tool: {name}"}


def run_advisor_chat(
    user_id: int | None,
    session_id: int | None,
    user_message: str,
    preferred_language: str = "English",
    inline_history: list[dict] | None = None,
) -> dict:
    started = time.time()
    rag_docs = search_knowledge_base(user_message, 3)
    rag_context = (
        "\n\n".join(f"[Source {i+1}: {d['title']} ({d['filename']})]\n{d['excerpt']}" for i, d in enumerate(rag_docs))
        if rag_docs
        else "No specific handbook excerpts matched."
    )

    profile = None
    history = []
    with db_conn() as conn:
        if user_id:
            prow = conn.execute(
                "SELECT full_name, state, district, village, preferred_language, soil_type, irrigation_availability, main_crops, land_area_acres FROM farmer_profiles WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            profile = dict(prow) if prow else None
        if user_id and session_id:
            hrows = conn.execute(
                "SELECT role, content FROM chat_messages WHERE session_id = ? AND user_id = ? ORDER BY id DESC LIMIT 8",
                (session_id, user_id),
            ).fetchall()
            history = list(reversed(rows_to_dicts(hrows)))
        elif inline_history:
            history = inline_history[-8:]

    system_instruction = (
        "You are KisanMitra, a practical digital agricultural advisor for Indian farmers.\n"
        f"1. Auto-detect the farmer's language (Kannada, Hindi, English, Telugu, Tamil, Malayalam, Marathi, Bengali, Gujarati, Punjabi, etc.) and reply in that SAME language. Fallback: {preferred_language or 'English'}.\n"
        "2. Give simple, clear, actionable advice suitable for Indian farmers.\n"
        "3. Never invent live weather or live mandi prices. Use the provided tools.\n"
        "4. Remind farmers to verify chemical dosages and serious disease issues with their nearest KVK or Agriculture Officer.\n"
        f"5. Farmer context: {json.dumps(profile) if profile else 'Guest visitor.'}\n\n"
        f"Knowledge Base Excerpts:\n{rag_context}"
    )

    input_blocks = []
    for h in history:
        role = "user_input" if h.get("role") == "user" else "model_output"
        input_blocks.append({"type": role, "content": [{"type": "text", "text": str(h.get("content", ""))}]})
    input_blocks.append({"type": "user_input", "content": [{"type": "text", "text": user_message}]})

    executed_calls = []
    try:
        interaction = _call_interactions({
            "model": GEMINI_MODEL,
            "system_instruction": system_instruction,
            "input": input_blocks,
            "tools": ADVISOR_TOOLS,
            "generation_config": {"thinking_level": "low"},
        })

        for _ in range(2):
            pending = [s for s in (interaction.get("steps") or []) if s.get("type") == "function_call"]
            if not pending:
                break
            result_steps = []
            for call in pending:
                cname = call.get("name", "")
                cargs = call.get("arguments") if isinstance(call.get("arguments"), dict) else {}
                output = _execute_tool(cname, cargs, user_id)
                executed_calls.append({"name": cname, "arguments": cargs, "summary": f"Executed {cname}"})
                result_steps.append({
                    "type": "function_result",
                    "call_id": call.get("id"),
                    "name": cname,
                    "result": json.dumps(output),
                })

            interaction = _call_interactions({
                "model": GEMINI_MODEL,
                "previous_interaction_id": interaction.get("id"),
                "system_instruction": system_instruction,
                "input": result_steps,
                "tools": ADVISOR_TOOLS,
                "generation_config": {"thinking_level": "low"},
            })

        reply = _extract_output_text(interaction) or "I could not generate an answer right now. Please try again."
        lang = detect_script_language(user_message, preferred_language or "English")
        _log_usage(user_id, "chatbot", "ok", None, len(executed_calls), len(rag_docs), int((time.time() - started) * 1000))
        return {
            "reply": reply,
            "detectedLanguage": lang,
            "relatedDocs": [
                {"title": d["title"], "filename": d["filename"], "category": d["category"], "excerpt": d["excerpt"][:220], "score": d["score"]}
                for d in rag_docs
            ],
            "functionCalls": executed_calls,
            "interactionId": interaction.get("id"),
        }
    except Exception as exc:
        _log_usage(user_id, "chatbot", "error", str(exc), 0, 0, int((time.time() - started) * 1000))
        raise


def analyze_crop_image(user_id: int | None, base64_data: str, mime_type: str, notes: str = "") -> dict:
    started = time.time()
    schema = {
        "type": "object",
        "properties": {
            "cropName": {"type": "string"},
            "possibleDisease": {"type": "string"},
            "visibleSymptoms": {"type": "array", "items": {"type": "string"}},
            "confidenceNote": {"type": "string"},
            "isUnclearPhoto": {"type": "boolean"},
            "possibleCauses": {"type": "string"},
            "preventiveMeasures": {"type": "string"},
            "suggestedTreatment": {"type": "string"},
            "whenToContactExpert": {"type": "string"},
        },
        "required": [
            "cropName", "possibleDisease", "visibleSymptoms", "confidenceNote",
            "isUnclearPhoto", "possibleCauses", "preventiveMeasures",
            "suggestedTreatment", "whenToContactExpert",
        ],
    }
    try:
        interaction = _call_interactions({
            "model": GEMINI_MODEL,
            "system_instruction": (
                "You are an Indian agricultural plant pathologist assisting farmers. "
                "Never claim a definitive lab-confirmed diagnosis from a photo alone."
            ),
            "input": [
                {"type": "image", "mime_type": mime_type, "data": base64_data},
                {"type": "text", "text": f"Inspect this crop/leaf image for diseases, pests, discoloration, or nutrient deficiencies. {notes}".strip()},
            ],
            "response_format": {"type": "text", "mime_type": "application/json", "schema": schema},
            "store": False,
        })
        parsed = json.loads(_extract_output_text(interaction) or "{}")
        _log_usage(user_id, "disease_detection", "ok", None, 0, 0, int((time.time() - started) * 1000))
        return parsed
    except Exception as exc:
        _log_usage(user_id, "disease_detection", "error", str(exc), 0, 0, int((time.time() - started) * 1000))
        raise


def generate_crop_recommendations(user_id: int | None, inputs: dict) -> dict:
    started = time.time()
    with db_conn() as conn:
        ref_crops = rows_to_dicts(
            conn.execute(
                "SELECT name, season, suitable_soils, ph_min, ph_max, duration_days, water_requirement, npk_ratio, guidance_summary, risk_notes FROM crops"
            ).fetchall()
        )
    schema = {
        "type": "object",
        "properties": {
            "recommendations": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "cropName": {"type": "string"},
                        "reasons": {"type": "string"},
                        "growingSeason": {"type": "string"},
                        "expectedDuration": {"type": "string"},
                        "waterRequirement": {"type": "string"},
                        "soilSuitability": {"type": "string"},
                        "fertilizerGuidance": {"type": "string"},
                        "possibleRisks": {"type": "string"},
                        "estimateNote": {"type": "string"},
                    },
                    "required": [
                        "cropName", "reasons", "growingSeason", "expectedDuration",
                        "waterRequirement", "soilSuitability", "fertilizerGuidance",
                        "possibleRisks", "estimateNote",
                    ],
                },
            },
            "generalAdvisory": {"type": "string"},
        },
        "required": ["recommendations", "generalAdvisory"],
    }
    try:
        interaction = _call_interactions({
            "model": GEMINI_MODEL,
            "system_instruction": "You are an agronomist advising Indian farmers. Never invent live weather or mandi prices. Clearly label estimates.",
            "input": f"Farmer inputs:\n{json.dumps(inputs, indent=2)}\n\nReference Indian crops:\n{json.dumps(ref_crops, indent=2)}",
            "response_format": {"type": "text", "mime_type": "application/json", "schema": schema},
            "store": False,
        })
        parsed = json.loads(_extract_output_text(interaction) or "{}")
        _log_usage(user_id, "crop_recommendation", "ok", None, 0, 0, int((time.time() - started) * 1000))
        return parsed
    except Exception as exc:
        _log_usage(user_id, "crop_recommendation", "error", str(exc), 0, 0, int((time.time() - started) * 1000))
        raise


def generate_soil_advisory_text(user_id: int | None, soil_input: dict, summary: dict, excerpt: str = "") -> str:
    started = time.time()
    try:
        prompt = f"Soil parameters:\n{json.dumps(soil_input)}\n\nICAR evaluation:\n{json.dumps(summary)}"
        if excerpt:
            prompt += f"\n\nUploaded report excerpt:\n{excerpt[:2000]}"
        interaction = _call_interactions({
            "model": GEMINI_MODEL,
            "system_instruction": "You are a soil scientist assisting Indian farmers. Write a concise practical action plan based strictly on the provided ICAR soil evaluation.",
            "input": prompt,
            "generation_config": {"thinking_level": "low"},
            "store": False,
        })
        text = _extract_output_text(interaction)
        _log_usage(user_id, "soil_analysis", "ok", None, 0, 0, int((time.time() - started) * 1000))
        return text
    except Exception as exc:
        _log_usage(user_id, "soil_analysis", "error", str(exc), 0, 0, int((time.time() - started) * 1000))
        return ""
