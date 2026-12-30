import json
from datetime import datetime, timezone
import requests
from db import db_conn

WMO_CODES = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Foggy",
    51: "Light drizzle",
    53: "Moderate drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    80: "Slight rain showers",
    81: "Moderate rain showers",
    95: "Thunderstorm",
}


def _generate_advisories(temp_c: float, humidity: float, rain_mm: float, wind_kmh: float, forecast: list[dict]) -> list[dict]:
    advisories = []
    rain_2d = sum(d["rainMm"] for d in forecast[:2])

    if rain_mm >= 5 or rain_2d >= 8:
        advisories.append({
            "level": "alert",
            "title": "Rain expected - postpone irrigation",
            "advice": f"Around {max(rain_mm, rain_2d):.1f} mm rain is forecast. Pause scheduled irrigation and avoid spraying until leaves dry.",
        })
    elif rain_2d >= 2:
        advisories.append({
            "level": "warning",
            "title": "Light showers possible",
            "advice": "Check root-zone moisture before irrigating and spray only during a dry morning window.",
        })

    if temp_c >= 35 or any(d["tempMaxC"] >= 36 for d in forecast):
        advisories.append({
            "level": "warning",
            "title": "High temperature - monitor crop moisture",
            "advice": "Irrigate early morning or late evening to cut evaporation loss. Mulching helps keep soil cool.",
        })

    if wind_kmh >= 22 or any(d["windMaxKmh"] >= 25 for d in forecast):
        advisories.append({
            "level": "warning",
            "title": "Strong wind precautions",
            "advice": "Stake tall crops (tomato, banana, papaya) and avoid chemical spraying to prevent drift.",
        })

    if humidity >= 82 and 20 <= temp_c <= 32:
        advisories.append({
            "level": "warning",
            "title": "High humidity - watch for fungal disease",
            "advice": "Warm humid air favors blight and blast. Scout lower leaves and keep field spacing airy.",
        })

    if not advisories:
        advisories.append({
            "level": "info",
            "title": "Favorable field conditions",
            "advice": "Calm conditions for weeding, soil sampling, intercultural operations, and morning fertigation.",
        })
    return advisories


def fetch_live_weather(location_input: str, user_id: int | None = None) -> dict:
    clean_loc = (location_input or "Bengaluru").strip()
    geo_res = requests.get(
        "https://geocoding-api.open-meteo.com/v1/search",
        params={"name": clean_loc, "count": 1, "language": "en", "format": "json"},
        timeout=8,
    )
    geo_res.raise_for_status()
    results = geo_res.json().get("results") or []
    if not results:
        raise ValueError(f'Location "{clean_loc}" was not found. Try a nearby district or city name.')

    first = results[0]
    lat = float(first["latitude"])
    lon = float(first["longitude"])
    resolved = ", ".join(filter(None, [first.get("name"), first.get("admin1"), first.get("country")]))

    w_res = requests.get(
        "https://api.open-meteo.com/v1/forecast",
        params={
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,relative_humidity_2m,rain,wind_speed_10m,weather_code",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,rain_sum,wind_speed_10m_max",
            "timezone": "Asia/Kolkata",
            "forecast_days": 5,
        },
        timeout=8,
    )
    w_res.raise_for_status()
    payload = w_res.json()
    current = payload["current"]
    daily = payload["daily"]

    forecast = []
    for idx, dt in enumerate(daily.get("time", [])):
        forecast.append({
            "date": dt,
            "tempMaxC": float(daily["temperature_2m_max"][idx]),
            "tempMinC": float(daily["temperature_2m_min"][idx]),
            "rainMm": float(daily["rain_sum"][idx]),
            "windMaxKmh": float(daily["wind_speed_10m_max"][idx]),
            "condition": WMO_CODES.get(int(daily["weather_code"][idx]), "Partly cloudy"),
        })

    temp_c = float(current["temperature_2m"])
    humidity = float(current["relative_humidity_2m"])
    rain_mm = float(current["rain"])
    wind_kmh = float(current["wind_speed_10m"])
    condition = WMO_CODES.get(int(current["weather_code"]), "Variable clouds")
    advisories = _generate_advisories(temp_c, humidity, rain_mm, wind_kmh, forecast)
    fetched_at = datetime.now(timezone.utc).isoformat()

    with db_conn() as conn:
        conn.execute(
            """
            INSERT INTO weather_records (
              user_id, location_query, resolved_name, latitude, longitude,
              temperature_c, humidity_pct, rainfall_mm, wind_speed_kmh,
              condition_text, forecast_json, advisories_json, provider, fetched_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                clean_loc,
                resolved,
                lat,
                lon,
                temp_c,
                humidity,
                rain_mm,
                wind_kmh,
                condition,
                json.dumps(forecast),
                json.dumps(advisories),
                "Open-Meteo Live API",
                fetched_at,
            ),
        )

    return {
        "locationQuery": clean_loc,
        "resolvedName": resolved,
        "latitude": lat,
        "longitude": lon,
        "temperatureC": temp_c,
        "humidityPct": humidity,
        "rainfallMm": rain_mm,
        "windSpeedKmh": wind_kmh,
        "condition": condition,
        "forecast": forecast,
        "advisories": advisories,
        "provider": "Open-Meteo Live API",
        "fetchedAt": fetched_at,
    }
