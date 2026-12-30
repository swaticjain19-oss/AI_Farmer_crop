import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import { GoogleGenAI } from '@google/genai';
import { db, KNOWLEDGE_DIR } from './db.ts';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one', 'our', 'out', 'day',
  'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now', 'old', 'see', 'two', 'way', 'who', 'boy', 'did', 'its',
  'let', 'put', 'say', 'she', 'too', 'use', 'with', 'that', 'this', 'from', 'have', 'been', 'will', 'what', 'when',
  'your', 'more', 'some', 'such', 'than', 'into', 'they', 'their', 'about', 'which', 'would', 'there', 'could',
  'should', 'other', 'then', 'them', 'these', 'also', 'each', 'only', 'over', 'very', 'after', 'where',
]);

let sharedEmbedAi: GoogleGenAI | null = null;
function getEmbedClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  if (!sharedEmbedAi) {
    sharedEmbedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return sharedEmbedAi;
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter((t) => !STOPWORDS.has(t));
}

export function chunkText(text: string, maxChars = 750, overlap = 120): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\n{2,}/);
  const chunks: string[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (buffer.length + trimmed.length + 2 <= maxChars) {
      buffer = buffer ? `${buffer}\n\n${trimmed}` : trimmed;
    } else {
      if (buffer) {
        chunks.push(buffer);
        const tail = buffer.slice(-overlap);
        buffer = `${tail}\n\n${trimmed}`;
      } else {
        let idx = 0;
        while (idx < trimmed.length) {
          chunks.push(trimmed.slice(idx, idx + maxChars));
          idx += maxChars - overlap;
        }
        buffer = '';
      }
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim());
  return chunks;
}

function extractReadablePdfText(fileBuffer: Buffer): string {
  // Lightweight readable text extraction for uncompressed / text-stream PDFs
  const latin = fileBuffer.toString('latin1');
  const matches = latin.match(/\(([^()\\]{4,})\)\s*Tj/g) || [];
  const extracted = matches
    .map((m) => m.replace(/^\(/, '').replace(/\)\s*Tj$/, ''))
    .join(' ')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return extracted;
}

export async function extractDocumentText(filePath: string, ext: string): Promise<string> {
  const normalizedExt = ext.toLowerCase();
  if (normalizedExt === '.txt' || normalizedExt === '.csv' || normalizedExt === '.md') {
    return fs.readFileSync(filePath, 'utf8');
  }
  if (normalizedExt === '.docx') {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value || '';
  }
  if (normalizedExt === '.pdf') {
    const buf = fs.readFileSync(filePath);
    const rough = extractReadablePdfText(buf);
    if (rough.length > 120) return rough;
    // Fallback: ask Gemini to extract text from PDF if key is present
    const ai = getEmbedClient();
    if (ai && buf.length < 4 * 1024 * 1024) {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          { type: 'document', mime_type: 'application/pdf', data: buf.toString('base64') },
          { type: 'text', text: 'Extract all readable agricultural text, tables, and bullet points from this PDF faithfully as plain text. Do not invent content.' },
        ],
        store: false,
      });
      return interaction.output_text || '';
    }
    return rough || 'PDF uploaded. Note: text layer could not be extracted cleanly without a readable text stream.';
  }
  throw new Error(`Unsupported document type: ${normalizedExt}`);
}

async function computeEmbedding(text: string): Promise<number[] | null> {
  const ai = getEmbedClient();
  if (!ai) return null;
  try {
    const res = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: [text.slice(0, 2000)],
    });
    const values = res.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length > 0) return values;
  } catch {
    // Graceful fallback to token-based BM25 retrieval when embeddings are unavailable
  }
  return null;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export async function indexDocument(params: {
  title: string;
  category: string;
  filename: string;
  storedPath: string;
  fileType: string;
  sourceLabel: string;
  uploadedBy?: number | null;
}): Promise<{ id: number; chunkCount: number }> {
  const rawBuffer = fs.readFileSync(params.storedPath);
  const contentHash = crypto.createHash('sha256').update(rawBuffer).digest('hex');

  const existing = db
    .prepare('SELECT id, content_hash FROM uploaded_documents WHERE filename = ? AND source_label = ?')
    .get(params.filename, params.sourceLabel) as { id: number; content_hash: string } | undefined;

  if (existing && existing.content_hash === contentHash) {
    const cnt = Number(
      (db.prepare('SELECT COUNT(*) as c FROM knowledge_chunks WHERE document_id = ?').get(existing.id) as { c: number }).c
    );
    return { id: Number(existing.id), chunkCount: cnt };
  }

  const text = await extractDocumentText(params.storedPath, path.extname(params.filename));
  const chunks = chunkText(text);

  let docId: number;
  if (existing) {
    docId = Number(existing.id);
    db.prepare('DELETE FROM knowledge_chunks WHERE document_id = ?').run(docId);
    db.prepare(
      `UPDATE uploaded_documents
       SET title = ?, category = ?, stored_path = ?, file_type = ?, content_hash = ?,
           chunk_count = ?, status = 'indexed', updated_at = datetime('now')
       WHERE id = ?`
    ).run(params.title, params.category, params.storedPath, params.fileType, contentHash, chunks.length, docId);
  } else {
    const insert = db
      .prepare(
        `INSERT INTO uploaded_documents
         (title, category, filename, stored_path, file_type, source_label, content_hash, chunk_count, uploaded_by, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'indexed')`
      )
      .run(
        params.title,
        params.category,
        params.filename,
        params.storedPath,
        params.fileType,
        params.sourceLabel,
        contentHash,
        chunks.length,
        params.uploadedBy ?? null
      );
    docId = Number(insert.lastInsertRowid);
  }

  const insertChunk = db.prepare(
    'INSERT INTO knowledge_chunks (document_id, chunk_index, content, embedding_json, tokens_json) VALUES (?, ?, ?, ?, ?)'
  );

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const tokens = tokenize(chunk);
    // Compute embeddings for initial chunks (keep sync fast for large uploads)
    const embedding = i < 20 ? await computeEmbedding(chunk) : null;
    insertChunk.run(docId, i, chunk, embedding ? JSON.stringify(embedding) : null, JSON.stringify(tokens));
  }

  return { id: docId, chunkCount: chunks.length };
}

export interface RetrievedChunk {
  documentId: number;
  title: string;
  filename: string;
  category: string;
  excerpt: string;
  score: number;
}

export async function searchKnowledgeBase(query: string, topK = 4): Promise<RetrievedChunk[]> {
  const qTokens = tokenize(query);
  if (qTokens.length === 0 && !query.trim()) return [];

  const qEmbedding = await computeEmbedding(query);
  const rows = db
    .prepare(
      `SELECT kc.id, kc.document_id, kc.content, kc.embedding_json, kc.tokens_json,
              ud.title, ud.filename, ud.category
       FROM knowledge_chunks kc
       JOIN uploaded_documents ud ON ud.id = kc.document_id`
    )
    .all() as Array<{
    id: number;
    document_id: number;
    content: string;
    embedding_json: string | null;
    tokens_json: string;
    title: string;
    filename: string;
    category: string;
  }>;

  if (rows.length === 0) return [];

  const qSet = new Set(qTokens);
  const scored: RetrievedChunk[] = rows.map((row) => {
    let lexScore = 0;
    try {
      const tokens: string[] = JSON.parse(row.tokens_json || '[]');
      if (tokens.length > 0 && qSet.size > 0) {
        const freq = new Map<string, number>();
        for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
        for (const qt of qSet) {
          const f = freq.get(qt) || 0;
          if (f > 0) lexScore += 1 + Math.log(1 + f);
        }
        lexScore = lexScore / Math.sqrt(Math.max(10, tokens.length) / 25);
      }
    } catch {
      lexScore = 0;
    }

    let embScore = 0;
    if (qEmbedding && row.embedding_json) {
      try {
        const vec = JSON.parse(row.embedding_json) as number[];
        embScore = Math.max(0, cosineSimilarity(qEmbedding, vec));
      } catch {
        embScore = 0;
      }
    }

    // Hybrid blend: semantic cosine similarity + lexical match
    const finalScore = qEmbedding && row.embedding_json ? embScore * 0.65 + Math.min(1, lexScore / 4) * 0.35 : lexScore;

    return {
      documentId: Number(row.document_id),
      title: String(row.title),
      filename: String(row.filename),
      category: String(row.category),
      excerpt: String(row.content).slice(0, 600),
      score: Number(finalScore.toFixed(3)),
    };
  });

  return scored
    .filter((item) => item.score > 0.08)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export async function syncKnowledgeBaseFolder(): Promise<{ scanned: number; indexed: number }> {
  const allowed = new Set(['.txt', '.csv', '.pdf', '.docx', '.md']);
  let scanned = 0;
  let indexed = 0;

  if (!fs.existsSync(KNOWLEDGE_DIR)) return { scanned, indexed };
  const files = fs.readdirSync(KNOWLEDGE_DIR);

  for (const name of files) {
    const ext = path.extname(name).toLowerCase();
    if (!allowed.has(ext)) continue;
    const resolved = path.resolve(KNOWLEDGE_DIR, name);
    if (!resolved.startsWith(KNOWLEDGE_DIR + path.sep)) continue;
    if (!fs.statSync(resolved).isFile()) continue;

    scanned++;
    const title = name
      .replace(ext, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

    const res = await indexDocument({
      title,
      category: 'Agriculture Handbook',
      filename: name,
      storedPath: resolved,
      fileType: ext.replace('.', '').toUpperCase(),
      sourceLabel: 'Knowledge Base Sync',
      uploadedBy: null,
    });
    if (res.chunkCount > 0) indexed++;
  }

  return { scanned, indexed };
}
