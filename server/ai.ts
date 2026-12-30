import { GoogleGenAI } from '@google/genai';
import { db } from './db.ts';
import { searchKnowledgeBase } from './rag.ts';
import { fetchLiveWeather } from './weather.ts';
import { queryMarketPrices } from './market.ts';
import { evaluateSoilHealth } from './soil.ts';

export const GEMINI_MODEL = 'gemini-helium';

let cachedAi: GoogleGenAI | null = null;
export function getAiClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets. Please check Settings > Secrets.');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

function logAiUsage(params: {
  userId?: number | null;
  feature: string;
  status: 'ok' | 'error';
  errorMessage?: string;
  functionCallsCount?: number;
  ragChunksUsed?: number;
  latencyMs?: number;
}): void {
  try {
    db.prepare(
      `INSERT INTO ai_usage_logs
       (user_id, feature, model, status, error_message, function_calls_count, rag_chunks_used, latency_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      params.userId ?? null,
      params.feature,
      GEMINI_MODEL,
      params.status,
      params.errorMessage ?? null,
      params.functionCallsCount ?? 0,
      params.ragChunksUsed ?? 0,
      params.latencyMs ?? 0
    );
  } catch {
    // Non-blocking log
  }
}

// All 11 requested Gemini Function Calling tools
const ADVISOR_TOOLS = [
  {
    type: 'function' as const,
    name: 'recommend_crop',
    description: 'Recommend suitable Indian crops from the agricultural database given soil type, pH, season, or state.',
    parameters: {
      type: 'object',
      properties: {
        soil_type: { type: 'string', description: 'Soil type e.g. Red Loamy, Black, Alluvial, Sandy Loam.' },
        season: { type: 'string', description: 'Season: Kharif, Rabi, Summer/Zaid, or All Season.' },
        soil_ph: { type: 'number', description: 'Soil pH if known.' },
        state: { type: 'string', description: 'Indian state name.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'analyze_soil',
    description: 'Analyze soil health parameters (pH, N, P, K, organic carbon, EC) using ICAR reference ranges.',
    parameters: {
      type: 'object',
      properties: {
        ph: { type: 'number', description: 'Soil pH (0 to 14).' },
        nitrogen: { type: 'number', description: 'Available nitrogen in kg/ha.' },
        phosphorus: { type: 'number', description: 'Available phosphorus in kg/ha.' },
        potassium: { type: 'number', description: 'Available potassium in kg/ha.' },
        organic_carbon: { type: 'number', description: 'Organic carbon percentage.' },
        electrical_conductivity: { type: 'number', description: 'Electrical conductivity in dS/m.' },
      },
      required: ['ph', 'nitrogen', 'phosphorus', 'potassium'],
    },
  },
  {
    type: 'function' as const,
    name: 'detect_crop_disease',
    description: 'Fetch the farmer’s recent leaf/crop disease image scan reports from the database.',
    parameters: {
      type: 'object',
      properties: {
        crop_name: { type: 'string', description: 'Optional crop filter.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_weather',
    description: 'Get real-time live weather forecast and agricultural advisories for an Indian village, district, or city.',
    parameters: {
      type: 'object',
      properties: {
        location: { type: 'string', description: 'City, district, or town name in India.' },
      },
      required: ['location'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_market_price',
    description: 'Check official AGMARKNET mandi prices (if API configured) or GOI MSP reference benchmarks for a crop.',
    parameters: {
      type: 'object',
      properties: {
        crop: { type: 'string', description: 'Crop or commodity name e.g. Paddy, Ragi, Wheat, Tomato.' },
        state: { type: 'string', description: 'Indian state name.' },
        district: { type: 'string', description: 'District name.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_government_schemes',
    description: 'Retrieve official Indian government agricultural schemes, eligibility, benefits, and source links.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword like insurance, credit, PM-KISAN, soil, drip.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_agriculture_events',
    description: 'Retrieve upcoming KVK training programmes, agricultural exhibitions, seminars, and workshops.',
    parameters: {
      type: 'object',
      properties: {
        state: { type: 'string', description: 'Optional state filter.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_crop_calendar',
    description: 'Get the authenticated farmer’s registered farms, cultivated crops, sowing dates, and harvesting schedule.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'get_farmer_profile',
    description: 'Get the authenticated farmer’s profile details (village, district, state, language, land area, soil, irrigation).',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'get_chat_history',
    description: 'Search the authenticated farmer’s previous saved chat messages.',
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: 'Optional search keyword.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'search_knowledge_base',
    description: 'Search indexed agriculture handbooks, soil guides, pest manuals, and uploaded PDF/DOCX/TXT documents via RAG.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query for agricultural guidance.' },
      },
      required: ['query'],
    },
  },
];

async function executeTool(
  name: string,
  args: Record<string, unknown>,
  userId: number | null
): Promise<Record<string, unknown>> {
  switch (name) {
    case 'recommend_crop': {
      const soil = String(args.soil_type || '').toLowerCase();
      const season = String(args.season || '').toLowerCase();
      const state = String(args.state || '').toLowerCase();
      const ph = typeof args.soil_ph === 'number' ? args.soil_ph : null;
      const all = db.prepare('SELECT * FROM crops').all() as Array<Record<string, unknown>>;
      const matched = all.filter((c) => {
        const sOk = !season || String(c.season).toLowerCase().includes(season) || String(c.season).toLowerCase().includes('all');
        const soilOk = !soil || String(c.suitable_soils).toLowerCase().includes(soil);
        const stateOk = !state || String(c.key_states).toLowerCase().includes(state);
        const phOk = ph === null || (Number(c.ph_min) - 0.3 <= ph && Number(c.ph_max) + 0.3 >= ph);
        return sOk && soilOk && phOk && (stateOk || matchedFallback(all.length));
      });
      return {
        source: 'ICAR-aligned local crops reference database',
        matches: (matched.length > 0 ? matched : all.slice(0, 4)).slice(0, 5).map((c) => ({
          name: c.name,
          season: c.season,
          suitable_soils: c.suitable_soils,
          duration_days: c.duration_days,
          water_requirement: c.water_requirement,
          npk_ratio: c.npk_ratio,
          guidance_summary: c.guidance_summary,
          risk_notes: c.risk_notes,
        })),
      };
    }
    case 'analyze_soil': {
      const result = evaluateSoilHealth({
        ph: Number(args.ph ?? 6.5),
        nitrogen: Number(args.nitrogen ?? 250),
        phosphorus: Number(args.phosphorus ?? 15),
        potassium: Number(args.potassium ?? 150),
        organicCarbon: typeof args.organic_carbon === 'number' ? args.organic_carbon : null,
        electricalConductivity: typeof args.electrical_conductivity === 'number' ? args.electrical_conductivity : null,
      });
      return result as unknown as Record<string, unknown>;
    }
    case 'detect_crop_disease': {
      if (!userId) return { note: 'Sign in required to read saved disease reports.' };
      const crop = String(args.crop_name || '').trim().toLowerCase();
      const rows = crop
        ? db
            .prepare(
              'SELECT crop_name, possible_disease, confidence_note, suggested_treatment, created_at FROM disease_reports WHERE user_id = ? AND LOWER(crop_name) LIKE ? ORDER BY created_at DESC LIMIT 5'
            )
            .all(userId, `%${crop}%`)
        : db
            .prepare(
              'SELECT crop_name, possible_disease, confidence_note, suggested_treatment, created_at FROM disease_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 5'
            )
            .all(userId);
      return { reports: rows, note: rows.length === 0 ? 'No saved leaf scans yet. Ask the farmer to upload a photo in the Disease Detection page.' : undefined };
    }
    case 'get_weather': {
      const loc = String(args.location || 'Bengaluru');
      try {
        const w = await fetchLiveWeather(loc, userId);
        return {
          provider: w.provider,
          resolvedName: w.resolvedName,
          temperatureC: w.temperatureC,
          humidityPct: w.humidityPct,
          rainfallMm: w.rainfallMm,
          windSpeedKmh: w.windSpeedKmh,
          condition: w.condition,
          forecast: w.forecast.slice(0, 3),
          advisories: w.advisories,
        };
      } catch (err) {
        return { unavailable: true, reason: err instanceof Error ? err.message : 'Weather lookup failed.' };
      }
    }
    case 'get_market_price': {
      return (await queryMarketPrices({
        crop: typeof args.crop === 'string' ? args.crop : undefined,
        state: typeof args.state === 'string' ? args.state : undefined,
        district: typeof args.district === 'string' ? args.district : undefined,
      })) as unknown as Record<string, unknown>;
    }
    case 'get_government_schemes': {
      const q = String(args.query || '').trim().toLowerCase();
      const rows = q
        ? db
            .prepare(
              `SELECT title, short_code, category, summary, eligibility, benefits, official_url, last_updated
               FROM government_schemes
               WHERE LOWER(title) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(short_code) LIKE ? OR LOWER(category) LIKE ?
               LIMIT 6`
            )
            .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
        : db
            .prepare('SELECT title, short_code, category, summary, benefits, official_url, last_updated FROM government_schemes LIMIT 6')
            .all();
      return { schemes: rows };
    }
    case 'get_agriculture_events': {
      const state = String(args.state || '').trim().toLowerCase();
      const rows = state
        ? db
            .prepare(
              `SELECT title, event_type, organizer, location, state, event_date, registration_url
               FROM agriculture_events
               WHERE LOWER(state) LIKE ? OR state = 'All India'
               ORDER BY event_date ASC LIMIT 6`
            )
            .all(`%${state}%`)
        : db
            .prepare('SELECT title, event_type, organizer, location, state, event_date, registration_url FROM agriculture_events ORDER BY event_date ASC LIMIT 6')
            .all();
      return { events: rows };
    }
    case 'get_crop_calendar': {
      if (!userId) return { note: 'Sign in required to access your farm calendar.' };
      const farms = db
        .prepare(
          'SELECT name, land_area_acres, soil_type, irrigation_type, crops_cultivated, sowing_date, harvesting_date FROM farms WHERE user_id = ? ORDER BY sowing_date ASC'
        )
        .all(userId);
      return { farms };
    }
    case 'get_farmer_profile': {
      if (!userId) return { note: 'User is browsing as a guest; no saved profile.' };
      const profile = db
        .prepare(
          `SELECT u.email, p.full_name, p.state, p.district, p.village, p.preferred_language,
                  p.land_area_acres, p.soil_type, p.irrigation_availability, p.main_crops
           FROM users u
           LEFT JOIN farmer_profiles p ON p.user_id = u.id
           WHERE u.id = ?`
        )
        .get(userId);
      return { profile: profile || null };
    }
    case 'get_chat_history': {
      if (!userId) return { messages: [] };
      const kw = String(args.keyword || '').trim().toLowerCase();
      const rows = kw
        ? db
            .prepare(
              'SELECT role, content, language, created_at FROM chat_messages WHERE user_id = ? AND LOWER(content) LIKE ? ORDER BY created_at DESC LIMIT 8'
            )
            .all(userId, `%${kw}%`)
        : db
            .prepare('SELECT role, content, language, created_at FROM chat_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 8')
            .all(userId);
      return { messages: rows };
    }
    case 'search_knowledge_base': {
      const q = String(args.query || '');
      const chunks = await searchKnowledgeBase(q, 4);
      return { sources: chunks };
    }
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

function matchedFallback(_len: number): boolean {
  return true;
}

export interface ChatTurnResult {
  reply: string;
  detectedLanguage: string;
  relatedDocs: Array<{ title: string; filename: string; category: string; excerpt: string; score: number }>;
  functionCalls: Array<{ name: string; arguments: Record<string, unknown>; summary: string }>;
  interactionId: string | null;
}

export async function runAdvisorChat(params: {
  userId: number | null;
  sessionId: number | null;
  userMessage: string;
  preferredLanguage?: string;
  inlineHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<ChatTurnResult> {
  const start = Date.now();
  const ai = getAiClient();

  // Retrieve relevant RAG context proactively so every answer can ground itself in real handbooks
  const ragDocs = await searchKnowledgeBase(params.userMessage, 3);
  const ragContext =
    ragDocs.length > 0
      ? ragDocs.map((d, i) => `[Source ${i + 1}: ${d.title} (${d.filename})]\n${d.excerpt}`).join('\n\n')
      : 'No specific handbook excerpts matched.';

  // Fetch farmer context & recent conversation history for continuity
  const profile = params.userId
    ? (db
        .prepare(
          'SELECT full_name, state, district, village, preferred_language, soil_type, irrigation_availability, main_crops, land_area_acres FROM farmer_profiles WHERE user_id = ?'
        )
        .get(params.userId) as Record<string, unknown> | undefined)
    : undefined;

  let recentHistory: Array<{ role: string; content: string }> = [];
  if (params.userId && params.sessionId) {
    const historyRows = db
      .prepare(
        'SELECT role, content FROM chat_messages WHERE session_id = ? AND user_id = ? ORDER BY id DESC LIMIT 8'
      )
      .all(params.sessionId, params.userId) as Array<{ role: string; content: string }>;
    recentHistory = historyRows.reverse();
  } else if (Array.isArray(params.inlineHistory) && params.inlineHistory.length > 0) {
    recentHistory = params.inlineHistory.slice(-8);
  }

  const systemInstruction = `You are KisanMitra, a practical, trustworthy digital agricultural advisor built for Indian farmers.
RULES:
1. Language handling: Automatically identify the language the farmer writes in (Kannada, Hindi, English, Telugu, Tamil, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia, Urdu, etc.) and answer strictly in that SAME language. If the message is ambiguous or very short, use ${params.preferredLanguage || String(profile?.preferred_language || 'English')}.
2. Clarity: Give simple, practical, step-by-step advice suitable for Indian farmers. Avoid jargon unless briefly explained.
3. Honesty: Never invent live weather data or live mandi prices. Use the provided tools (get_weather, get_market_price, get_government_schemes, get_agriculture_events, recommend_crop, analyze_soil, get_crop_calendar, search_knowledge_base, etc.). If a live API key (like AGMARKNET) is unavailable, clearly state it and label MSP benchmarks as reference values only.
4. Safety: Recommend confirming chemical dosages and serious disease diagnoses with a local Krishi Vigyan Kendra (KVK) or Agriculture Officer.
5. Citations: When handbook context from the knowledge base informs your answer, mention the document title naturally.
6. Farmer context: ${profile ? JSON.stringify(profile) : 'Profile not yet completed (visitor may be browsing as a guest).'}

Relevant Knowledge Base Excerpts:
${ragContext}`;

  const inputBlocks: Array<Record<string, unknown>> = [];
  for (const h of recentHistory) {
    if (h.role === 'user') {
      inputBlocks.push({ type: 'user_input', content: [{ type: 'text', text: h.content }] });
    } else {
      inputBlocks.push({ type: 'model_output', content: [{ type: 'text', text: h.content }] });
    }
  }
  inputBlocks.push({ type: 'user_input', content: [{ type: 'text', text: params.userMessage }] });

  const executedCalls: Array<{ name: string; arguments: Record<string, unknown>; summary: string }> = [];

  try {
    let interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction: systemInstruction,
      input: inputBlocks as never,
      tools: ADVISOR_TOOLS,
      generation_config: { thinking_level: 'low' },
    });

    // Execute up to 2 rounds of function calls
    for (let round = 0; round < 2; round++) {
      const pendingCalls = (interaction.steps ?? []).filter(
        (step): step is Extract<typeof step, { type: 'function_call' }> => step.type === 'function_call'
      );
      if (pendingCalls.length === 0) break;

      const resultSteps = await Promise.all(
        pendingCalls.map(async (call) => {
          const parsedArgs =
            call.arguments && typeof call.arguments === 'object' ? (call.arguments as Record<string, unknown>) : {};
          const output = await executeTool(call.name, parsedArgs, params.userId);
          executedCalls.push({
            name: call.name,
            arguments: parsedArgs,
            summary: summarizeToolResult(call.name, output),
          });
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(output),
          };
        })
      );

      interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        previous_interaction_id: interaction.id,
        system_instruction: systemInstruction,
        input: resultSteps as never,
        tools: ADVISOR_TOOLS,
        generation_config: { thinking_level: 'low' },
      });
    }

    const reply = (interaction.output_text || '').trim() || 'I could not generate an advisory response right now. Please try rephrasing your question.';
    const detectedLanguage = detectScriptLanguage(params.userMessage, params.preferredLanguage || 'English');

    logAiUsage({
      userId: params.userId,
      feature: 'chatbot',
      status: 'ok',
      functionCallsCount: executedCalls.length,
      ragChunksUsed: ragDocs.length,
      latencyMs: Date.now() - start,
    });

    return {
      reply,
      detectedLanguage,
      relatedDocs: ragDocs.map(({ title, filename, category, excerpt, score }) => ({
        title,
        filename,
        category,
        excerpt: excerpt.slice(0, 220),
        score,
      })),
      functionCalls: executedCalls,
      interactionId: interaction.id || null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini chat failed';
    logAiUsage({
      userId: params.userId,
      feature: 'chatbot',
      status: 'error',
      errorMessage: msg,
      latencyMs: Date.now() - start,
    });
    throw err;
  }
}

function summarizeToolResult(name: string, output: Record<string, unknown>): string {
  if (name === 'get_weather') return output.resolvedName ? `Fetched live weather for ${output.resolvedName}` : 'Checked weather service';
  if (name === 'get_market_price') return Array.isArray(output.records) ? `Checked ${output.records.length} price records` : 'Checked market prices';
  if (name === 'get_government_schemes') return Array.isArray(output.schemes) ? `Found ${output.schemes.length} official schemes` : 'Searched schemes';
  if (name === 'get_agriculture_events') return Array.isArray(output.events) ? `Found ${output.events.length} events` : 'Checked events';
  if (name === 'recommend_crop') return Array.isArray(output.matches) ? `Matched ${output.matches.length} crops` : 'Ran crop lookup';
  if (name === 'analyze_soil') return `Soil status: ${String(output.soilStatus || 'evaluated')}`;
  if (name === 'search_knowledge_base') return Array.isArray(output.sources) ? `Retrieved ${output.sources.length} handbook excerpts` : 'Searched knowledge base';
  if (name === 'get_crop_calendar') return Array.isArray(output.farms) ? `Loaded ${output.farms.length} farm plots` : 'Loaded calendar';
  if (name === 'get_farmer_profile') return 'Loaded farmer profile';
  if (name === 'get_chat_history') return 'Searched past chats';
  if (name === 'detect_crop_disease') return 'Checked saved leaf scans';
  return 'Executed tool';
}

function detectScriptLanguage(text: string, fallback: string): string {
  if (/[\u0C80-\u0CFF]/.test(text)) return 'Kannada';
  if (/[\u0900-\u097F]/.test(text)) return 'Hindi / Marathi';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'Telugu';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'Tamil';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'Malayalam';
  if (/[\u0980-\u09FF]/.test(text)) return 'Bengali';
  if (/[\u0A80-\u0AFF]/.test(text)) return 'Gujarati';
  if (/[\u0A00-\u0A7F]/.test(text)) return 'Punjabi';
  return fallback || 'English';
}

export interface DiseaseAnalysisResult {
  cropName: string;
  possibleDisease: string;
  visibleSymptoms: string[];
  confidenceNote: string;
  isUnclearPhoto: boolean;
  possibleCauses: string;
  preventiveMeasures: string;
  suggestedTreatment: string;
  whenToContactExpert: string;
}

export async function analyzeCropImage(params: {
  userId: number | null;
  base64Data: string;
  mimeType: string;
  notes?: string;
}): Promise<DiseaseAnalysisResult> {
  const start = Date.now();
  const ai = getAiClient();
  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are an experienced Indian agricultural plant pathologist assisting farmers. Examine the uploaded photograph carefully. Never claim a definitive lab-confirmed diagnosis from a photo alone, especially if lighting or focus is unclear. Provide clear, practical advice aligned with Indian extension/KVK practices.',
      input: [
        {
          type: 'image',
          mime_type: params.mimeType,
          data: params.base64Data,
        },
        {
          type: 'text',
          text: `Inspect this crop/leaf image for possible diseases, pest damage, nutrient deficiency, discoloration, or fungal symptoms.${params.notes ? ` Farmer notes: ${params.notes}` : ''} If the image is blurry, too far away, or not a plant, set isUnclearPhoto to true and explain politely.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            cropName: { type: 'string' },
            possibleDisease: { type: 'string' },
            visibleSymptoms: { type: 'array', items: { type: 'string' } },
            confidenceNote: { type: 'string', description: 'Explain certainty level and photo-based limitations clearly.' },
            isUnclearPhoto: { type: 'boolean' },
            possibleCauses: { type: 'string' },
            preventiveMeasures: { type: 'string' },
            suggestedTreatment: { type: 'string' },
            whenToContactExpert: { type: 'string' },
          },
          required: [
            'cropName',
            'possibleDisease',
            'visibleSymptoms',
            'confidenceNote',
            'isUnclearPhoto',
            'possibleCauses',
            'preventiveMeasures',
            'suggestedTreatment',
            'whenToContactExpert',
          ],
        },
      },
      store: false,
    });

    const parsed = JSON.parse((interaction.output_text || '{}').trim()) as DiseaseAnalysisResult;
    logAiUsage({ userId: params.userId, feature: 'disease_detection', status: 'ok', latencyMs: Date.now() - start });
    return parsed;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Image analysis failed';
    logAiUsage({ userId: params.userId, feature: 'disease_detection', status: 'error', errorMessage: msg, latencyMs: Date.now() - start });
    throw err;
  }
}

export interface CropRecItem {
  cropName: string;
  reasons: string;
  growingSeason: string;
  expectedDuration: string;
  waterRequirement: string;
  soilSuitability: string;
  fertilizerGuidance: string;
  possibleRisks: string;
  estimateNote: string;
}

export async function generateCropRecommendations(params: {
  userId: number;
  inputs: Record<string, unknown>;
}): Promise<{ recommendations: CropRecItem[]; generalAdvisory: string }> {
  const start = Date.now();
  const ai = getAiClient();

  const refCrops = db
    .prepare(
      'SELECT name, season, suitable_soils, ph_min, ph_max, duration_days, water_requirement, npk_ratio, guidance_summary, risk_notes FROM crops'
    )
    .all();

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are an agronomist advising Indian farmers. Recommend 3 to 4 realistic crops grounded in the farmer inputs and the reference catalog. Never invent live weather or live market prices. Clearly label estimates as estimates depending on local rainfall and varieties.',
      input: `Farmer inputs:\n${JSON.stringify(params.inputs, null, 2)}\n\nReference Indian crop catalog:\n${JSON.stringify(refCrops, null, 2)}\n\nReturn structured crop recommendations.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            recommendations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  cropName: { type: 'string' },
                  reasons: { type: 'string' },
                  growingSeason: { type: 'string' },
                  expectedDuration: { type: 'string' },
                  waterRequirement: { type: 'string' },
                  soilSuitability: { type: 'string' },
                  fertilizerGuidance: { type: 'string' },
                  possibleRisks: { type: 'string' },
                  estimateNote: { type: 'string' },
                },
                required: [
                  'cropName',
                  'reasons',
                  'growingSeason',
                  'expectedDuration',
                  'waterRequirement',
                  'soilSuitability',
                  'fertilizerGuidance',
                  'possibleRisks',
                  'estimateNote',
                ],
              },
            },
            generalAdvisory: { type: 'string' },
          },
          required: ['recommendations', 'generalAdvisory'],
        },
      },
      store: false,
    });

    const parsed = JSON.parse((interaction.output_text || '{}').trim()) as {
      recommendations: CropRecItem[];
      generalAdvisory: string;
    };
    logAiUsage({ userId: params.userId, feature: 'crop_recommendation', status: 'ok', latencyMs: Date.now() - start });
    return parsed;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Crop recommendation failed';
    logAiUsage({ userId: params.userId, feature: 'crop_recommendation', status: 'error', errorMessage: msg, latencyMs: Date.now() - start });
    throw err;
  }
}

export async function generateSoilAdvisoryText(params: {
  userId: number;
  soilInput: Record<string, unknown>;
  deterministicSummary: Record<string, unknown>;
  reportExcerpt?: string;
}): Promise<string> {
  const start = Date.now();
  const ai = getAiClient();
  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are a soil scientist assisting Indian farmers. Write a concise, practical, farmer-friendly action plan in plain paragraphs and short bullets based strictly on the provided ICAR soil test evaluation. Remind them that final dosage depends on local soil texture and KVK verification.',
      input: `Soil parameters:\n${JSON.stringify(params.soilInput)}\n\nICAR range analysis:\n${JSON.stringify(params.deterministicSummary)}${params.reportExcerpt ? `\n\nUploaded report text excerpt:\n${params.reportExcerpt.slice(0, 2000)}` : ''}`,
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    logAiUsage({ userId: params.userId, feature: 'soil_analysis', status: 'ok', latencyMs: Date.now() - start });
    return (interaction.output_text || '').trim();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Soil AI summary failed';
    logAiUsage({ userId: params.userId, feature: 'soil_analysis', status: 'error', errorMessage: msg, latencyMs: Date.now() - start });
    return '';
  }
}
