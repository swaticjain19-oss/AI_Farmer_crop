import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'database');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const KNOWLEDGE_DIR = path.resolve(process.cwd(), 'knowledge_base');

for (const dir of [DATA_DIR, UPLOADS_DIR, KNOWLEDGE_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const DB_PATH = path.join(DATA_DIR, 'crop_advisor.db');
export const db = new DatabaseSync(DB_PATH);

export function initDatabase(): void {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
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

    -- Auth sessions table (server-side verification)
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- One-time admin bootstrap / configuration
    CREATE TABLE IF NOT EXISTS admin_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Password reset requests (token hashed, admin/email flow)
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

    -- 5. crops (ICAR-aligned reference catalog)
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

    -- 9. uploaded_documents (RAG knowledge base)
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

    -- 11. market_prices (Verified admin/AGMARKNET records & GOI MSP reference)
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

    -- Admin observability: AI usage and failed queries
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
  `);

  seedReferenceData();
}

function seedReferenceData(): void {
  const cropCount = Number((db.prepare('SELECT COUNT(*) as count FROM crops').get() as { count: number }).count);
  if (cropCount === 0) {
    const insertCrop = db.prepare(`
      INSERT INTO crops (
        name, local_names, season, suitable_soils, ph_min, ph_max,
        temp_min, temp_max, rainfall_min_mm, rainfall_max_mm, duration_days,
        water_requirement, npk_ratio, key_states, guidance_summary, risk_notes,
        msp_inr_quintal, msp_season
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const crops = [
      ['Paddy (Rice)', 'Bhatta (KN), Dhan (HI), Vari (TE), Nel (TA)', 'Kharif', 'Alluvial, Clay Loam, Black', 5.5, 6.8, 22, 35, 1000, 2000, '115–145 days', 'High (1200–1500 mm)', '100:50:50 kg/ha', 'Karnataka, West Bengal, Punjab, Tamil Nadu, AP', 'Use System of Rice Intensification (SRI) or AWD irrigation to save water and improve tillering.', 'Susceptible to blast, brown plant hopper, and water stress at panicle initiation.', 2300, 'Kharif 2024-25 GOI MSP'],
      ['Ragi (Finger Millet)', 'Ragi (KN), Mandua (HI), Chodi (TE), Kezhvaragu (TA)', 'Kharif', 'Red Loamy, Sandy Loam', 5.0, 7.5, 18, 34, 500, 900, '95–120 days', 'Low (350–500 mm)', '50:40:25 kg/ha', 'Karnataka, Tamil Nadu, Uttarakhand, Maharashtra', 'Drought-resilient staple millet suited for rainfed red soils. Line sowing increases inter-cultivation ease.', 'Blast disease during humid flowering stages; avoid excessive nitrogen.', 4290, 'Kharif 2024-25 GOI MSP'],
      ['Wheat', 'Godhi (KN), Gehu (HI), Godhumalu (TE)', 'Rabi', 'Alluvial, Black, Loam', 6.0, 7.5, 10, 25, 300, 600, '110–130 days', 'Moderate (450–650 mm)', '120:60:40 kg/ha', 'Punjab, Haryana, UP, MP, Rajasthan', 'Critical irrigation at crown root initiation (21 days), flowering, and milk stage.', 'Terminal heat stress and yellow/brown rust in humid late winters.', 2425, 'Rabi 2025-26 GOI MSP'],
      ['Maize', 'Mekkejola (KN), Makka (HI), Mokkajonna (TE)', 'Kharif / Rabi', 'Loam, Red Loamy, Alluvial', 5.8, 7.2, 21, 32, 500, 1000, '90–110 days', 'Moderate (500–700 mm)', '120:60:40 kg/ha', 'Karnataka, MP, Bihar, Telangana, Maharashtra', 'Ensure proper drainage; maize cannot tolerate prolonged waterlogging at seedling stage.', 'Fall armyworm monitoring is essential in early vegetative whorl stage.', 2225, 'Kharif 2024-25 GOI MSP'],
      ['Tur / Red Gram (Arhar)', 'Togari (KN), Arhar (HI), Kandulu (TE), Thuvarai (TA)', 'Kharif', 'Black, Red Loamy, Alluvial', 6.0, 7.5, 20, 35, 600, 1000, '150–180 days', 'Low-Moderate (450–650 mm)', '25:50:25 kg/ha', 'Karnataka, Maharashtra, UP, Gujarat, MP', 'Nitrogen-fixing pulse ideal for intercropping with ragi, sorghum, or soybean.', 'Pod borer (Helicoverpa) and Fusarium wilt in poorly drained plots.', 7550, 'Kharif 2024-25 GOI MSP'],
      ['Cotton', 'Hatti (KN), Kapas (HI), Paththi (TE/TA)', 'Kharif', 'Black (Regur), Deep Loam', 6.0, 8.0, 21, 35, 600, 1100, '150–180 days', 'Moderate (600–850 mm)', '100:50:50 kg/ha', 'Gujarat, Maharashtra, Telangana, Karnataka, Punjab', 'Deep black soils hold moisture well. Follow pink bollworm pheromone trap monitoring.', 'Sucking pests, pink bollworm, and boll rot during heavy late rains.', 7121, 'Kharif 2024-25 GOI MSP (Medium Staple)'],
      ['Groundnut', 'Shenga (KN), Moongfali (HI), Verusenaga (TE)', 'Kharif / Summer', 'Sandy Loam, Red Loamy', 6.0, 7.0, 22, 32, 500, 900, '105–125 days', 'Low-Moderate (450–600 mm)', '25:50:75 kg/ha + Gypsum', 'Gujarat, Andhra Pradesh, Karnataka, Tamil Nadu', 'Apply gypsum at flowering/pegging stage (40–45 DAS) to improve pod filling.', 'Tikka leaf spot, collar rot, and moisture stress during pegging.', 6783, 'Kharif 2024-25 GOI MSP'],
      ['Soybean', 'Soyabean (HI/KN)', 'Kharif', 'Black, Clay Loam', 6.0, 7.0, 20, 32, 600, 1000, '90–105 days', 'Moderate (450–650 mm)', '30:60:40 kg/ha', 'MP, Maharashtra, Rajasthan, Karnataka', 'Treat seeds with Rhizobium and Trichoderma before sowing for root nodulation.', 'Yellow mosaic virus (whitefly vector) and pod shattering if harvest is delayed.', 4892, 'Kharif 2024-25 GOI MSP'],
      ['Tomato', 'Tomato (EN/KN/HI)', 'All Season', 'Sandy Loam, Red Loamy, Loam', 6.0, 7.0, 18, 30, 400, 800, '75–110 days (first pick)', 'Moderate (Drip ideal)', '120:80:80 kg/ha + Micronutrients', 'Karnataka, AP, MP, Maharashtra, Gujarat', 'Raised beds with mulching and drip irrigation sharply cut foliar disease and water loss.', 'Early/late blight, bacterial wilt, leaf curl virus, and price volatility.', null, 'Horticultural (Market Driven)'],
      ['Onion', 'Eerulli (KN), Pyaaz (HI), Ullipaya (TE)', 'Kharif / Rabi', 'Loam, Sandy Loam, Silt Loam', 6.0, 7.2, 15, 28, 350, 750, '100–130 days', 'Moderate (Light frequent)', '100:50:50 kg/ha + Sulphur', 'Maharashtra, Karnataka, MP, Gujarat, Bihar', 'Avoid excess nitrogen late in the season to improve bulb curing and storage life.', 'Purple blotch, thrips, and basal rot from standing water.', null, 'Horticultural (Market Driven)'],
      ['Chana (Chickpea)', 'Kadale (KN), Chana (HI), Senagalu (TE)', 'Rabi', 'Black, Clay Loam, Loam', 6.0, 7.5, 12, 26, 250, 450, '95–115 days', 'Low (250–350 mm)', '20:40:20 kg/ha', 'MP, Maharashtra, Rajasthan, Karnataka, UP', 'Conserves residual monsoon moisture effectively. Nipping at 30–35 DAS encourages branching.', 'Fusarium wilt, pod borer, and frost damage during flowering.', 5650, 'Rabi 2025-26 GOI MSP'],
      ['Sugarcane', 'Kabbu (KN), Ganna (HI), Cheruku (TE)', 'Annual', 'Deep Loam, Black, Alluvial', 6.5, 7.8, 22, 36, 1100, 1800, '300–360 days', 'High (Drip recommended)', '250:100:120 kg/ha', 'UP, Maharashtra, Karnataka, Tamil Nadu', 'Trash mulching and paired-row drip irrigation conserve 35–45% irrigation water.', 'Red rot, early shoot borer, and white grub.', null, 'FRP Governed (GOI)'],
    ];

    for (const row of crops) {
      insertCrop.run(...row);
    }
  }

  const schemeCount = Number((db.prepare('SELECT COUNT(*) as count FROM government_schemes').get() as { count: number }).count);
  if (schemeCount === 0) {
    const insertScheme = db.prepare(`
      INSERT INTO government_schemes (
        title, short_code, category, summary, eligibility, benefits,
        application_info, deadline_note, official_url, state_scope, last_updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const schemes = [
      [
        'Pradhan Mantri Kisan Samman Nidhi',
        'PM-KISAN',
        'Direct Income Support',
        'Central sector income support scheme providing financial assistance to landholding farmer families across India.',
        'Landholding farmer families with cultivable land recorded in state land records, subject to standard exclusion criteria (income-tax payers, institutional landholders).',
        'Rs. 6,000 per year transferred directly into Aadhaar-linked bank accounts in three equal installments of Rs. 2,000.',
        'Register online through the PM-KISAN portal, nearest Common Service Centre (CSC), or state nodal agriculture officer with Aadhaar, land khata/RTC records, and bank passbook. Complete e-KYC regularly.',
        'Open year-round (e-KYC required before each installment)',
        'https://pmkisan.gov.in',
        'All India',
        '2025-02-01',
      ],
      [
        'Pradhan Mantri Fasal Bima Yojana',
        'PMFBY',
        'Crop Insurance',
        'Yield-based crop insurance shielding farmers against non-preventable natural risks from pre-sowing to post-harvest losses.',
        'All farmers including sharecroppers and tenant farmers growing notified crops in notified insurance units.',
        'Maximum farmer premium capped at 2% for Kharif crops, 1.5% for Rabi crops, and 5% for annual commercial/horticultural crops; remaining premium is subsidized by Central and State governments.',
        'Apply via bank branch (for KCC/loanee farmers), PMFBY portal, CSC, or Crop Insurance App within seasonal cut-off dates.',
        'Seasonal cut-off (typically 31 July Kharif / 31 Dec Rabi)',
        'https://pmfby.gov.in',
        'All India',
        '2025-01-20',
      ],
      [
        'Soil Health Card Scheme',
        'SHC',
        'Soil Management',
        'Provides farmers with field-specific soil nutrient status reports covering 12 parameters along with balanced fertilizer recommendations.',
        'All farmers across India can submit soil samples from their holdings through state agriculture departments or KVKs.',
        'Free/subsidized soil testing (N, P, K, S, Zn, Fe, Cu, Mn, Bo, pH, EC, OC) and crop-wise nutrient dosage advisory.',
        'Contact the local Agriculture Officer, Raitha Samparka Kendra (RSK), or Krishi Vigyan Kendra (KVK) to schedule sampling or view existing cards online.',
        'Continuous testing cycles',
        'https://soilhealth.dac.gov.in',
        'All India',
        '2025-01-15',
      ],
      [
        'Kisan Credit Card',
        'KCC',
        'Agricultural Credit',
        'Offers timely, affordable short-term credit to farmers for seeds, fertilizers, labor, post-harvest expenses, and allied activities.',
        'Individual/joint owner cultivators, tenant farmers, oral lessees, sharecroppers, and SHGs/JLGs involved in farming, dairy, or fisheries.',
        'Subsidized interest rates with prompt repayment incentive bringing effective interest down to ~4% per annum up to eligible short-term limits.',
        'Apply at any commercial bank, Regional Rural Bank (RRB), cooperative bank, or via the PM-KISAN KCC portal with ID, address, and land details.',
        'Open year-round',
        'https://www.myscheme.gov.in/schemes/kcc',
        'All India',
        '2025-01-10',
      ],
      [
        'Pradhan Mantri Krishi Sinchayee Yojana — Per Drop More Crop',
        'PMKSY-PDMC',
        'Irrigation Subsidy',
        'Promotes precision micro-irrigation (drip and sprinkler systems) to increase water use efficiency at the farm level.',
        'Farmers with valid land records and assured water source; higher subsidy slabs apply to small and marginal farmers.',
        'Financial assistance typically covering up to 55% of unit cost for small/marginal farmers and up to 45% for other farmers (higher in select states).',
        'Register through your State Horticulture/Agriculture Mission portal (e.g., FRUITS portal in Karnataka) before purchasing micro-irrigation hardware.',
        'Open subject to annual district budget allocation',
        'https://pmksy.gov.in',
        'All India',
        '2025-01-18',
      ],
      [
        'National Agriculture Market',
        'e-NAM',
        'Market Access',
        'Pan-India electronic trading portal networking APMC mandis to create a unified national market for agricultural commodities.',
        'Farmers, FPOs, licensed traders, and commission agents registered with participating APMC mandis.',
        'Transparent online auction discovery, quality assaying support, and direct digital settlement to farmer bank accounts.',
        'Register free on the e-NAM portal or mobile app using Aadhaar, bank account passbook, and local APMC registration details.',
        'Open year-round',
        'https://www.enam.gov.in',
        'All India',
        '2025-01-25',
      ],
    ];

    for (const row of schemes) {
      insertScheme.run(...row);
    }
  }

  const eventCount = Number((db.prepare('SELECT COUNT(*) as count FROM agriculture_events').get() as { count: number }).count);
  if (eventCount === 0) {
    const insertEvent = db.prepare(`
      INSERT INTO agriculture_events (
        title, event_type, organizer, location, state, event_date,
        description, registration_url, last_updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const events = [
      [
        'Kharif Precision Sowing & Integrated Pest Management Training',
        'KVK Training',
        'Krishi Vigyan Kendra (KVK)',
        'Bengaluru Rural & District KVK Centers',
        'Karnataka',
        '2027-01-18',
        'Practical field workshop covering seed treatment with Trichoderma, fall armyworm pheromone traps in maize, and line sowing for finger millet.',
        'https://kvk.icar.gov.in',
        '2026-12-20',
      ],
      [
        'Soil Health Sampling & Organic Composting Clinic',
        'Workshop',
        'ICAR — Indian Institute of Soil Science & State Extension',
        'Nearest District Soil Testing Laboratory',
        'All India',
        '2027-01-24',
        'Hands-on demonstration on zig-zag composite soil sampling, reading Soil Health Card NPK values, and preparing vermicompost.',
        'https://soilhealth.dac.gov.in',
        '2026-12-18',
      ],
      [
        'National Millets & Climate-Resilient Agriculture Exhibition',
        'Exhibition',
        'Department of Agriculture & Farmers Welfare',
        'State Agri Campus Exhibition Grounds',
        'Karnataka',
        '2027-02-05',
        'Showcase of drought-tolerant millet cultivars, solar irrigation pumps, FPO value-addition machinery, and direct seed distribution counters.',
        'https://agricoop.nic.in',
        '2026-12-22',
      ],
      [
        'Drip Irrigation & Protected Cultivation Seminar',
        'Seminar',
        'National Horticulture Board / State Horticulture Dept',
        'District Horticulture Training Centre',
        'Maharashtra',
        '2027-02-14',
        'Guidance on fertigation schedules for tomato and onion, polyhouse subsidies under MIDH, and post-harvest cold-chain linkages.',
        'https://nhb.gov.in',
        '2026-12-15',
      ],
      [
        'Rabi Harvest Grading, Storage & e-NAM Onboarding Camp',
        'Training Programme',
        'APMC Mandi Extension Cell',
        'District APMC Yard',
        'Punjab',
        '2027-03-02',
        'Helpdesk assisting farmers and FPOs with moisture grading, safe hermetic grain storage, and e-NAM direct auction registration.',
        'https://www.enam.gov.in',
        '2026-12-21',
      ],
    ];

    for (const row of events) {
      insertEvent.run(...row);
    }
  }

  // Seed GOI Minimum Support Price (MSP) reference benchmarks — explicitly labeled as official benchmarks, NOT live mandi rates.
  const priceCount = Number((db.prepare('SELECT COUNT(*) as count FROM market_prices').get() as { count: number }).count);
  if (priceCount === 0) {
    const insertPrice = db.prepare(`
      INSERT INTO market_prices (
        crop_name, market_name, district, state, min_price, max_price, modal_price,
        unit, source_type, source_name, market_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const benchmarks = [
      ['Paddy (Common)', 'GOI MSP Benchmark', 'All India', 'National', 2300, 2320, 2300, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2024-25)', '2024-10-01'],
      ['Ragi (Finger Millet)', 'GOI MSP Benchmark', 'All India', 'National', 4290, 4290, 4290, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2024-25)', '2024-10-01'],
      ['Maize', 'GOI MSP Benchmark', 'All India', 'National', 2225, 2225, 2225, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2024-25)', '2024-10-01'],
      ['Tur / Arhar (Red Gram)', 'GOI MSP Benchmark', 'All India', 'National', 7550, 7550, 7550, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2024-25)', '2024-10-01'],
      ['Groundnut', 'GOI MSP Benchmark', 'All India', 'National', 6783, 6783, 6783, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2024-25)', '2024-10-01'],
      ['Soybean (Yellow)', 'GOI MSP Benchmark', 'All India', 'National', 4892, 4892, 4892, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2024-25)', '2024-10-01'],
      ['Cotton (Medium Staple)', 'GOI MSP Benchmark', 'All India', 'National', 7121, 7521, 7121, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2024-25)', '2024-10-01'],
      ['Wheat', 'GOI MSP Benchmark', 'All India', 'National', 2425, 2425, 2425, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2025-26)', '2025-04-01'],
      ['Chana (Gram)', 'GOI MSP Benchmark', 'All India', 'National', 5650, 5650, 5650, 'Rs/Quintal', 'GOI MSP Benchmark', 'CACP / Ministry of Agriculture (2025-26)', '2025-04-01'],
    ];

    for (const row of benchmarks) {
      insertPrice.run(...row);
    }
  }

  // Write starter agricultural reference handbook files into knowledge_base/ for automatic RAG sync
  const starterDocs = [
    {
      filename: 'icar_soil_health_guidelines.txt',
      content: `ICAR Soil Health & Nutrient Management Guidelines (India)
Soil pH Classification:
- Strongly Acidic: below 5.5. Apply agricultural lime based on buffer pH recommendation; improves phosphorus availability and root growth.
- Moderately Acidic: 5.5 to 6.4. Suitable for paddy, ragi, groundnut, and potato. Consider dolomite/lime if below 5.8.
- Neutral (Optimal): 6.5 to 7.5. Ideal nutrient uptake range for most field and horticultural crops.
- Alkaline / Slightly Sodic: 7.6 to 8.4. Incorporate farmyard manure (FYM), green manuring (dhaincha/sunhemp), and gypsum where sodicity is confirmed.
- Strongly Alkaline: above 8.4. Requires soil amendment with gypsum, organic matter, and leaching with good-quality irrigation water.

Available Nitrogen (N) in kg/ha:
- Low: below 280 kg/ha. Split-apply urea or neem-coated urea with basal and top-dressing stages; adopt green manure legumes.
- Medium: 280 to 560 kg/ha. Apply recommended balanced dose with organic compost.
- High: above 560 kg/ha. Reduce synthetic nitrogen by 20-25% to avoid lodging and pest buildup.

Available Phosphorus (P2O5) in kg/ha:
- Low: below 10 kg/ha. Apply DAP or SSP as basal dose near root zone; use PSB (Phosphate Solubilizing Bacteria).
- Medium: 10 to 25 kg/ha. Maintain balanced basal phosphorus.
- High: above 25 kg/ha. Apply maintenance dose only.

Available Potassium (K2O) in kg/ha:
- Low: below 108 kg/ha. Supplement with MOP (Muriate of Potash) to boost drought tolerance and fruit quality.
- Medium: 108 to 280 kg/ha. Standard recommended application.
- High: above 280 kg/ha. Reduce potassic fertilizer application.

Organic Carbon (OC %):
- Low: below 0.50%. Add 5-10 tonnes/ha FYM, compost, biochar, or incorporate crop residue.
- Medium: 0.50% to 0.75%. Continue seasonal organic matter addition.
- High: above 0.75%. Healthy biological activity.

Electrical Conductivity (EC dS/m):
- Normal: below 1.0 dS/m. Safe for all crops.
- Marginally Saline: 1.0 to 2.0 dS/m. Sensitive seedlings may show slight stress; ensure good drainage.
- Saline: above 2.0 dS/m. Prefer salt-tolerant varieties and avoid over-evaporation by mulching.

Always validate fertilizer dosage with your nearest Krishi Vigyan Kendra (KVK) or Raitha Samparka Kendra.`,
    },
    {
      filename: 'integrated_pest_and_disease_handbook.txt',
      content: `Integrated Pest & Disease Management (IPM) Reference for Indian Farmers
Yellowing Leaves (Chlorosis) Diagnosis Checklist:
- Lower/older leaves turning uniformly pale yellow: often Nitrogen deficiency or waterlogging.
- Interveinal yellowing on younger leaves: often Iron or Zinc deficiency, especially in alkaline/calcareous soils.
- Leaf margins scorching yellow-brown: often Potassium deficiency or salt stress.
- Irregular mosaic yellowing with stunted leaves: check for viral vectors such as whiteflies, aphids, or thrips.

Tomato Early & Late Blight Management:
- Symptoms: concentric dark brown target-board spots on older leaves (early blight) or water-soaked greyish lesions in cool wet weather (late blight).
- Prevention: use raised beds, wider spacing, drip irrigation (keep foliage dry), stake plants, and rotate with non-solanaceous crops.
- Action: remove heavily infected lower leaves early; consult local extension officer before applying recommended protectant fungicides such as Mancozeb or copper-based formulations.

Maize Fall Armyworm (FAW):
- Inspect central whorl weekly during first 30 days after emergence for sawdust-like frass and window-pane feeding holes.
- Install pheromone traps (4-5/acre) at sowing, release Trichogramma egg parasitoids where available, and apply neem-based (Azadirachtin) spray in early instars.

Rice Blast & Brown Plant Hopper (BPH):
- Avoid excessive nitrogen application and maintain alternate wetting and drying (AWD) to reduce canopy humidity.
- Leave 30 cm alleyways every 2-3 meters in paddy fields for aeration and spray coverage against BPH.

General Safety Notice:
- Always read pesticide labels carefully, wear gloves and a mask during spraying, avoid spraying during midday heat or strong wind, and follow pre-harvest waiting periods.`,
    },
    {
      filename: 'india_crop_calendar_and_water_guide.txt',
      content: `Indian Agricultural Seasons & Irrigation Advisory Reference
Major Cropping Seasons:
1. Kharif (Monsoon Season: June to October)
- Major crops: Paddy, Ragi (Finger Millet), Maize, Cotton, Soybean, Groundnut, Tur/Arhar (Red Gram), Bajra, Jowar.
- Sowing begins with onset of southwest monsoon rains.

2. Rabi (Winter Season: October to March)
- Major crops: Wheat, Chana (Chickpea), Mustard, Barley, Rabi Sorghum, Winter Onion, Potato.
- Relies on residual soil moisture and timely supplemental irrigation.

3. Zaid (Summer Season: March to June)
- Major crops: Watermelon, Muskmelon, Cucumber, Green Gram (Moong), Black Gram, Summer Groundnut, Fodder crops.
- Requires assured irrigation and heat-tolerant varieties.

Smart Irrigation & Weather Rules:
- If measurable rainfall (>= 5 mm) is forecast within 24-48 hours, postpone scheduled flood/drip irrigation to prevent waterlogging and save pumping energy.
- When afternoon temperature exceeds 35 C, schedule irrigation in early morning or late evening to cut evaporation loss.
- Do not spray foliar fertilizers or crop-protection liquids when wind speed exceeds 15 km/h or immediately before rain.
- Under strong wind advisories (> 25 km/h), stake tall horticultural crops (tomato, banana, papaya) and check shade-net anchors.`,
    },
  ];

  for (const doc of starterDocs) {
    const filePath = path.join(KNOWLEDGE_DIR, doc.filename);
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, doc.content, 'utf8');
    }
  }
}
