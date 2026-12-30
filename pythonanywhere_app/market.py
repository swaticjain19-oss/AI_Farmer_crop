import os
from datetime import date
import requests
from db import db_conn, rows_to_dicts


def _query_local_benchmarks(crop: str, state: str, district: str) -> list[dict]:
    conditions = []
    args = []
    if crop:
        conditions.append("LOWER(crop_name) LIKE ?")
        args.append(f"%{crop.lower()}%")
    if state and state != "All":
        conditions.append("(LOWER(state) LIKE ? OR state = 'National')")
        args.append(f"%{state.lower()}%")
    if district:
        conditions.append("(LOWER(district) LIKE ? OR district = 'All India')")
        args.append(f"%{district.lower()}%")

    where = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    sql = f"""
        SELECT crop_name, market_name, district, state, min_price, max_price,
               modal_price, unit, source_type, source_name, market_date
        FROM market_prices {where}
        ORDER BY market_date DESC, crop_name ASC LIMIT 50
    """
    with db_conn() as conn:
        return rows_to_dicts(conn.execute(sql, args).fetchall())


def query_market_prices(crop: str = "", state: str = "", district: str = "") -> dict:
    crop = (crop or "").strip()
    state = (state or "").strip()
    district = (district or "").strip()
    api_key = os.environ.get("DATA_GOV_API_KEY", "").strip()

    if api_key:
        try:
            params = {
                "api-key": api_key,
                "format": "json",
                "limit": 30,
            }
            if state:
                params["filters[state.keyword]"] = state
            if district:
                params["filters[district]"] = district
            if crop:
                params["filters[commodity]"] = crop

            res = requests.get(
                "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070",
                params=params,
                timeout=8,
            )
            res.raise_for_status()
            raw_records = res.json().get("records") or []
            records = [
                {
                    "crop_name": str(r.get("commodity", "")),
                    "market_name": str(r.get("market", "")),
                    "district": str(r.get("district", "")),
                    "state": str(r.get("state", "")),
                    "min_price": float(r.get("min_price") or 0),
                    "max_price": float(r.get("max_price") or 0),
                    "modal_price": float(r.get("modal_price") or 0),
                    "unit": "Rs/Quintal",
                    "source_type": "Live AGMARKNET",
                    "source_name": "data.gov.in / AGMARKNET",
                    "market_date": str(r.get("arrival_date") or date.today().isoformat()),
                }
                for r in raw_records
            ]
            return {
                "liveConfigured": True,
                "sourceStatus": "Connected to live AGMARKNET feed (data.gov.in).",
                "note": "No matching arrivals found." if not records else "Prices reported in Rs./Quintal from AGMARKNET.",
                "records": records,
            }
        except Exception as exc:
            return {
                "liveConfigured": True,
                "sourceStatus": f"Live AGMARKNET temporarily unavailable ({exc}).",
                "note": "Showing GOI MSP reference benchmarks and saved records instead.",
                "records": _query_local_benchmarks(crop, state, district),
            }

    return {
        "liveConfigured": False,
        "sourceStatus": "Live AGMARKNET API key not configured.",
        "note": "Showing official GOI MSP reference benchmarks and admin-logged records only. Add DATA_GOV_API_KEY in .env for live daily APMC mandi prices.",
        "records": _query_local_benchmarks(crop, state, district),
    }
