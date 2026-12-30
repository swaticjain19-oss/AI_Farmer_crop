import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase, UPLOADS_DIR, KNOWLEDGE_DIR } from './server/db.ts';
import {
  attachAuth,
  requireAuth,
  requireAdmin,
  hashPassword,
  verifyPassword,
  hashToken,
  createSession,
  deleteSession,
  setSessionCookie,
  clearSessionCookie,
  getAdminSetupState,
  type AuthedRequest,
} from './server/auth.ts';
import { fetchLiveWeather } from './server/weather.ts';
import { queryMarketPrices } from './server/market.ts';
import { evaluateSoilHealth } from './server/soil.ts';
import { indexDocument, extractDocumentText, syncKnowledgeBaseFolder, searchKnowledgeBase } from './server/rag.ts';
import {
  runAdvisorChat,
  analyzeCropImage,
  generateCropRecommendations,
  generateSoilAdvisoryText,
} from './server/ai.ts';

// Initialize SQLite database & seed reference catalogs
initDatabase();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));
app.use(express.urlencoded({ extended: true, limit: '6mb' }));
app.use(attachAuth);

// Safe multer storage strictly confined to UPLOADS_DIR
const safeStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
    const id = crypto.randomBytes(12).toString('hex');
    cb(null, `${Date.now()}-${id}${ext}`);
  },
});

const imageUpload = multer({
  storage: safeStorage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/jpg']);
    if (allowed.has(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPG, PNG, or WebP images are permitted.'));
  },
});

const docUpload = multer({
  storage: safeStorage,
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = new Set(['.pdf', '.docx', '.txt', '.csv', '.md']);
    if (allowed.has(ext)) cb(null, true);
    else cb(new Error('Only PDF, DOCX, TXT, or CSV documents are permitted.'));
  },
});

function safeUnlinkUpload(filename: string): void {
  const resolved = path.resolve(UPLOADS_DIR, path.basename(filename));
  if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
}

// Serve uploaded images safely with path confinement & ownership check
app.get('/api/uploads/:filename', requireAuth, (req: AuthedRequest, res) => {
  const safeName = path.basename(String(req.params.filename || ''));
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  if (req.user!.role !== 'admin') {
    const ownsDisease = db
      .prepare('SELECT id FROM disease_reports WHERE user_id = ? AND image_filename = ?')
      .get(req.user!.id, safeName);
    const ownsSoil = db
      .prepare('SELECT id FROM soil_tests WHERE user_id = ? AND report_filename = ?')
      .get(req.user!.id, safeName);
    if (!ownsDisease && !ownsSoil) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  }
  res.sendFile(resolved);
});

// ======================== AUTH & PROFILE ========================

app.get('/api/auth/admin-status', (_req, res) => {
  res.json(getAdminSetupState());
});

app.get('/api/auth/me', (req: AuthedRequest, res) => {
  if (!req.user) {
    res.json({ authenticated: false, user: null, profile: null });
    return;
  }
  const profile = db.prepare('SELECT * FROM farmer_profiles WHERE user_id = ?').get(req.user.id) || null;
  res.json({ authenticated: true, user: req.user, profile });
});

app.post('/api/auth/register', (req, res) => {
  const schema = z.object({
    email: z.string().email().max(180),
    password: z.string().min(6).max(128),
    full_name: z.string().min(2).max(120),
    mobile_number: z.string().max(24).optional().default(''),
    state: z.string().max(80).optional().default('Karnataka'),
    district: z.string().max(80).optional().default('Bengaluru Rural'),
    village: z.string().max(120).optional().default(''),
    preferred_language: z.string().max(40).optional().default('English'),
    land_area_acres: z.coerce.number().min(0).max(5000).optional().default(0),
    soil_type: z.string().max(60).optional().default('Red Loamy'),
    irrigation_availability: z.string().max(60).optional().default('Borewell'),
    main_crops: z.string().max(240).optional().default(''),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please check your registration details (valid email and password of at least 6 characters).' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = hashPassword(parsed.data.password);
  const insertUser = db.prepare('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)').run(email, passwordHash, 'farmer');
  const userId = Number(insertUser.lastInsertRowid);

  db.prepare(
    `INSERT INTO farmer_profiles (
      user_id, full_name, mobile_number, state, district, village,
      preferred_language, land_area_acres, soil_type, irrigation_availability, main_crops
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    parsed.data.full_name.trim(),
    parsed.data.mobile_number.trim(),
    parsed.data.state.trim(),
    parsed.data.district.trim(),
    parsed.data.village.trim(),
    parsed.data.preferred_language.trim(),
    parsed.data.land_area_acres,
    parsed.data.soil_type.trim(),
    parsed.data.irrigation_availability.trim(),
    parsed.data.main_crops.trim()
  );

  db.prepare(
    `INSERT INTO notifications (user_id, category, title, message, severity)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    userId,
    'Welcome',
    'Welcome to KisanMitra',
    'Start by adding your farm plots, checking live weather advisories, or asking the AI advisor a question in your preferred language.',
    'success'
  );

  const token = createSession(userId);
  setSessionCookie(res, token);
  const profile = db.prepare('SELECT * FROM farmer_profiles WHERE user_id = ?').get(userId);
  res.status(201).json({
    token,
    user: { id: userId, email, role: 'farmer', is_active: 1, full_name: parsed.data.full_name.trim(), preferred_language: parsed.data.preferred_language },
    profile,
  });
});

app.post('/api/auth/login', (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const userRow = db.prepare('SELECT id, email, password_hash, role, is_active FROM users WHERE email = ?').get(email) as
    | { id: number; email: string; password_hash: string; role: 'farmer' | 'admin'; is_active: number }
    | undefined;

  if (!userRow || !verifyPassword(parsed.data.password, userRow.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (!userRow.is_active) {
    res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
    return;
  }

  const token = createSession(Number(userRow.id));
  setSessionCookie(res, token);
  const profile = db.prepare('SELECT * FROM farmer_profiles WHERE user_id = ?').get(userRow.id) as Record<string, unknown> | undefined;

  res.json({
    token,
    user: {
      id: Number(userRow.id),
      email: userRow.email,
      role: userRow.role,
      is_active: Number(userRow.is_active),
      full_name: String(profile?.full_name || ''),
      preferred_language: String(profile?.preferred_language || 'English'),
    },
    profile: profile || null,
  });
});

// One-time admin claim route when ADMIN_PASSCODE env var is unset and no admin exists yet
app.post('/api/auth/admin-claim', (req, res) => {
  const state = getAdminSetupState();
  if (!state.needsInitialClaim) {
    res.status(403).json({ error: 'Initial admin setup has already been completed or ADMIN_PASSCODE is configured.' });
    return;
  }
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(8).max(128),
    full_name: z.string().min(2).max(100).optional().default('System Administrator'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid email and an admin password of at least 8 characters.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) {
    res.status(409).json({ error: 'That email is already registered as a user.' });
    return;
  }

  const insert = db
    .prepare('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)')
    .run(email, hashPassword(parsed.data.password), 'admin');
  const adminId = Number(insert.lastInsertRowid);
  db.prepare(
    `INSERT INTO farmer_profiles (user_id, full_name, preferred_language, state, district)
     VALUES (?, ?, 'English', 'All India', 'HQ')`
  ).run(adminId, parsed.data.full_name);

  const token = createSession(adminId);
  setSessionCookie(res, token);
  res.status(201).json({
    token,
    user: { id: adminId, email, role: 'admin', is_active: 1, full_name: parsed.data.full_name, preferred_language: 'English' },
  });
});

// Admin passcode login when process.env.ADMIN_PASSCODE is configured
app.post('/api/auth/admin-passcode-login', (req, res) => {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (!envPass) {
    res.status(400).json({ error: 'ADMIN_PASSCODE is not set on this server.' });
    return;
  }
  const provided = String(req.body?.passcode || '');
  const a = Buffer.from(provided);
  const b = Buffer.from(envPass);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'Incorrect administrator passcode.' });
    return;
  }

  let admin = db.prepare("SELECT id, email, role, is_active FROM users WHERE role = 'admin' LIMIT 1").get() as
    | { id: number; email: string; role: 'admin'; is_active: number }
    | undefined;
  if (!admin) {
    const ins = db
      .prepare('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)')
      .run('admin@kisanmitra.local', hashPassword(crypto.randomBytes(24).toString('hex')), 'admin');
    const adminId = Number(ins.lastInsertRowid);
    db.prepare("INSERT INTO farmer_profiles (user_id, full_name) VALUES (?, 'Administrator')").run(adminId);
    admin = { id: adminId, email: 'admin@kisanmitra.local', role: 'admin', is_active: 1 };
  }
  const token = createSession(Number(admin.id));
  setSessionCookie(res, token);
  res.json({
    token,
    user: { id: Number(admin.id), email: admin.email, role: 'admin', is_active: 1, full_name: 'Administrator', preferred_language: 'English' },
  });
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  if (req.sessionTokenHash) deleteSession(req.sessionTokenHash);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) {
    res.status(400).json({ error: 'Please enter your registered email address.' });
    return;
  }
  const userRow = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (userRow) {
    const resetToken = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)').run(
      userRow.id,
      hashToken(resetToken),
      expiresAt
    );
  }
  res.json({
    message:
      'If that email is registered, a reset request has been logged. Because outbound email SMTP is not configured in this environment, contact your administrator to issue a reset link or update your account.',
  });
});

app.get('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const profile = db.prepare('SELECT * FROM farmer_profiles WHERE user_id = ?').get(req.user!.id);
  res.json({ user: req.user, profile });
});

app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    full_name: z.string().min(2).max(120),
    mobile_number: z.string().max(24).default(''),
    state: z.string().max(80).default('Karnataka'),
    district: z.string().max(80).default(''),
    village: z.string().max(120).default(''),
    preferred_language: z.string().max(40).default('English'),
    land_area_acres: z.coerce.number().min(0).max(5000).default(0),
    soil_type: z.string().max(60).default('Red Loamy'),
    irrigation_availability: z.string().max(60).default('Borewell'),
    main_crops: z.string().max(240).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details.' });
    return;
  }
  const d = parsed.data;
  db.prepare(
    `UPDATE farmer_profiles
     SET full_name = ?, mobile_number = ?, state = ?, district = ?, village = ?,
         preferred_language = ?, land_area_acres = ?, soil_type = ?, irrigation_availability = ?,
         main_crops = ?, updated_at = datetime('now')
     WHERE user_id = ?`
  ).run(
    d.full_name,
    d.mobile_number,
    d.state,
    d.district,
    d.village,
    d.preferred_language,
    d.land_area_acres,
    d.soil_type,
    d.irrigation_availability,
    d.main_crops,
    req.user!.id
  );
  const updated = db.prepare('SELECT * FROM farmer_profiles WHERE user_id = ?').get(req.user!.id);
  res.json({ profile: updated });
});

// ======================== DASHBOARD OVERVIEW ========================

app.get('/api/dashboard', async (req: AuthedRequest, res) => {
  const userId = req.user?.id ?? null;
  const profile = userId ? (db.prepare('SELECT * FROM farmer_profiles WHERE user_id = ?').get(userId) as Record<string, unknown> | undefined) : null;
  const farms = userId ? db.prepare('SELECT * FROM farms WHERE user_id = ? ORDER BY updated_at DESC LIMIT 4').all(userId) : [];
  const latestSoil = userId ? db.prepare('SELECT * FROM soil_tests WHERE user_id = ? ORDER BY tested_at DESC LIMIT 1').get(userId) : null;
  const recentChats = userId
    ? db
        .prepare(
          `SELECT s.id, s.title, s.language, s.updated_at,
                  (SELECT content FROM chat_messages m WHERE m.session_id = s.id ORDER BY m.id DESC LIMIT 1) as last_message
           FROM chat_sessions s WHERE s.user_id = ? ORDER BY s.updated_at DESC LIMIT 4`
        )
        .all(userId)
    : [];
  const recentRecs = userId
    ? db.prepare('SELECT * FROM crop_recommendations WHERE user_id = ? ORDER BY created_at DESC LIMIT 2').all(userId)
    : [];
  const notifications = userId
    ? db.prepare('SELECT * FROM notifications WHERE user_id = ? OR user_id IS NULL ORDER BY created_at DESC LIMIT 5').all(userId)
    : db.prepare('SELECT * FROM notifications WHERE user_id IS NULL ORDER BY created_at DESC LIMIT 3').all();
  const docCount = Number((db.prepare('SELECT COUNT(*) as c FROM uploaded_documents').get() as { c: number }).c);
  const schemeCount = Number((db.prepare('SELECT COUNT(*) as c FROM government_schemes').get() as { c: number }).c);
  const eventCount = Number((db.prepare('SELECT COUNT(*) as c FROM agriculture_events').get() as { c: number }).c);

  const weatherLocation = String(req.query.location || profile?.district || profile?.state || 'Bengaluru');
  let latestWeather = db
    .prepare('SELECT * FROM weather_records WHERE LOWER(location_query) = ? ORDER BY fetched_at DESC LIMIT 1')
    .get(weatherLocation.toLowerCase()) as Record<string, unknown> | undefined;

  res.json({
    profile,
    farms,
    latestSoil,
    recentChats,
    recentRecs,
    notifications,
    weatherSummary: latestWeather
      ? {
          resolvedName: latestWeather.resolved_name,
          temperatureC: latestWeather.temperature_c,
          humidityPct: latestWeather.humidity_pct,
          rainfallMm: latestWeather.rainfall_mm,
          windSpeedKmh: latestWeather.wind_speed_kmh,
          condition: latestWeather.condition_text,
          fetchedAt: latestWeather.fetched_at,
          provider: latestWeather.provider,
          advisories: JSON.parse(String(latestWeather.advisories_json || '[]')),
        }
      : null,
    counts: {
      documents: docCount,
      schemes: schemeCount,
      events: eventCount,
      farms: farms.length,
    },
  });
});

// ======================== WEATHER ADVISORY ========================

app.get('/api/weather', async (req: AuthedRequest, res) => {
  try {
    let loc = String(req.query.location || '').trim();
    if (!loc && req.user) {
      const p = db.prepare('SELECT district, state FROM farmer_profiles WHERE user_id = ?').get(req.user.id) as
        | { district?: string; state?: string }
        | undefined;
      loc = p?.district || p?.state || 'Bengaluru';
    }
    if (!loc) loc = 'Bengaluru';
    const data = await fetchLiveWeather(loc, req.user?.id ?? null);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to fetch live weather data.' });
  }
});

// ======================== MARKET PRICES ========================

app.get('/api/market-prices', async (req, res) => {
  const data = await queryMarketPrices({
    crop: String(req.query.crop || ''),
    state: String(req.query.state || ''),
    district: String(req.query.district || ''),
  });
  res.json(data);
});

// ======================== PUBLIC REFERENCE CATALOGS ========================

app.get('/api/crops', (req, res) => {
  const season = String(req.query.season || '').trim().toLowerCase();
  const rows = season
    ? db.prepare('SELECT * FROM crops WHERE LOWER(season) LIKE ? ORDER BY name ASC').all(`%${season}%`)
    : db.prepare('SELECT * FROM crops ORDER BY name ASC').all();
  res.json({ crops: rows });
});

app.get('/api/schemes', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = q
    ? db
        .prepare(
          `SELECT * FROM government_schemes
           WHERE LOWER(title) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(short_code) LIKE ? OR LOWER(category) LIKE ?
           ORDER BY last_updated DESC`
        )
        .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
    : db.prepare('SELECT * FROM government_schemes ORDER BY last_updated DESC').all();
  res.json({ schemes: rows });
});

app.get('/api/events', (req, res) => {
  const state = String(req.query.state || '').trim().toLowerCase();
  const rows = state
    ? db
        .prepare("SELECT * FROM agriculture_events WHERE LOWER(state) LIKE ? OR state = 'All India' ORDER BY event_date ASC")
        .all(`%${state}%`)
    : db.prepare('SELECT * FROM agriculture_events ORDER BY event_date ASC').all();
  res.json({ events: rows });
});

app.get('/api/knowledge/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const docs = db
    .prepare('SELECT id, title, category, filename, file_type, source_label, chunk_count, updated_at FROM uploaded_documents ORDER BY updated_at DESC')
    .all();
  const results = q ? await searchKnowledgeBase(q, 5) : [];
  res.json({ documents: docs, results });
});

// ======================== MULTILINGUAL CHATBOT ========================

app.get('/api/chat/sessions', requireAuth, (req: AuthedRequest, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = q
    ? db
        .prepare(
          `SELECT DISTINCT s.id, s.title, s.language, s.created_at, s.updated_at,
                  (SELECT content FROM chat_messages m WHERE m.session_id = s.id ORDER BY m.id DESC LIMIT 1) as last_message
           FROM chat_sessions s
           LEFT JOIN chat_messages msg ON msg.session_id = s.id
           WHERE s.user_id = ? AND (LOWER(s.title) LIKE ? OR LOWER(msg.content) LIKE ?)
           ORDER BY s.updated_at DESC`
        )
        .all(req.user!.id, `%${q}%`, `%${q}%`)
    : db
        .prepare(
          `SELECT s.id, s.title, s.language, s.created_at, s.updated_at,
                  (SELECT content FROM chat_messages m WHERE m.session_id = s.id ORDER BY m.id DESC LIMIT 1) as last_message
           FROM chat_sessions s WHERE s.user_id = ? ORDER BY s.updated_at DESC`
        )
        .all(req.user!.id);
  res.json({ sessions: rows });
});

app.post('/api/chat/sessions', requireAuth, (req: AuthedRequest, res) => {
  const title = String(req.body?.title || 'New Conversation').slice(0, 80);
  const language = String(req.body?.language || req.user!.preferred_language || 'Auto').slice(0, 40);
  const ins = db
    .prepare('INSERT INTO chat_sessions (user_id, title, language) VALUES (?, ?, ?)')
    .run(req.user!.id, title, language);
  const session = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(Number(ins.lastInsertRowid));
  res.status(201).json({ session });
});

app.delete('/api/chat/sessions/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM chat_sessions WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/chat/sessions/:id/messages', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const session = db.prepare('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?').get(id, req.user!.id);
  if (!session) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = db
    .prepare('SELECT * FROM chat_messages WHERE session_id = ? AND user_id = ? ORDER BY id ASC')
    .all(id, req.user!.id)
    .map((m) => ({
      ...m,
      related_docs: JSON.parse(String(m.related_docs_json || '[]')),
      function_calls: JSON.parse(String(m.function_calls_json || '[]')),
    }));
  res.json({ session, messages });
});

app.post('/api/chat/sessions/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
  const sessionId = Number(req.params.id);
  const session = db
    .prepare('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, req.user!.id) as { id: number; title: string } | undefined;

  if (!session) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const content = String(req.body?.message || '').trim();
  const preferredLanguage = String(req.body?.language || req.user!.preferred_language || 'Auto');
  if (!content) {
    res.status(400).json({ error: 'Please enter a question.' });
    return;
  }

  try {
    const turn = await runAdvisorChat({
      userId: req.user!.id,
      sessionId,
      userMessage: content,
      preferredLanguage,
    });

    db.prepare(
      `INSERT INTO chat_messages (session_id, user_id, role, content, language)
       VALUES (?, ?, 'user', ?, ?)`
    ).run(sessionId, req.user!.id, content, turn.detectedLanguage);

    const assistantInsert = db
      .prepare(
        `INSERT INTO chat_messages (session_id, user_id, role, content, language, related_docs_json, function_calls_json)
         VALUES (?, ?, 'assistant', ?, ?, ?, ?)`
      )
      .run(
        sessionId,
        req.user!.id,
        turn.reply,
        turn.detectedLanguage,
        JSON.stringify(turn.relatedDocs),
        JSON.stringify(turn.functionCalls)
      );

    const newTitle = session.title === 'New Conversation' ? content.slice(0, 56) : session.title;
    db.prepare(
      "UPDATE chat_sessions SET title = ?, language = ?, previous_interaction_id = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(newTitle, turn.detectedLanguage, turn.interactionId, sessionId);

    res.json({
      message: {
        id: Number(assistantInsert.lastInsertRowid),
        role: 'assistant',
        content: turn.reply,
        language: turn.detectedLanguage,
        related_docs: turn.relatedDocs,
        function_calls: turn.functionCalls,
        created_at: new Date().toISOString(),
      },
      sessionTitle: newTitle,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to generate advisor response.' });
  }
});

// Unified home-page chatbot endpoint: reuses existing runAdvisorChat, analyzeCropImage, RAG & SQLite persistence
app.post('/api/chat/home', imageUpload.single('image'), async (req: AuthedRequest, res) => {
  const userId = req.user?.id ?? null;
  const content = String(req.body?.message || '').trim();
  const preferredLanguage = String(req.body?.language || req.user?.preferred_language || 'Auto');
  const incomingSessionId = req.body?.sessionId ? Number(req.body.sessionId) : null;
  let inlineHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [];

  if (typeof req.body?.history === 'string' && req.body.history.trim()) {
    try {
      const parsed = JSON.parse(req.body.history);
      if (Array.isArray(parsed)) {
        inlineHistory = parsed
          .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
          .slice(-8);
      }
    } catch {
      inlineHistory = [];
    }
  }

  if (!content && !req.file) {
    res.status(400).json({ error: 'Please type a question or upload a crop photo.' });
    return;
  }

  try {
    // Ensure a saved chat session when authenticated
    let activeSessionId: number | null = null;
    if (userId) {
      if (incomingSessionId) {
        const owned = db
          .prepare('SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?')
          .get(incomingSessionId, userId) as { id: number } | undefined;
        if (owned) activeSessionId = Number(owned.id);
      }
      if (!activeSessionId) {
        const title = (content || 'Crop Leaf Photo Scan').slice(0, 56);
        const ins = db
          .prepare('INSERT INTO chat_sessions (user_id, title, language) VALUES (?, ?, ?)')
          .run(userId, title, preferredLanguage);
        activeSessionId = Number(ins.lastInsertRowid);
      }
    }

    // If a crop/leaf photograph is uploaded, run the existing multimodal disease detector
    if (req.file) {
      const buffer = fs.readFileSync(req.file.path);
      const analysis = await analyzeCropImage({
        userId,
        base64Data: buffer.toString('base64'),
        mimeType: req.file.mimetype,
        notes: content || 'Identify any crop disease, pest damage, or nutrient deficiency visible on this leaf.',
      });

      const formattedReply = [
        `**Crop Identified:** ${analysis.cropName}`,
        `**Possible Issue:** ${analysis.possibleDisease}${analysis.isUnclearPhoto ? ' (Image may be unclear — please retake a closer daylight photo.)' : ''}`,
        analysis.visibleSymptoms?.length ? `**Visible Symptoms:**\n${analysis.visibleSymptoms.map((s) => `• ${s}`).join('\n')}` : '',
        `**Possible Causes:** ${analysis.possibleCauses}`,
        `**Preventive Measures:** ${analysis.preventiveMeasures}`,
        `**Suggested Treatment:** ${analysis.suggestedTreatment}`,
        `**When to Contact an Expert:** ${analysis.whenToContactExpert}`,
        `_${analysis.confidenceNote}_`,
      ]
        .filter(Boolean)
        .join('\n\n');

      if (userId && activeSessionId) {
        db.prepare(
          `INSERT INTO disease_reports (
            user_id, image_filename, crop_name, possible_disease, symptoms_json,
            confidence_note, possible_causes, preventive_measures, suggested_treatment,
            when_to_contact_expert, raw_analysis_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          userId,
          req.file.filename,
          analysis.cropName,
          analysis.possibleDisease,
          JSON.stringify(analysis.visibleSymptoms),
          analysis.confidenceNote,
          analysis.possibleCauses,
          analysis.preventiveMeasures,
          analysis.suggestedTreatment,
          analysis.whenToContactExpert,
          JSON.stringify(analysis)
        );

        db.prepare(
          `INSERT INTO chat_messages (session_id, user_id, role, content, language)
           VALUES (?, ?, 'user', ?, ?)`
        ).run(activeSessionId, userId, content || '[Uploaded crop leaf photograph]', preferredLanguage);

        db.prepare(
          `INSERT INTO chat_messages (session_id, user_id, role, content, language, function_calls_json)
           VALUES (?, ?, 'assistant', ?, ?, ?)`
        ).run(
          activeSessionId,
          userId,
          formattedReply,
          preferredLanguage,
          JSON.stringify([{ name: 'detect_crop_disease', arguments: { crop: analysis.cropName }, summary: `Analyzed leaf image for ${analysis.cropName}` }])
        );
        db.prepare("UPDATE chat_sessions SET updated_at = datetime('now') WHERE id = ?").run(activeSessionId);
      } else {
        // Remove temporary guest upload after analysis so disk stays clean
        safeUnlinkUpload(req.file.filename);
      }

      res.json({
        sessionId: activeSessionId,
        savedToAccount: Boolean(userId),
        message: {
          id: Date.now(),
          role: 'assistant',
          content: formattedReply,
          language: preferredLanguage === 'Auto' ? 'English' : preferredLanguage,
          related_docs: [],
          function_calls: [{ name: 'detect_crop_disease', summary: `Analyzed uploaded leaf image (${analysis.cropName})` }],
          created_at: new Date().toISOString(),
        },
      });
      return;
    }

    // Standard multilingual RAG + Gemini tool-calling chat turn
    const turn = await runAdvisorChat({
      userId,
      sessionId: activeSessionId,
      userMessage: content,
      preferredLanguage,
      inlineHistory,
    });

    let assistantMsgId = Date.now();
    if (userId && activeSessionId) {
      db.prepare(
        `INSERT INTO chat_messages (session_id, user_id, role, content, language)
         VALUES (?, ?, 'user', ?, ?)`
      ).run(activeSessionId, userId, content, turn.detectedLanguage);

      const ins = db
        .prepare(
          `INSERT INTO chat_messages (session_id, user_id, role, content, language, related_docs_json, function_calls_json)
           VALUES (?, ?, 'assistant', ?, ?, ?, ?)`
        )
        .run(
          activeSessionId,
          userId,
          turn.reply,
          turn.detectedLanguage,
          JSON.stringify(turn.relatedDocs),
          JSON.stringify(turn.functionCalls)
        );
      assistantMsgId = Number(ins.lastInsertRowid);
      db.prepare(
        "UPDATE chat_sessions SET language = ?, previous_interaction_id = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(turn.detectedLanguage, turn.interactionId, activeSessionId);
    }

    res.json({
      sessionId: activeSessionId,
      savedToAccount: Boolean(userId),
      message: {
        id: assistantMsgId,
        role: 'assistant',
        content: turn.reply,
        language: turn.detectedLanguage,
        related_docs: turn.relatedDocs,
        function_calls: turn.functionCalls,
        created_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    if (req.file && !userId) safeUnlinkUpload(req.file.filename);
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to generate advisor response.' });
  }
});

// ======================== CROP RECOMMENDATIONS ========================

app.get('/api/recommendations', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM crop_recommendations WHERE user_id = ? ORDER BY created_at DESC LIMIT 12')
    .all(req.user!.id)
    .map((r) => ({
      ...r,
      inputs: JSON.parse(String(r.inputs_json || '{}')),
      recommendations: JSON.parse(String(r.recommendations_json || '[]')),
    }));
  res.json({ recommendations: rows });
});

app.post('/api/recommendations', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    state: z.string().min(1).max(80),
    district: z.string().min(1).max(80),
    village: z.string().max(120).optional().default(''),
    soilType: z.string().min(1).max(60),
    soilPh: z.coerce.number().min(3).max(11),
    nitrogen: z.coerce.number().min(0).max(2000),
    phosphorus: z.coerce.number().min(0).max(500),
    potassium: z.coerce.number().min(0).max(2000),
    temperature: z.coerce.number().min(0).max(55),
    rainfall: z.coerce.number().min(0).max(5000),
    season: z.string().min(1).max(40),
    irrigation: z.string().min(1).max(60),
    landArea: z.coerce.number().min(0.1).max(5000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all crop recommendation fields with valid values.' });
    return;
  }

  try {
    const result = await generateCropRecommendations({
      userId: req.user!.id,
      inputs: parsed.data,
    });
    const ins = db
      .prepare(
        `INSERT INTO crop_recommendations (user_id, inputs_json, recommendations_json, model_notes)
         VALUES (?, ?, ?, ?)`
      )
      .run(req.user!.id, JSON.stringify(parsed.data), JSON.stringify(result.recommendations), result.generalAdvisory);

    res.status(201).json({
      id: Number(ins.lastInsertRowid),
      inputs: parsed.data,
      recommendations: result.recommendations,
      generalAdvisory: result.generalAdvisory,
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to generate crop recommendations.' });
  }
});

// ======================== SOIL TESTING ========================

app.get('/api/soil-tests', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM soil_tests WHERE user_id = ? ORDER BY tested_at DESC LIMIT 30')
    .all(req.user!.id)
    .map((r) => ({
      ...r,
      deficiencies: JSON.parse(String(r.deficiencies_json || '[]')),
      suitableCrops: JSON.parse(String(r.suitable_crops_json || '[]')),
    }));
  res.json({ tests: rows });
});

app.post('/api/soil-tests', requireAuth, docUpload.single('report'), async (req: AuthedRequest, res) => {
  const schema = z.object({
    farmId: z.coerce.number().optional().nullable(),
    sampleLabel: z.string().max(120).optional().default('Field Sample'),
    ph: z.coerce.number().min(3).max(11),
    nitrogen: z.coerce.number().min(0).max(2000),
    phosphorus: z.coerce.number().min(0).max(500),
    potassium: z.coerce.number().min(0).max(2000),
    organicCarbon: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().min(0).max(10).nullable()),
    electricalConductivity: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().min(0).max(20).nullable()),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    if (req.file) safeUnlinkUpload(req.file.filename);
    res.status(400).json({ error: 'Enter valid soil pH, Nitrogen, Phosphorus, and Potassium measurements.' });
    return;
  }

  let reportExcerpt = '';
  if (req.file) {
    try {
      reportExcerpt = await extractDocumentText(req.file.path, path.extname(req.file.originalname));
    } catch {
      reportExcerpt = '';
    }
  }

  const evalResult = evaluateSoilHealth(parsed.data);
  let aiText = '';
  try {
    if (process.env.GEMINI_API_KEY) {
      aiText = await generateSoilAdvisoryText({
        userId: req.user!.id,
        soilInput: parsed.data,
        deterministicSummary: evalResult as unknown as Record<string, unknown>,
        reportExcerpt,
      });
    }
  } catch {
    aiText = '';
  }

  const ins = db
    .prepare(
      `INSERT INTO soil_tests (
        user_id, farm_id, sample_label, ph, nitrogen, phosphorus, potassium,
        organic_carbon, electrical_conductivity, report_filename, report_original_name,
        soil_status, deficiencies_json, suitable_crops_json, improvement_guidance,
        fertilizer_guidance, ai_analysis_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      parsed.data.farmId ?? null,
      parsed.data.sampleLabel || 'Field Sample',
      parsed.data.ph,
      parsed.data.nitrogen,
      parsed.data.phosphorus,
      parsed.data.potassium,
      parsed.data.organicCarbon ?? null,
      parsed.data.electricalConductivity ?? null,
      req.file?.filename ?? null,
      req.file?.originalname ?? null,
      evalResult.soilStatus,
      JSON.stringify(evalResult.deficiencies),
      JSON.stringify(evalResult.suitableCrops),
      evalResult.improvementGuidance,
      evalResult.fertilizerGuidance,
      aiText
    );

  res.status(201).json({
    id: Number(ins.lastInsertRowid),
    analysis: evalResult,
    aiAnalysisText: aiText,
    reportOriginalName: req.file?.originalname ?? null,
  });
});

// ======================== DISEASE DETECTION ========================

app.get('/api/disease-reports', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM disease_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(req.user!.id)
    .map((r) => ({
      ...r,
      imageUrl: `/api/uploads/${encodeURIComponent(String(r.image_filename))}`,
      symptoms: JSON.parse(String(r.symptoms_json || '[]')),
    }));
  res.json({ reports: rows });
});

app.post('/api/disease-reports', requireAuth, imageUpload.single('image'), async (req: AuthedRequest, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please upload a clear crop or leaf photograph (JPG, PNG, or WebP).' });
    return;
  }

  try {
    const buffer = fs.readFileSync(req.file.path);
    const notes = String(req.body?.notes || '').slice(0, 500);
    const analysis = await analyzeCropImage({
      userId: req.user!.id,
      base64Data: buffer.toString('base64'),
      mimeType: req.file.mimetype,
      notes,
    });

    const ins = db
      .prepare(
        `INSERT INTO disease_reports (
          user_id, image_filename, crop_name, possible_disease, symptoms_json,
          confidence_note, possible_causes, preventive_measures, suggested_treatment,
          when_to_contact_expert, raw_analysis_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user!.id,
        req.file.filename,
        analysis.cropName,
        analysis.possibleDisease,
        JSON.stringify(analysis.visibleSymptoms),
        analysis.confidenceNote,
        analysis.possibleCauses,
        analysis.preventiveMeasures,
        analysis.suggestedTreatment,
        analysis.whenToContactExpert,
        JSON.stringify(analysis)
      );

    res.status(201).json({
      id: Number(ins.lastInsertRowid),
      imageUrl: `/api/uploads/${encodeURIComponent(req.file.filename)}`,
      analysis,
    });
  } catch (err) {
    safeUnlinkUpload(req.file.filename);
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to analyze leaf photograph.' });
  }
});

// ======================== FARM MANAGEMENT ========================

app.get('/api/farms', requireAuth, (req: AuthedRequest, res) => {
  const farms = db.prepare('SELECT * FROM farms WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  res.json({ farms });
});

app.post('/api/farms', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(1).max(120),
    village: z.string().max(120).optional().default(''),
    district: z.string().max(80).optional().default(''),
    state: z.string().max(80).optional().default('Karnataka'),
    land_area_acres: z.coerce.number().min(0.05).max(5000),
    soil_type: z.string().min(1).max(60),
    soil_ph: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().min(3).max(11).nullable()),
    irrigation_type: z.string().min(1).max(60),
    crops_cultivated: z.string().max(240).optional().default(''),
    sowing_date: z.string().max(20).optional().nullable(),
    harvesting_date: z.string().max(20).optional().nullable(),
    notes: z.string().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide farm name, valid land area, soil type, and irrigation type.' });
    return;
  }
  const d = parsed.data;
  const ins = db
    .prepare(
      `INSERT INTO farms (
        user_id, name, village, district, state, land_area_acres, soil_type, soil_ph,
        irrigation_type, crops_cultivated, sowing_date, harvesting_date, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      d.name,
      d.village,
      d.district,
      d.state,
      d.land_area_acres,
      d.soil_type,
      d.soil_ph ?? null,
      d.irrigation_type,
      d.crops_cultivated,
      d.sowing_date || null,
      d.harvesting_date || null,
      d.notes
    );

  // Create sowing reminder notification if sowing date is provided
  if (d.sowing_date) {
    db.prepare(
      `INSERT INTO notifications (user_id, category, title, message, severity, due_date)
       VALUES (?, 'Sowing Reminder', ?, ?, 'info', ?)`
    ).run(
      req.user!.id,
      `Crop activity: ${d.name}`,
      `Scheduled sowing for ${d.crops_cultivated || 'crops'} on ${d.sowing_date}. Prepare seeds and basal compost.`,
      d.sowing_date
    );
  }

  const farm = db.prepare('SELECT * FROM farms WHERE id = ?').get(Number(ins.lastInsertRowid));
  res.status(201).json({ farm });
});

app.put('/api/farms/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const owned = db.prepare('SELECT id FROM farms WHERE id = ? AND user_id = ?').get(id, req.user!.id);
  if (!owned) {
    res.status(404).json({ error: 'Farm not found.' });
    return;
  }
  const schema = z.object({
    name: z.string().min(1).max(120),
    village: z.string().max(120).optional().default(''),
    district: z.string().max(80).optional().default(''),
    state: z.string().max(80).optional().default('Karnataka'),
    land_area_acres: z.coerce.number().min(0.05).max(5000),
    soil_type: z.string().min(1).max(60),
    soil_ph: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().min(3).max(11).nullable()),
    irrigation_type: z.string().min(1).max(60),
    crops_cultivated: z.string().max(240).optional().default(''),
    sowing_date: z.string().max(20).optional().nullable(),
    harvesting_date: z.string().max(20).optional().nullable(),
    notes: z.string().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid farm details.' });
    return;
  }
  const d = parsed.data;
  db.prepare(
    `UPDATE farms SET
      name = ?, village = ?, district = ?, state = ?, land_area_acres = ?, soil_type = ?,
      soil_ph = ?, irrigation_type = ?, crops_cultivated = ?, sowing_date = ?,
      harvesting_date = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(
    d.name,
    d.village,
    d.district,
    d.state,
    d.land_area_acres,
    d.soil_type,
    d.soil_ph ?? null,
    d.irrigation_type,
    d.crops_cultivated,
    d.sowing_date || null,
    d.harvesting_date || null,
    d.notes,
    id,
    req.user!.id
  );
  const farm = db.prepare('SELECT * FROM farms WHERE id = ?').get(id);
  res.json({ farm });
});

app.delete('/api/farms/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM farms WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Farm not found.' });
    return;
  }
  res.json({ ok: true });
});

// ======================== NOTIFICATIONS ========================

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? OR user_id IS NULL ORDER BY is_read ASC, created_at DESC LIMIT 40')
    .all(req.user!.id);
  res.json({ notifications: rows });
});

app.post('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    category: z.string().min(1).max(60),
    title: z.string().min(1).max(120),
    message: z.string().min(1).max(400),
    severity: z.enum(['info', 'warning', 'alert', 'success']).default('info'),
    due_date: z.string().max(20).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reminder fields.' });
    return;
  }
  const d = parsed.data;
  const ins = db
    .prepare(
      'INSERT INTO notifications (user_id, category, title, message, severity, due_date) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(req.user!.id, d.category, d.title, d.message, d.severity, d.due_date || null);
  res.status(201).json({ id: Number(ins.lastInsertRowid) });
});

app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  res.json({ ok: true });
});

// ======================== ADMIN DASHBOARD APIs ========================

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const farmers = Number((db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'farmer'").get() as { c: number }).c);
  const docs = Number((db.prepare('SELECT COUNT(*) as c FROM uploaded_documents').get() as { c: number }).c);
  const chunks = Number((db.prepare('SELECT COUNT(*) as c FROM knowledge_chunks').get() as { c: number }).c);
  const chats = Number((db.prepare('SELECT COUNT(*) as c FROM chat_messages').get() as { c: number }).c);
  const scans = Number((db.prepare('SELECT COUNT(*) as c FROM disease_reports').get() as { c: number }).c);
  const aiCalls = Number((db.prepare('SELECT COUNT(*) as c FROM ai_usage_logs').get() as { c: number }).c);
  const failedCalls = Number((db.prepare("SELECT COUNT(*) as c FROM ai_usage_logs WHERE status = 'error'").get() as { c: number }).c);
  const schemes = Number((db.prepare('SELECT COUNT(*) as c FROM government_schemes').get() as { c: number }).c);
  const events = Number((db.prepare('SELECT COUNT(*) as c FROM agriculture_events').get() as { c: number }).c);
  const recentLogs = db.prepare('SELECT * FROM ai_usage_logs ORDER BY created_at DESC LIMIT 25').all();

  res.json({
    stats: { farmers, docs, chunks, chats, scans, aiCalls, failedCalls, schemes, events },
    recentLogs,
  });
});

app.get('/api/admin/farmers', requireAdmin, (_req, res) => {
  const farmers = db
    .prepare(
      `SELECT u.id, u.email, u.role, u.is_active, u.created_at,
              p.full_name, p.mobile_number, p.state, p.district, p.village, p.preferred_language,
              p.land_area_acres, p.soil_type,
              (SELECT COUNT(*) FROM farms f WHERE f.user_id = u.id) as farm_count
       FROM users u
       LEFT JOIN farmer_profiles p ON p.user_id = u.id
       ORDER BY u.created_at DESC`
    )
    .all();
  res.json({ farmers });
});

app.patch('/api/admin/farmers/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const isActive = req.body?.is_active ? 1 : 0;
  db.prepare('UPDATE users SET is_active = ? WHERE id = ? AND role = ?').run(isActive, id, 'farmer');
  res.json({ ok: true });
});

app.get('/api/admin/documents', requireAdmin, (_req, res) => {
  const documents = db.prepare('SELECT * FROM uploaded_documents ORDER BY updated_at DESC').all();
  res.json({ documents });
});

app.post('/api/admin/documents', requireAdmin, docUpload.single('file'), async (req: AuthedRequest, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Attach a PDF, DOCX, TXT, or CSV knowledge document.' });
    return;
  }
  const title = String(req.body?.title || req.file.originalname).trim().slice(0, 160);
  const category = String(req.body?.category || 'Agriculture Handbook').trim().slice(0, 80);

  try {
    const resIdx = await indexDocument({
      title,
      category,
      filename: req.file.originalname,
      storedPath: req.file.path,
      fileType: path.extname(req.file.originalname).replace('.', '').toUpperCase(),
      sourceLabel: 'Admin Upload',
      uploadedBy: req.user!.id,
    });
    res.status(201).json({ ok: true, id: resIdx.id, chunkCount: resIdx.chunkCount });
  } catch (err) {
    safeUnlinkUpload(req.file.filename);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Document indexing failed.' });
  }
});

app.post('/api/admin/documents/sync', requireAdmin, async (_req, res) => {
  try {
    const result = await syncKnowledgeBaseFolder();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sync failed.' });
  }
});

app.delete('/api/admin/documents/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const doc = db.prepare('SELECT stored_path FROM uploaded_documents WHERE id = ?').get(id) as
    | { stored_path: string }
    | undefined;
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  db.prepare('DELETE FROM uploaded_documents WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.post('/api/admin/schemes', requireAdmin, (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(160),
    short_code: z.string().max(32).default(''),
    category: z.string().min(2).max(80),
    summary: z.string().min(5).max(800),
    eligibility: z.string().min(3).max(600),
    benefits: z.string().min(3).max(600),
    application_info: z.string().min(3).max(600),
    deadline_note: z.string().max(120).default('Open year-round'),
    official_url: z.string().url(),
    state_scope: z.string().max(80).default('All India'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid scheme fields including an https:// official link.' });
    return;
  }
  const d = parsed.data;
  if (!/^https?:\/\//i.test(d.official_url)) {
    res.status(400).json({ error: 'Official URL must start with http:// or https://.' });
    return;
  }
  const ins = db
    .prepare(
      `INSERT INTO government_schemes
       (title, short_code, category, summary, eligibility, benefits, application_info, deadline_note, official_url, state_scope, last_updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      d.title,
      d.short_code,
      d.category,
      d.summary,
      d.eligibility,
      d.benefits,
      d.application_info,
      d.deadline_note,
      d.official_url,
      d.state_scope,
      new Date().toISOString().slice(0, 10)
    );
  db.prepare(
    `INSERT INTO notifications (user_id, category, title, message, severity)
     VALUES (NULL, 'Government Scheme', ?, ?, 'info')`
  ).run(`New scheme: ${d.short_code || d.title}`, d.summary.slice(0, 180));
  res.status(201).json({ id: Number(ins.lastInsertRowid) });
});

app.post('/api/admin/events', requireAdmin, (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(160),
    event_type: z.string().min(2).max(60),
    organizer: z.string().min(2).max(120),
    location: z.string().min(2).max(120),
    state: z.string().min(2).max(80).default('All India'),
    event_date: z.string().min(4).max(30),
    description: z.string().min(5).max(800),
    registration_url: z.string().optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid event details.' });
    return;
  }
  const d = parsed.data;
  if (d.registration_url && !/^https?:\/\//i.test(d.registration_url)) {
    res.status(400).json({ error: 'Registration URL must start with http:// or https://.' });
    return;
  }
  const ins = db
    .prepare(
      `INSERT INTO agriculture_events
       (title, event_type, organizer, location, state, event_date, description, registration_url, last_updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(d.title, d.event_type, d.organizer, d.location, d.state, d.event_date, d.description, d.registration_url, new Date().toISOString().slice(0, 10));
  res.status(201).json({ id: Number(ins.lastInsertRowid) });
});

app.post('/api/admin/market-prices', requireAdmin, (req, res) => {
  const schema = z.object({
    crop_name: z.string().min(1).max(80),
    market_name: z.string().min(1).max(120),
    district: z.string().min(1).max(80),
    state: z.string().min(1).max(80),
    min_price: z.coerce.number().min(0),
    max_price: z.coerce.number().min(0),
    modal_price: z.coerce.number().min(0),
    source_name: z.string().min(1).max(120).default('Admin Verified APMC Entry'),
    market_date: z.string().min(4).max(20),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid market price entry.' });
    return;
  }
  const d = parsed.data;
  const ins = db
    .prepare(
      `INSERT INTO market_prices
       (crop_name, market_name, district, state, min_price, max_price, modal_price, unit, source_type, source_name, market_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Rs/Quintal', 'Admin Verified Record', ?, ?)`
    )
    .run(d.crop_name, d.market_name, d.district, d.state, d.min_price, d.max_price, d.modal_price, d.source_name, d.market_date);
  res.status(201).json({ id: Number(ins.lastInsertRowid) });
});

// Express JSON error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `File upload error: ${err.message}` });
    return;
  }
  res.status(400).json({ error: err.message || 'Unexpected server error.' });
});

// Startup knowledge base sync (non-destructive) + periodic scheduler every 30 minutes
syncKnowledgeBaseFolder().catch((err) => {
  console.warn('Initial knowledge base sync notice:', err instanceof Error ? err.message : err);
});
setInterval(() => {
  if (fs.existsSync(KNOWLEDGE_DIR)) {
    syncKnowledgeBaseFolder().catch(() => {});
  }
}, 30 * 60 * 1000);

// Mount Vite in dev or serve dist/ in production
async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KisanMitra server running at http://localhost:${PORT}`);
  });
}

startServer();
