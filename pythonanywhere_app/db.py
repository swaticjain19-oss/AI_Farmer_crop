import os
import sqlite3
from contextlib import contextmanager

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE_DIR = os.path.join(BASE_DIR, "database")
UPLOADS_DIR = os.path.join(BASE_DIR, "uploads")
KNOWLEDGE_DIR = os.path.join(BASE_DIR, "knowledge_base")
DB_PATH = os.path.join(DATABASE_DIR, "crop_advisor.db")

for folder in (DATABASE_DIR, UPLOADS_DIR, KNOWLEDGE_DIR):
    os.makedirs(folder, exist_ok=True)


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


@contextmanager
def db_conn():
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def rows_to_dicts(rows) -> list[dict]:
    return [dict(r) for r in rows]


def init_database() -> None:
    with db_conn() as conn:
        conn.executescript(
            """
            -- 1. users
            CREATE TABLE IF NOT EXISTS users (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              email TEXT UNIQUE NOT NULL,
              password_hash TEXT NOT NULL,
              role TEXT NOT NULL DEFAULT 'farmer' CHECK (role IN ('farmer', 'admin')),
              is_active INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS sessions (
              token_hash TEXT PRIMARY KEY,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              expires_at TEXT NOT NULL,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS password_resets (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              token_hash TEXT NOT NULL,
              expires_at TEXT NOT NULL,
              used INTEGER NOT NULL DEFAULT 0,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 2. farmer_profiles
            CREATE TABLE IF NOT EXISTS farmer_profiles (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              full_name TEXT NOT NULL DEFAULT '',
              mobile_number TEXT NOT NULL DEFAULT '',
              state TEXT NOT NULL DEFAULT 'Karnataka',
              district TEXT NOT NULL DEFAULT 'Bengaluru Rural',
              village TEXT NOT NULL DEFAULT '',
              preferred_language TEXT NOT NULL DEFAULT 'English',
              land_area_acres REAL NOT NULL DEFAULT 0,
              soil_type TEXT NOT NULL DEFAULT 'Red Loamy',
              irrigation_availability TEXT NOT NULL DEFAULT 'Borewell',
              main_crops TEXT NOT NULL DEFAULT '',
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 3. farms
            CREATE TABLE IF NOT EXISTS farms (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              name TEXT NOT NULL,
              village TEXT NOT NULL DEFAULT '',
              district TEXT NOT NULL DEFAULT '',
              state TEXT NOT NULL DEFAULT 'Karnataka',
              land_area_acres REAL NOT NULL,
              soil_type TEXT NOT NULL,
              soil_ph REAL,
              irrigation_type TEXT NOT NULL,
              crops_cultivated TEXT NOT NULL DEFAULT '',
              sowing_date TEXT,
              harvesting_date TEXT,
              notes TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 4. soil_tests
            CREATE TABLE IF NOT EXISTS soil_tests (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              farm_id INTEGER REFERENCES farms(id) ON DELETE SET NULL,
              sample_label TEXT NOT NULL DEFAULT 'Field Sample',
              ph REAL NOT NULL,
              nitrogen REAL NOT NULL,
              phosphorus REAL NOT NULL,
              potassium REAL NOT NULL,
              organic_carbon REAL,
              electrical_conductivity REAL,
              report_filename TEXT,
              report_original_name TEXT,
              soil_status TEXT NOT NULL,
              deficiencies_json TEXT NOT NULL DEFAULT '[]',
              suitable_crops_json TEXT NOT NULL DEFAULT '[]',
              improvement_guidance TEXT NOT NULL DEFAULT '',
              fertilizer_guidance TEXT NOT NULL DEFAULT '',
              ai_analysis_text TEXT NOT NULL DEFAULT '',
              tested_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 5. crops
            CREATE TABLE IF NOT EXISTS crops (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT UNIQUE NOT NULL,
              local_names TEXT NOT NULL DEFAULT '',
              season TEXT NOT NULL,
              suitable_soils TEXT NOT NULL,
              ph_min REAL NOT NULL,
              ph_max REAL NOT NULL,
              temp_min REAL NOT NULL,
              temp_max REAL NOT NULL,
              rainfall_min_mm REAL NOT NULL,
              rainfall_max_mm REAL NOT NULL,
              duration_days TEXT NOT NULL,
              water_requirement TEXT NOT NULL,
              npk_ratio TEXT NOT NULL,
              key_states TEXT NOT NULL DEFAULT '',
              guidance_summary TEXT NOT NULL DEFAULT '',
              risk_notes TEXT NOT NULL DEFAULT '',
              msp_inr_quintal REAL,
              msp_season TEXT DEFAULT '',
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 6. crop_recommendations
            CREATE TABLE IF NOT EXISTS crop_recommendations (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              inputs_json TEXT NOT NULL,
              recommendations_json TEXT NOT NULL,
              model_notes TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 7. chat_sessions
            CREATE TABLE IF NOT EXISTS chat_sessions (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              title TEXT NOT NULL DEFAULT 'New Conversation',
              language TEXT NOT NULL DEFAULT 'Auto',
              previous_interaction_id TEXT,
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 8. chat_messages
            CREATE TABLE IF NOT EXISTS chat_messages (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              session_id INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
              content TEXT NOT NULL,
              language TEXT NOT NULL DEFAULT 'English',
              related_docs_json TEXT NOT NULL DEFAULT '[]',
              function_calls_json TEXT NOT NULL DEFAULT '[]',
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 9. uploaded_documents & lightweight SQLite RAG chunks
            CREATE TABLE IF NOT EXISTS uploaded_documents (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              title TEXT NOT NULL,
              category TEXT NOT NULL,
              filename TEXT NOT NULL,
              stored_path TEXT NOT NULL,
              file_type TEXT NOT NULL,
              source_label TEXT NOT NULL DEFAULT 'Admin Upload',
              content_hash TEXT,
              chunk_count INTEGER NOT NULL DEFAULT 0,
              uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
              status TEXT NOT NULL DEFAULT 'indexed',
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS knowledge_chunks (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              document_id INTEGER NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
              chunk_index INTEGER NOT NULL,
              content TEXT NOT NULL,
              embedding_json TEXT,
              tokens_json TEXT NOT NULL DEFAULT '[]',
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 10. disease_reports
            CREATE TABLE IF NOT EXISTS disease_reports (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              image_filename TEXT NOT NULL,
              crop_name TEXT NOT NULL DEFAULT '',
              possible_disease TEXT NOT NULL DEFAULT '',
              symptoms_json TEXT NOT NULL DEFAULT '[]',
              confidence_note TEXT NOT NULL DEFAULT '',
              possible_causes TEXT NOT NULL DEFAULT '',
              preventive_measures TEXT NOT NULL DEFAULT '',
              suggested_treatment TEXT NOT NULL DEFAULT '',
              when_to_contact_expert TEXT NOT NULL DEFAULT '',
              raw_analysis_json TEXT NOT NULL DEFAULT '{}',
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 11. market_prices
            CREATE TABLE IF NOT EXISTS market_prices (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              crop_name TEXT NOT NULL,
              market_name TEXT NOT NULL,
              district TEXT NOT NULL,
              state TEXT NOT NULL,
              min_price REAL NOT NULL,
              max_price REAL NOT NULL,
              modal_price REAL NOT NULL,
              unit TEXT NOT NULL DEFAULT 'Rs/Quintal',
              source_type TEXT NOT NULL DEFAULT 'GOI MSP Benchmark',
              source_name TEXT NOT NULL DEFAULT 'CACP / Ministry of Agriculture',
              market_date TEXT NOT NULL,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 12. weather_records
            CREATE TABLE IF NOT EXISTS weather_records (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
              location_query TEXT NOT NULL,
              resolved_name TEXT NOT NULL,
              latitude REAL NOT NULL,
              longitude REAL NOT NULL,
              temperature_c REAL NOT NULL,
              humidity_pct REAL NOT NULL,
              rainfall_mm REAL NOT NULL,
              wind_speed_kmh REAL NOT NULL,
              condition_text TEXT NOT NULL,
              forecast_json TEXT NOT NULL DEFAULT '[]',
              advisories_json TEXT NOT NULL DEFAULT '[]',
              provider TEXT NOT NULL DEFAULT 'Open-Meteo Live API',
              fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 13. government_schemes
            CREATE TABLE IF NOT EXISTS government_schemes (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              title TEXT NOT NULL,
              short_code TEXT NOT NULL DEFAULT '',
              category TEXT NOT NULL,
              summary TEXT NOT NULL,
              eligibility TEXT NOT NULL,
              benefits TEXT NOT NULL,
              application_info TEXT NOT NULL,
              deadline_note TEXT NOT NULL DEFAULT 'Open year-round',
              official_url TEXT NOT NULL,
              state_scope TEXT NOT NULL DEFAULT 'All India',
              last_updated TEXT NOT NULL,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 14. agriculture_events
            CREATE TABLE IF NOT EXISTS agriculture_events (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              title TEXT NOT NULL,
              event_type TEXT NOT NULL,
              organizer TEXT NOT NULL,
              location TEXT NOT NULL,
              state TEXT NOT NULL DEFAULT 'All India',
              event_date TEXT NOT NULL,
              description TEXT NOT NULL,
              registration_url TEXT NOT NULL DEFAULT '',
              last_updated TEXT NOT NULL,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- 15. notifications
            CREATE TABLE IF NOT EXISTS notifications (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
              category TEXT NOT NULL,
              title TEXT NOT NULL,
              message TEXT NOT NULL,
              severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'alert', 'success')),
              is_read INTEGER NOT NULL DEFAULT 0,
              due_date TEXT,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS ai_usage_logs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
              feature TEXT NOT NULL,
              model TEXT NOT NULL,
              status TEXT NOT NULL DEFAULT 'ok',
              error_message TEXT,
              function_calls_count INTEGER NOT NULL DEFAULT 0,
              rag_chunks_used INTEGER NOT NULL DEFAULT 0,
              latency_ms INTEGER,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            """
        )
        _seed_reference_data(conn)


def _seed_reference_data(conn: sqlite3.Connection) -> None:
    if conn.execute("SELECT COUNT(*) FROM crops").fetchone()[0] == 0:
        crops = [
            ("Paddy (Rice)", "Bhatta (KN), Dhan (HI), Vari (TE), Nel (TA)", "Kharif", "Alluvial, Clay Loam, Black", 5.5, 6.8, 22, 35, 1000, 2000, "115-145 days", "High (1200-1500 mm)", "100:50:50 kg/ha", "Karnataka, West Bengal, Punjab, Tamil Nadu, AP", "Use System of Rice Intensification (SRI) or AWD irrigation to save water and improve tillering.", "Susceptible to blast, brown plant hopper, and water stress at panicle initiation.", 2300, "Kharif 2024-25 GOI MSP"),
            ("Ragi (Finger Millet)", "Ragi (KN), Mandua (HI), Chodi (TE), Kezhvaragu (TA)", "Kharif", "Red Loamy, Sandy Loam", 5.0, 7.5, 18, 34, 500, 900, "95-120 days", "Low (350-500 mm)", "50:40:25 kg/ha", "Karnataka, Tamil Nadu, Uttarakhand, Maharashtra", "Drought-resilient staple millet suited for rainfed red soils. Line sowing increases inter-cultivation ease.", "Blast disease during humid flowering stages; avoid excessive nitrogen.", 4290, "Kharif 2024-25 GOI MSP"),
            ("Wheat", "Godhi (KN), Gehu (HI), Godhumalu (TE)", "Rabi", "Alluvial, Black, Loam", 6.0, 7.5, 10, 25, 300, 600, "110-130 days", "Moderate (450-650 mm)", "120:60:40 kg/ha", "Punjab, Haryana, UP, MP, Rajasthan", "Critical irrigation at crown root initiation (21 days), flowering, and milk stage.", "Terminal heat stress and yellow/brown rust in humid late winters.", 2425, "Rabi 2025-26 GOI MSP"),
            ("Maize", "Mekkejola (KN), Makka (HI), Mokkajonna (TE)", "Kharif / Rabi", "Loam, Red Loamy, Alluvial", 5.8, 7.2, 21, 32, 500, 1000, "90-110 days", "Moderate (500-700 mm)", "120:60:40 kg/ha", "Karnataka, MP, Bihar, Telangana, Maharashtra", "Ensure proper drainage; maize cannot tolerate prolonged waterlogging at seedling stage.", "Fall armyworm monitoring is essential in early vegetative whorl stage.", 2225, "Kharif 2024-25 GOI MSP"),
            ("Tur / Red Gram (Arhar)", "Togari (KN), Arhar (HI), Kandulu (TE), Thuvarai (TA)", "Kharif", "Black, Red Loamy, Alluvial", 6.0, 7.5, 20, 35, 600, 1000, "150-180 days", "Low-Moderate (450-650 mm)", "25:50:25 kg/ha", "Karnataka, Maharashtra, UP, Gujarat, MP", "Nitrogen-fixing pulse ideal for intercropping with ragi, sorghum, or soybean.", "Pod borer (Helicoverpa) and Fusarium wilt in poorly drained plots.", 7550, "Kharif 2024-25 GOI MSP"),
            ("Cotton", "Hatti (KN), Kapas (HI), Paththi (TE/TA)", "Kharif", "Black (Regur), Deep Loam", 6.0, 8.0, 21, 35, 600, 1100, "150-180 days", "Moderate (600-850 mm)", "100:50:50 kg/ha", "Gujarat, Maharashtra, Telangana, Karnataka, Punjab", "Deep black soils hold moisture well. Follow pink bollworm pheromone trap monitoring.", "Sucking pests, pink bollworm, and boll rot during heavy late rains.", 7121, "Kharif 2024-25 GOI MSP (Medium Staple)"),
            ("Groundnut", "Shenga (KN), Moongfali (HI), Verusenaga (TE)", "Kharif / Summer", "Sandy Loam, Red Loamy", 6.0, 7.0, 22, 32, 500, 900, "105-125 days", "Low-Moderate (450-600 mm)", "25:50:75 kg/ha + Gypsum", "Gujarat, Andhra Pradesh, Karnataka, Tamil Nadu", "Apply gypsum at flowering/pegging stage (40-45 DAS) to improve pod filling.", "Tikka leaf spot, collar rot, and moisture stress during pegging.", 6783, "Kharif 2024-25 GOI MSP"),
            ("Soybean", "Soyabean (HI/KN)", "Kharif", "Black, Clay Loam", 6.0, 7.0, 20, 32, 600, 1000, "90-105 days", "Moderate (450-650 mm)", "30:60:40 kg/ha", "MP, Maharashtra, Rajasthan, Karnataka", "Treat seeds with Rhizobium and Trichoderma before sowing for root nodulation.", "Yellow mosaic virus (whitefly vector) and pod shattering if harvest is delayed.", 4892, "Kharif 2024-25 GOI MSP"),
            ("Tomato", "Tomato (EN/KN/HI)", "All Season", "Sandy Loam, Red Loamy, Loam", 6.0, 7.0, 18, 30, 400, 800, "75-110 days (first pick)", "Moderate (Drip ideal)", "120:80:80 kg/ha + Micronutrients", "Karnataka, AP, MP, Maharashtra, Gujarat", "Raised beds with mulching and drip irrigation sharply cut foliar disease and water loss.", "Early/late blight, bacterial wilt, leaf curl virus, and price volatility.", None, "Horticultural (Market Driven)"),
            ("Onion", "Eerulli (KN), Pyaaz (HI), Ullipaya (TE)", "Kharif / Rabi", "Loam, Sandy Loam, Silt Loam", 6.0, 7.2, 15, 28, 350, 750, "100-130 days", "Moderate (Light frequent)", "100:50:50 kg/ha + Sulphur", "Maharashtra, Karnataka, MP, Gujarat, Bihar", "Avoid excess nitrogen late in the season to improve bulb curing and storage life.", "Purple blotch, thrips, and basal rot from standing water.", None, "Horticultural (Market Driven)"),
            ("Chana (Chickpea)", "Kadale (KN), Chana (HI), Senagalu (TE)", "Rabi", "Black, Clay Loam, Loam", 6.0, 7.5, 12, 26, 250, 450, "95-115 days", "Low (250-350 mm)", "20:40:20 kg/ha", "MP, Maharashtra, Rajasthan, Karnataka, UP", "Conserves residual monsoon moisture effectively. Nipping at 30-35 DAS encourages branching.", "Fusarium wilt, pod borer, and frost damage during flowering.", 5650, "Rabi 2025-26 GOI MSP"),
            ("Sugarcane", "Kabbu (KN), Ganna (HI), Cheruku (TE)", "Annual", "Deep Loam, Black, Alluvial", 6.5, 7.8, 22, 36, 1100, 1800, "300-360 days", "High (Drip recommended)", "250:100:120 kg/ha", "UP, Maharashtra, Karnataka, Tamil Nadu", "Trash mulching and paired-row drip irrigation conserve 35-45% irrigation water.", "Red rot, early shoot borer, and white grub.", None, "FRP Governed (GOI)"),
        ]
        conn.executemany(
            """
            INSERT INTO crops (
              name, local_names, season, suitable_soils, ph_min, ph_max,
              temp_min, temp_max, rainfall_min_mm, rainfall_max_mm, duration_days,
              water_requirement, npk_ratio, key_states, guidance_summary, risk_notes,
              msp_inr_quintal, msp_season
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            crops,
        )

    if conn.execute("SELECT COUNT(*) FROM government_schemes").fetchone()[0] == 0:
        schemes = [
            ("Pradhan Mantri Kisan Samman Nidhi", "PM-KISAN", "Direct Income Support", "Central sector income support scheme providing financial assistance to landholding farmer families across India.", "Landholding farmer families with cultivable land recorded in state land records, subject to standard exclusion criteria.", "Rs. 6,000 per year transferred directly into Aadhaar-linked bank accounts in three equal installments of Rs. 2,000.", "Register online through the PM-KISAN portal, nearest CSC, or state nodal agriculture officer with Aadhaar, land records, and bank passbook.", "Open year-round (e-KYC required)", "https://pmkisan.gov.in", "All India", "2025-02-01"),
            ("Pradhan Mantri Fasal Bima Yojana", "PMFBY", "Crop Insurance", "Yield-based crop insurance shielding farmers against non-preventable natural risks from pre-sowing to post-harvest losses.", "All farmers including sharecroppers and tenant farmers growing notified crops in notified insurance units.", "Maximum farmer premium capped at 2% for Kharif, 1.5% for Rabi, and 5% for annual commercial/horticultural crops.", "Apply via bank branch (for KCC farmers), PMFBY portal, CSC, or Crop Insurance App within seasonal cut-off dates.", "Seasonal cut-off", "https://pmfby.gov.in", "All India", "2025-01-20"),
            ("Soil Health Card Scheme", "SHC", "Soil Management", "Provides field-specific soil nutrient status reports covering 12 parameters along with balanced fertilizer recommendations.", "All farmers across India can submit soil samples through state agriculture departments or KVKs.", "Free/subsidized soil testing (N, P, K, S, Zn, Fe, Cu, Mn, Bo, pH, EC, OC) and crop-wise nutrient advisory.", "Contact your local Agriculture Officer, Raitha Samparka Kendra (RSK), or Krishi Vigyan Kendra (KVK).", "Continuous cycles", "https://soilhealth.dac.gov.in", "All India", "2025-01-15"),
            ("Kisan Credit Card", "KCC", "Agricultural Credit", "Offers timely, affordable short-term credit to farmers for seeds, fertilizers, labor, and allied activities.", "Individual/joint owner cultivators, tenant farmers, sharecroppers, and SHGs/JLGs involved in farming.", "Subsidized interest rates with prompt repayment incentive bringing effective interest down to ~4% p.a.", "Apply at any commercial bank, RRB, cooperative bank, or via the PM-KISAN KCC portal.", "Open year-round", "https://www.myscheme.gov.in/schemes/kcc", "All India", "2025-01-10"),
            ("Pradhan Mantri Krishi Sinchayee Yojana - Per Drop More Crop", "PMKSY-PDMC", "Irrigation Subsidy", "Promotes precision micro-irrigation (drip and sprinkler systems) to increase farm water efficiency.", "Farmers with valid land records and assured water source; higher subsidy slabs apply to small and marginal farmers.", "Subsidy typically covering up to 55% for small/marginal farmers and up to 45% for other farmers.", "Register through your State Horticulture/Agriculture Mission portal before purchasing equipment.", "Open subject to district budget", "https://pmksy.gov.in", "All India", "2025-01-18"),
            ("National Agriculture Market", "e-NAM", "Market Access", "Pan-India electronic trading portal networking APMC mandis for unified transparent commodity auctions.", "Farmers, FPOs, licensed traders, and commission agents registered with participating APMC mandis.", "Transparent online auction discovery, quality assaying support, and direct digital settlement.", "Register free on the e-NAM portal or mobile app using Aadhaar, bank passbook, and local APMC details.", "Open year-round", "https://www.enam.gov.in", "All India", "2025-01-25"),
        ]
        conn.executemany(
            """
            INSERT INTO government_schemes (
              title, short_code, category, summary, eligibility, benefits,
              application_info, deadline_note, official_url, state_scope, last_updated
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            schemes,
        )

    if conn.execute("SELECT COUNT(*) FROM agriculture_events").fetchone()[0] == 0:
        events = [
            ("Kharif Precision Sowing & Integrated Pest Management Training", "KVK Training", "Krishi Vigyan Kendra (KVK)", "Bengaluru Rural & District KVK Centers", "Karnataka", "2027-01-18", "Practical field workshop covering seed treatment with Trichoderma, fall armyworm traps in maize, and line sowing for ragi.", "https://kvk.icar.gov.in", "2026-12-20"),
            ("Soil Health Sampling & Organic Composting Clinic", "Workshop", "ICAR & State Extension", "Nearest District Soil Testing Laboratory", "All India", "2027-01-24", "Hands-on demonstration on composite soil sampling, reading Soil Health Card NPK values, and preparing vermicompost.", "https://soilhealth.dac.gov.in", "2026-12-18"),
            ("National Millets & Climate-Resilient Agriculture Exhibition", "Exhibition", "Department of Agriculture & Farmers Welfare", "State Agri Campus Exhibition Grounds", "Karnataka", "2027-02-05", "Showcase of drought-tolerant millet cultivars, solar irrigation pumps, FPO machinery, and direct seed counters.", "https://agricoop.nic.in", "2026-12-22"),
            ("Drip Irrigation & Protected Cultivation Seminar", "Seminar", "State Horticulture Dept", "District Horticulture Training Centre", "Maharashtra", "2027-02-14", "Guidance on fertigation schedules for tomato and onion, polyhouse subsidies, and post-harvest cold-chain linkages.", "https://nhb.gov.in", "2026-12-15"),
            ("Rabi Harvest Grading, Storage & e-NAM Onboarding Camp", "Training Programme", "APMC Mandi Extension Cell", "District APMC Yard", "Punjab", "2027-03-02", "Helpdesk assisting farmers and FPOs with moisture grading, safe grain storage, and e-NAM registration.", "https://www.enam.gov.in", "2026-12-21"),
        ]
        conn.executemany(
            """
            INSERT INTO agriculture_events (
              title, event_type, organizer, location, state, event_date,
              description, registration_url, last_updated
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            events,
        )

    if conn.execute("SELECT COUNT(*) FROM market_prices").fetchone()[0] == 0:
        benchmarks = [
            ("Paddy (Common)", "GOI MSP Benchmark", "All India", "National", 2300, 2320, 2300, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2024-25)", "2024-10-01"),
            ("Ragi (Finger Millet)", "GOI MSP Benchmark", "All India", "National", 4290, 4290, 4290, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2024-25)", "2024-10-01"),
            ("Maize", "GOI MSP Benchmark", "All India", "National", 2225, 2225, 2225, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2024-25)", "2024-10-01"),
            ("Tur / Arhar (Red Gram)", "GOI MSP Benchmark", "All India", "National", 7550, 7550, 7550, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2024-25)", "2024-10-01"),
            ("Groundnut", "GOI MSP Benchmark", "All India", "National", 6783, 6783, 6783, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2024-25)", "2024-10-01"),
            ("Soybean (Yellow)", "GOI MSP Benchmark", "All India", "National", 4892, 4892, 4892, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2024-25)", "2024-10-01"),
            ("Cotton (Medium Staple)", "GOI MSP Benchmark", "All India", "National", 7121, 7521, 7121, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2024-25)", "2024-10-01"),
            ("Wheat", "GOI MSP Benchmark", "All India", "National", 2425, 2425, 2425, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2025-26)", "2025-04-01"),
            ("Chana (Gram)", "GOI MSP Benchmark", "All India", "National", 5650, 5650, 5650, "Rs/Quintal", "GOI MSP Benchmark", "CACP / Ministry of Agriculture (2025-26)", "2025-04-01"),
        ]
        conn.executemany(
            """
            INSERT INTO market_prices (
              crop_name, market_name, district, state, min_price, max_price, modal_price,
              unit, source_type, source_name, market_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            benchmarks,
        )

    starter_docs = {
        "icar_soil_health_guidelines.txt": (
            "ICAR Soil Health & Nutrient Management Guidelines (India)\n"
            "Soil pH Classification:\n"
            "- Strongly Acidic: below 5.5. Apply agricultural lime based on buffer pH recommendation.\n"
            "- Moderately Acidic: 5.5 to 6.4. Suitable for paddy, ragi, groundnut, and potato.\n"
            "- Neutral (Optimal): 6.5 to 7.5. Ideal nutrient uptake range for most field crops.\n"
            "- Alkaline: 7.6 to 8.4. Add FYM, green manuring (dhaincha/sunhemp), and gypsum if confirmed.\n"
            "Available Nitrogen (N) in kg/ha: Low < 280, Medium 280-560, High > 560.\n"
            "Available Phosphorus (P) in kg/ha: Low < 10, Medium 10-25, High > 25.\n"
            "Available Potassium (K) in kg/ha: Low < 108, Medium 108-280, High > 280.\n"
            "Organic Carbon (%): Low < 0.50%, Medium 0.50-0.75%, High > 0.75%.\n"
            "Electrical Conductivity (dS/m): Normal < 1.0, Marginally Saline 1.0-2.0, Saline > 2.0."
        ),
        "integrated_pest_and_disease_handbook.txt": (
            "Integrated Pest & Disease Management (IPM) Reference for Indian Farmers\n"
            "Yellowing Leaves (Chlorosis):\n"
            "- Older leaves turning pale yellow often indicate Nitrogen deficiency or waterlogging.\n"
            "- Interveinal yellowing on younger leaves often indicates Iron or Zinc deficiency.\n"
            "- Scorched leaf margins often indicate Potassium deficiency or salt stress.\n"
            "Tomato Early & Late Blight:\n"
            "- Use raised beds, drip irrigation to keep foliage dry, staking, and crop rotation.\n"
            "- Remove heavily infected lower leaves early and consult local KVK before spraying fungicides.\n"
            "Maize Fall Armyworm (FAW):\n"
            "- Inspect central whorl weekly during first 30 days, install pheromone traps (4-5/acre), consider neem spray."
        ),
        "india_crop_calendar_and_water_guide.txt": (
            "Indian Agricultural Seasons & Irrigation Advisory Reference\n"
            "Kharif (June to October): Paddy, Ragi, Maize, Cotton, Soybean, Groundnut, Tur/Arhar.\n"
            "Rabi (October to March): Wheat, Chana, Mustard, Barley, Winter Onion, Potato.\n"
            "Zaid / Summer (March to June): Watermelon, Cucumber, Green Gram, Summer Groundnut.\n"
            "Smart Irrigation Rules:\n"
            "- Postpone irrigation when >= 5 mm rainfall is forecast within 24-48 hours.\n"
            "- Irrigate early morning or late evening when temperature exceeds 35 C.\n"
            "- Avoid foliar sprays when wind exceeds 15 km/h or before rain."
        ),
    }

    for fname, content in starter_docs.items():
        fpath = os.path.join(KNOWLEDGE_DIR, fname)
        if not os.path.exists(fpath):
            with open(fpath, "w", encoding="utf-8") as fh:
                fh.write(content)
