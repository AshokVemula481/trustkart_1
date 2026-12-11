/**
 * TrustKart Live Preview Server (Express + Vite + SQLite Bridge)
 * --------------------------------------------------------------
 * Serves the React frontend on port 3000 AND exposes the exact same `/api/*`
 * contract as `backend/main.py` against the SQLite database seeded by
 * `python3 db/seed.py` and scored by `python3 ml/evaluate.py`.
 *
 * If `FASTAPI_PROXY_URL` is set in `.env` (e.g. http://127.0.0.1:8000 when
 * running FastAPI locally), all `/api/*` calls automatically forward there.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const ROOT_DIR = process.cwd();
const PORT = 3000;
const SQLITE_PATH = path.resolve(ROOT_DIR, process.env.SQLITE_PATH || './db/trustkart.db');
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const ANTHROPIC_API_KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const CLAUDE_MODEL = (process.env.CLAUDE_MODEL || 'claude-3-5-haiku-latest').trim();
const ADMIN_PASSWORD_ENV = (process.env.ADMIN_PASSWORD || '').trim();
const FASTAPI_PROXY_URL = (process.env.FASTAPI_PROXY_URL || '').trim().replace(/\/$/, '');

const ALLOWED_IMAGE_PREFIX = '/src/assets/images/';
const CATEGORY_IMAGE_MAP: Record<string, string> = {
  electronics: '/src/assets/images/flagship_headphones_1796759251232.jpg',
  fashion: '/src/assets/images/flagship_kurta_1796759250743.jpg',
  home: '/src/assets/images/flagship_brass_lamp_1796759252344.jpg',
  'hostel essentials': '/src/assets/images/flagship_electric_kettle_1796759251793.jpg',
  gifts: '/src/assets/images/flagship_tea_giftbox_1796759256356.jpg',
  accessories: '/src/assets/images/flagship_gold_watch_1796759256347.jpg',
};

// Ensure the SQLite database exists and is ML-scored on startup
function ensureDatabaseReady(): DatabaseSync {
  if (!fs.existsSync(SQLITE_PATH)) {
    execFileSync('python3', [path.join(ROOT_DIR, 'db/seed.py')], { stdio: 'inherit' });
    execFileSync('python3', [path.join(ROOT_DIR, 'ml/evaluate.py')], { stdio: 'inherit' });
  }
  const db = new DatabaseSync(SQLITE_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

const db = ensureDatabaseReady();

// -----------------------------------------------------------------------------
// Password Hashing (scrypt) & JWT Helpers
// -----------------------------------------------------------------------------
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

interface JwtUser {
  sub: number;
  name: string;
  email: string;
  role: 'customer' | 'admin';
  exp: number;
}

function signJwt(user: { id: number; name: string; email: string; role: string }): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({
      sub: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      exp: Math.floor(Date.now() / 1000) + 86400 * 3,
    }),
  );
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function verifyJwt(token: string): JwtUser | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as JwtUser;
    if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  user?: JwtUser;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ detail: 'Please sign in to continue.' });
    return;
  }
  const claims = verifyJwt(authHeader.slice(7).trim());
  if (!claims) {
    res.status(401).json({ detail: 'Invalid or expired session. Please sign in again.' });
    return;
  }
  req.user = claims;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ detail: 'Admin access required.' });
      return;
    }
    next();
  });
}

// -----------------------------------------------------------------------------
// Fuzzy Matching (Levenshtein + Token Overlap)
// -----------------------------------------------------------------------------
function levenshtein(a: string, b: string): number {
  if (a.length < b.length) return levenshtein(b, a);
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr.push(Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost));
    }
    prev = curr;
  }
  return prev[b.length];
}

// -----------------------------------------------------------------------------
// TIER 3: Hindi & Hinglish Product Keyword Dictionary (Devanagari + Romanized)
// -----------------------------------------------------------------------------
const HINDI_TO_ENGLISH_DICT: Record<string, string> = {
  // Devanagari Hindi
  'जूता': 'sneakers shoes',
  'जूते': 'sneakers shoes',
  'चश्मा': 'sunglasses',
  'धूप का चश्मा': 'sunglasses',
  'घड़ी': 'watch',
  'लैंप': 'lamp',
  'रोशनी': 'lamp',
  'केतली': 'kettle',
  'बस्ता': 'backpack',
  'बैग': 'backpack tote',
  'कुर्ता': 'kurta',
  'कमीज': 'shirt',
  'शर्ट': 'shirt',
  'तकिया': 'pillow',
  'चादर': 'bedsheet',
  'बटुआ': 'wallet',
  'पर्स': 'wallet',
  'बेल्ट': 'belt',
  'उपहार': 'gift',
  'तोहफा': 'gift',
  'हेडफोन': 'headphones',
  'ईयरबड्स': 'earbuds',
  'स्पीकर': 'speaker',
  'बोतल': 'bottle flask',
  'पानी की बोतल': 'bottle',
  'चाय': 'tea chai',
  'कॉफी': 'coffee',
  'कलम': 'pen',
  'पेन': 'pen',
  'प्रेस': 'iron',
  'इस्त्री': 'iron',
  'कीबोर्ड': 'keyboard',
  'माउस': 'mouse',
  'पावर बैंक': 'power bank',
  'चार्जर': 'charger',
  'मोमबत्ती': 'candle',
  'दिया': 'diya',
  'कप': 'mug',
  'कालीन': 'rug',
  'डायरी': 'planner',
  'हॉस्टल': 'hostel',
  'इलेक्ट्रॉनिक्स': 'electronics',
  'कपड़े': 'fashion kurta shirt',
  // Romanized Hinglish
  joota: 'sneakers shoes',
  jute: 'sneakers shoes',
  jootey: 'sneakers shoes',
  chashma: 'sunglasses',
  ghadi: 'watch',
  ghari: 'watch',
  ketli: 'kettle',
  basta: 'backpack',
  takiya: 'pillow',
  chadar: 'bedsheet',
  batua: 'wallet',
  tohfa: 'gift',
  uphaar: 'gift',
  botal: 'bottle flask',
  paani: 'bottle',
  roshni: 'lamp',
  kalam: 'pen',
  istri: 'iron',
  kapde: 'fashion kurta shirt',
  kameez: 'shirt',
  mombatti: 'candle',
  diya: 'diya',
  chai: 'tea chai',
  garam: 'kettle flask',
  sasta: '',
  accha: '',
  dikhao: '',
  chahiye: '',
};

const MULTI_WORD_HINDI = Object.entries(HINDI_TO_ENGLISH_DICT)
  .filter(([k]) => k.includes(' '))
  .sort((a, b) => b[0].length - a[0].length);

function translateHindiQuery(rawQuery: string): { effectiveQuery: string; translatedQuery: string | null } {
  const cleaned = rawQuery.trim();
  if (!cleaned) return { effectiveQuery: '', translatedQuery: null };

  let working = cleaned.toLowerCase();
  let changed = false;

  for (const [phrase, eng] of MULTI_WORD_HINDI) {
    if (working.includes(phrase)) {
      working = working.split(phrase).join(` ${eng} `);
      changed = true;
    }
  }

  const tokens = working.split(/[\s,।|?!/]+/).filter(Boolean);
  const out: string[] = [];
  for (const tok of tokens) {
    if (Object.prototype.hasOwnProperty.call(HINDI_TO_ENGLISH_DICT, tok)) {
      changed = true;
      const mapped = HINDI_TO_ENGLISH_DICT[tok];
      if (mapped) out.push(mapped);
    } else {
      out.push(tok);
    }
  }

  const translated = out.join(' ').trim();
  if (changed && translated && translated !== cleaned.toLowerCase()) {
    return { effectiveQuery: translated, translatedQuery: translated };
  }
  return { effectiveQuery: cleaned, translatedQuery: null };
}

function fuzzyMatchScore(queryText: string, product: Record<string, unknown>): number {
  const tokens = queryText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return 1;

  const haystack = `${product.name} ${product.brand} ${product.category} ${product.description}`.toLowerCase();
  const hayTokens = Array.from(new Set(haystack.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)));

  let total = 0;
  for (const qt of tokens) {
    if (haystack.includes(qt)) {
      total += 1;
      continue;
    }
    let best = 0;
    for (const ht of hayTokens) {
      if (Math.abs(ht.length - qt.length) > 2) continue;
      const dist = levenshtein(qt, ht);
      const sim = 1 - dist / Math.max(qt.length, ht.length);
      if (sim > best) best = sim;
    }
    if (best >= 0.68) total += best;
  }
  return total / tokens.length;
}

// -----------------------------------------------------------------------------
// Review Summary (Anthropic Claude API + Deterministic Rule-Based Fallback)
// -----------------------------------------------------------------------------
const PRO_RULES: Array<[string, string]> = [
  ['battery', 'Dependable battery life for daily sessions'],
  ['build', 'Sturdy, well-finished build quality'],
  ['fabric', 'Breathable fabric with neat stitching'],
  ['comfortable', 'Comfortable across long everyday wear'],
  ['compact', 'Compact footprint suited to hostels and flats'],
  ['packaging', 'Clean, gift-ready protective packaging'],
  ['matte', 'Understated matte finish without loud logos'],
  ['fast', 'Quick, reliable day-to-day performance'],
  ['value', 'Strong reliability for its INR price point'],
  ['boils', 'Quick heating with dependable auto shut-off'],
];

const CON_RULES: Array<[string, string]> = [
  ['short', 'Power cord or cable length feels slightly short'],
  ['heavier', 'Slightly heavier than ultralight travel alternatives'],
  ['snug', 'Fit or compartments feel snug when fully loaded'],
  ['warm', 'Gets mildly warm during extended fast charging'],
  ['slow', 'Takes slightly longer when filled to max capacity'],
  ['smaller', 'Modest capacity best suited for 1–2 people'],
  ['stiff', 'Requires a short break-in period initially'],
  ['scuff', 'Outer finish can mark slightly if tossed carelessly in bags'],
  ['latency', 'Noticeable audio delay for competitive gaming'],
];

interface ReviewRow {
  id: number;
  product_id: number;
  user_id: number;
  rating: number;
  review_text: string;
  created_at: string;
  is_flagged: number;
  fake_probability: number;
  flag_reasons: string;
  reviewer_name: string;
  reviewer_joined_at: string;
}

function ruleBasedSummary(productName: string, genuineReviews: ReviewRow[]) {
  if (genuineReviews.length === 0) {
    return {
      source: 'rule-based',
      genuine_count: 0,
      pros: ['Not enough verified buyer reviews yet to confirm key strengths.'],
      cons: ['Compare alternatives until verified buyers share detailed experiences.'],
      who_should_not_buy: 'Shoppers who prefer peer-verified buyer feedback before purchasing.',
    };
  }
  const combined = genuineReviews.map((r) => r.review_text.toLowerCase()).join(' ');
  const pros: string[] = [];
  for (const [kw, label] of PRO_RULES) {
    if (combined.includes(kw) && !pros.includes(label)) pros.push(label);
    if (pros.length >= 3) break;
  }
  if (pros.length === 0) {
    pros.push(`Consistent feedback across ${genuineReviews.length} verified buyers`, 'Specifications match what arrives in the box');
  }

  const cons: string[] = [];
  for (const [kw, label] of CON_RULES) {
    if (combined.includes(kw) && !cons.includes(label)) cons.push(label);
    if (cons.length >= 3) break;
  }
  if (cons.length === 0) {
    cons.push('No major recurring defects reported across genuine reviews');
  }

  let whoNot = `Bargain hunters seeking the cheapest unbranded substitute rather than long-term reliability in ${productName}.`;
  if (combined.includes('family') || combined.includes('smaller')) {
    whoNot = 'Large families needing bulk capacity rather than compact 1–2 person daily utility.';
  } else if (combined.includes('gamer') || combined.includes('latency')) {
    whoNot = 'Competitive low-latency gamers or professional studio sound editors.';
  } else if (combined.includes('cord') || combined.includes('short')) {
    whoNot = 'Buyers without a nearby desk socket or extension board.';
  } else if (combined.includes('snug') || combined.includes('break in')) {
    whoNot = 'Shoppers who prefer an oversized or ultra-relaxed fit right out of the box.';
  }

  return {
    source: 'rule-based',
    genuine_count: genuineReviews.length,
    pros,
    cons,
    who_should_not_buy: whoNot,
  };
}

async function generateReviewSummary(productName: string, genuineReviews: ReviewRow[]) {
  if (genuineReviews.length === 0) return ruleBasedSummary(productName, genuineReviews);

  if (ANTHROPIC_API_KEY) {
    try {
      const snippets = genuineReviews
        .slice(0, 12)
        .map((r) => `- (${r.rating}/5) ${r.review_text}`)
        .join('\n');
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: CLAUDE_MODEL,
          max_tokens: 360,
          temperature: 0.2,
          messages: [
            {
              role: 'user',
              content: `Summarize ONLY these verified genuine Indian customer reviews for "${productName}". Return strict JSON with keys: pros (array of 3 concise strings), cons (array of 2-3 concise strings), and who_should_not_buy (1 honest sentence).\n\nReviews:\n${snippets}`,
            },
          ],
        }),
      });
      if (response.ok) {
        const data = (await response.json()) as { content?: Array<{ text?: string }> };
        const raw = data.content?.[0]?.text?.trim() || '';
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as {
            pros?: string[];
            cons?: string[];
            who_should_not_buy?: string;
          };
          return {
            source: `claude (${CLAUDE_MODEL})`,
            genuine_count: genuineReviews.length,
            pros: (parsed.pros || []).slice(0, 4),
            cons: (parsed.cons || []).slice(0, 4),
            who_should_not_buy: String(parsed.who_should_not_buy || ''),
          };
        }
      }
    } catch {
      // Fall back smoothly when offline or API call fails
    }
  }
  return ruleBasedSummary(productName, genuineReviews);
}

function stripMinPrice(row: Record<string, unknown>): Record<string, unknown> {
  const { min_price_inr: _hidden, ...publicFields } = row;
  return publicFields;
}

function sanitizeImageUrl(url: string | undefined, category: string): string {
  const candidate = (url || '').trim();
  if (candidate.startsWith(ALLOWED_IMAGE_PREFIX) && !candidate.includes('..')) {
    return candidate;
  }
  return CATEGORY_IMAGE_MAP[category.toLowerCase()] || CATEGORY_IMAGE_MAP.electronics;
}

function nowSqlTimestamp(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

// -----------------------------------------------------------------------------
// Build Express App
// -----------------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Optional proxy to local FastAPI when FASTAPI_PROXY_URL is explicitly configured
  if (FASTAPI_PROXY_URL) {
    app.use('/api', async (req, res) => {
      try {
        const target = `${FASTAPI_PROXY_URL}${req.originalUrl}`;
        const headers: Record<string, string> = { 'content-type': 'application/json' };
        if (req.headers.authorization) headers.authorization = req.headers.authorization;
        const upstream = await fetch(target, {
          method: req.method,
          headers,
          body: ['GET', 'HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body),
        });
        const text = await upstream.text();
        res.status(upstream.status).type(upstream.headers.get('content-type') || 'application/json').send(text);
      } catch {
        res.status(502).json({ detail: 'Could not reach local FastAPI server.' });
      }
    });
  } else {
    // Health
    app.get('/api/health', (_req, res) => {
      res.json({ status: 'ok', engine: 'sqlite' });
    });

    // Auth status (supports first-run admin claim without hardcoded passwords)
    app.get('/api/auth/admin-status', (_req, res) => {
      const admin = db.prepare("SELECT id, email FROM users WHERE role = 'admin' LIMIT 1").get();
      res.json({
        has_admin: Boolean(admin) || Boolean(ADMIN_PASSWORD_ENV),
        can_claim_first_admin: !admin && !ADMIN_PASSWORD_ENV,
      });
    });

    app.post('/api/auth/claim-admin', (req, res) => {
      if (ADMIN_PASSWORD_ENV) {
        res.status(403).json({ detail: 'Admin access is configured via server environment.' });
        return;
      }
      const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
      if (existingAdmin) {
        res.status(403).json({ detail: 'An admin account has already been claimed.' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (name.length < 2 || !email.includes('@') || password.length < 6) {
        res.status(400).json({ detail: 'Provide a valid name, email, and password (min 6 characters).' });
        return;
      }
      const dup = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (dup) {
        res.status(409).json({ detail: 'That email is already registered.' });
        return;
      }
      const hash = hashPassword(password);
      const info = db
        .prepare("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'admin', ?)")
        .run(name, email, hash, nowSqlTimestamp());
      const user = db
        .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as { id: number; name: string; email: string; role: string; created_at: string };
      res.json({ token: signJwt(user), user });
    });

    app.post('/api/auth/signup', (req, res) => {
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (name.length < 2 || !email.includes('@') || password.length < 6) {
        res.status(400).json({ detail: 'Enter your full name, a valid email, and a password of at least 6 characters.' });
        return;
      }
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        res.status(409).json({ detail: 'An account with this email already exists.' });
        return;
      }
      const hash = hashPassword(password);
      const info = db
        .prepare("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'customer', ?)")
        .run(name, email, hash, nowSqlTimestamp());
      const user = db
        .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as { id: number; name: string; email: string; role: string; created_at: string };
      res.json({ token: signJwt(user), user });
    });

    app.post('/api/auth/login', (req, res) => {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (
        ADMIN_PASSWORD_ENV &&
        email === 'admin@trustkart.in' &&
        password.length === ADMIN_PASSWORD_ENV.length &&
        crypto.timingSafeEqual(Buffer.from(password), Buffer.from(ADMIN_PASSWORD_ENV))
      ) {
        let adminUser = db
          .prepare('SELECT id, name, email, role, created_at FROM users WHERE email = ?')
          .get(email) as { id: number; name: string; email: string; role: string; created_at: string } | undefined;
        if (!adminUser) {
          const info = db
            .prepare("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'admin', ?)")
            .run('TrustKart Admin', email, hashPassword(ADMIN_PASSWORD_ENV), nowSqlTimestamp());
          adminUser = db
            .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
            .get(Number(info.lastInsertRowid)) as { id: number; name: string; email: string; role: string; created_at: string };
        }
        res.json({ token: signJwt(adminUser), user: adminUser });
        return;
      }

      const row = db
        .prepare('SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = ?')
        .get(email) as
        | { id: number; name: string; email: string; password_hash: string; role: string; created_at: string }
        | undefined;
      if (!row || !verifyPassword(password, row.password_hash)) {
        res.status(401).json({ detail: 'Invalid email or password.' });
        return;
      }
      const user = { id: row.id, name: row.name, email: row.email, role: row.role, created_at: row.created_at };
      res.json({ token: signJwt(user), user });
    });

    app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
      res.json({ user: req.user });
    });

    // Catalog + Typo-Tolerant Fuzzy Search + Category/Price Filters
    app.get('/api/products', (req, res) => {
      const search = String(req.query.search || '').trim();
      const category = String(req.query.category || 'all').trim().toLowerCase();
      const minPrice = req.query.min_price ? Number(req.query.min_price) : null;
      const maxPrice = req.query.max_price ? Number(req.query.max_price) : null;
      const sort = String(req.query.sort || 'trust_desc');

      const clauses = ['1=1'];
      const params: Array<string | number> = [];
      if (category && category !== 'all') {
        clauses.push('LOWER(category) = ?');
        params.push(category);
      }
      if (minPrice !== null && !Number.isNaN(minPrice)) {
        clauses.push('price_inr >= ?');
        params.push(minPrice);
      }
      if (maxPrice !== null && !Number.isNaN(maxPrice)) {
        clauses.push('price_inr <= ?');
        params.push(maxPrice);
      }

      const rawRows = db
        .prepare(`SELECT * FROM products WHERE ${clauses.join(' AND ')}`)
        .all(...params) as Array<Record<string, unknown>>;
      const countRows = db
        .prepare('SELECT LOWER(category) AS cat, COUNT(*) AS cnt FROM products GROUP BY LOWER(category)')
        .all() as Array<{ cat: string; cnt: number }>;
      const categoryCounts: Record<string, number> = {};
      let allTotal = 0;
      for (const row of countRows) {
        categoryCounts[row.cat] = Number(row.cnt);
        allTotal += Number(row.cnt);
      }
      categoryCounts.all = allTotal;

      let products = rawRows.map(stripMinPrice);

      const { effectiveQuery, translatedQuery } = translateHindiQuery(search);
      if (effectiveQuery) {
        const scored = products
          .map((p) => ({ score: fuzzyMatchScore(effectiveQuery, p), product: p }))
          .filter((item) => item.score >= 0.45)
          .sort((a, b) => b.score - a.score || Number(b.product.trust_score) - Number(a.product.trust_score));
        products = scored.map((item) => item.product);
      } else {
        if (sort === 'price_asc') products.sort((a, b) => Number(a.price_inr) - Number(b.price_inr));
        else if (sort === 'price_desc') products.sort((a, b) => Number(b.price_inr) - Number(a.price_inr));
        else if (sort === 'trust_asc') products.sort((a, b) => Number(a.trust_score) - Number(b.trust_score));
        else products.sort((a, b) => Number(b.trust_score) - Number(a.trust_score) || Number(a.id) - Number(b.id));
      }

      res.json({
        products,
        total: products.length,
        fuzzy_applied: Boolean(effectiveQuery),
        translated_query: translatedQuery,
        category_counts: categoryCounts,
      });
    });

    // Product Detail + Flagged Reviews Audit + Genuine-Only Review Summary
    app.get('/api/products/:id', async (req, res) => {
      const productId = Number(req.params.id);
      if (!Number.isInteger(productId)) {
        res.status(400).json({ detail: 'Invalid product ID.' });
        return;
      }
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as
        | Record<string, unknown>
        | undefined;
      if (!product) {
        res.status(404).json({ detail: 'Product not found.' });
        return;
      }

      const reviews = db
        .prepare(
          `SELECT r.id, r.product_id, r.user_id, r.rating, r.review_text, r.created_at,
                  r.is_flagged, r.fake_probability, r.flag_reasons,
                  u.name AS reviewer_name, u.created_at AS reviewer_joined_at
           FROM reviews r
           JOIN users u ON u.id = r.user_id
           WHERE r.product_id = ?
           ORDER BY r.created_at DESC`,
        )
        .all(productId) as unknown as ReviewRow[];

      const genuine: Array<Record<string, unknown>> = [];
      const flagged: Array<Record<string, unknown>> = [];
      const genuineRaw: ReviewRow[] = [];

      for (const r of reviews) {
        let reasons: string[] = [];
        try {
          reasons = JSON.parse(r.flag_reasons || '[]');
        } catch {
          reasons = [];
        }
        const entry = { ...r, flag_reasons: reasons };
        if (r.is_flagged) flagged.push(entry);
        else {
          genuine.push(entry);
          genuineRaw.push(r);
        }
      }

      const avgGenuineRating =
        genuineRaw.length > 0
          ? Number((genuineRaw.reduce((sum, r) => sum + r.rating, 0) / genuineRaw.length).toFixed(1))
          : 0;
      const reviewSummary = await generateReviewSummary(String(product.name), genuineRaw);

      res.json({
        product: stripMinPrice(product),
        avg_genuine_rating: avgGenuineRating,
        genuine_reviews: genuine,
        flagged_reviews: flagged,
        review_summary: reviewSummary,
      });
    });

    // Submit a new review (runs the Python ML model live to audit it & refresh Trust Score)
    app.post('/api/products/:id/reviews', requireAuth, async (req: AuthedRequest, res) => {
      const productId = Number(req.params.id);
      const rating = Number(req.body?.rating);
      const reviewText = String(req.body?.review_text || '').trim();
      if (!Number.isInteger(productId) || rating < 1 || rating > 5 || reviewText.length < 4) {
        res.status(400).json({ detail: 'Provide a rating (1–5) and a review of at least 4 characters.' });
        return;
      }
      const product = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
      if (!product) {
        res.status(404).json({ detail: 'Product not found.' });
        return;
      }
      db.prepare(
        `INSERT INTO reviews (product_id, user_id, rating, review_text, created_at, ground_truth_fake, is_flagged, fake_probability, flag_reasons)
         VALUES (?, ?, ?, ?, ?, 0, 0, 0.0, '[]')`,
      ).run(productId, req.user!.sub, rating, reviewText, nowSqlTimestamp());

      try {
        execFileSync('python3', [path.join(ROOT_DIR, 'ml/fake_review_model.py')], { stdio: 'ignore' });
      } catch {
        // Continue smoothly even if re-scoring script has transient contention
      }

      res.status(201).json({ ok: true });
    });

    // Create Order (Mock UPI / Card + Cash on Delivery)
    app.post('/api/orders', requireAuth, (req: AuthedRequest, res) => {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const paymentMethod = String(req.body?.payment_method || '').toUpperCase();
      const shippingName = String(req.body?.shipping_name || '').trim();
      const shippingPhone = String(req.body?.shipping_phone || '').trim();
      const shippingAddress = String(req.body?.shipping_address || '').trim();
      const shippingPincode = String(req.body?.shipping_pincode || '').trim();

      if (items.length === 0) {
        res.status(400).json({ detail: 'Your bag is empty.' });
        return;
      }
      if (!['UPI', 'CARD', 'COD'].includes(paymentMethod)) {
        res.status(400).json({ detail: 'Choose UPI, Card, or Cash on Delivery.' });
        return;
      }
      if (shippingName.length < 2 || shippingPhone.length < 10 || shippingAddress.length < 8 || !/^\d{6}$/.test(shippingPincode)) {
        res.status(400).json({ detail: 'Enter valid shipping name, 10-digit phone, full address, and 6-digit Indian PIN code.' });
        return;
      }

      let totalInr = 0;
      const nowTs = nowSqlTimestamp();
      const resolved: Array<{
        product_id: number;
        name: string;
        quantity: number;
        unit_price_inr: number;
        lock_code: string | null;
      }> = [];
      for (const rawItem of items) {
        const pid = Number(rawItem.product_id);
        const qty = Number(rawItem.quantity);
        const lockCode = rawItem.bargain_lock_code ? String(rawItem.bargain_lock_code).trim() : null;
        if (!Number.isInteger(pid) || !Number.isInteger(qty) || qty < 1 || qty > 20) {
          res.status(400).json({ detail: 'Invalid item quantity in bag.' });
          return;
        }
        const prod = db.prepare('SELECT id, name, price_inr, min_price_inr, stock FROM products WHERE id = ?').get(pid) as
          | { id: number; name: string; price_inr: number; min_price_inr: number; stock: number }
          | undefined;
        if (!prod) {
          res.status(404).json({ detail: `Product #${pid} is no longer available.` });
          return;
        }
        if (prod.stock < qty) {
          res.status(400).json({ detail: `Only ${prod.stock} unit(s) left in stock for ${prod.name}.` });
          return;
        }

        let unitPrice = prod.price_inr;
        let validLock: string | null = null;
        if (lockCode) {
          const lockRow = db
            .prepare('SELECT * FROM bargain_locks WHERE lock_code = ? AND product_id = ? AND redeemed = 0')
            .get(lockCode, pid) as { locked_price_inr: number; expires_at: string } | undefined;
          if (lockRow && lockRow.expires_at > nowTs && lockRow.locked_price_inr >= prod.min_price_inr) {
            unitPrice = lockRow.locked_price_inr;
            validLock = lockCode;
          }
        }

        totalInr += unitPrice * qty;
        resolved.push({ product_id: prod.id, name: prod.name, quantity: qty, unit_price_inr: unitPrice, lock_code: validLock });
      }

      const paymentStatus = paymentMethod === 'COD' ? 'COD_PENDING' : 'PAID';
      const orderInfo = db
        .prepare(
          `INSERT INTO orders
             (user_id, payment_method, payment_status, order_status, total_inr, shipping_name, shipping_phone, shipping_address, shipping_pincode, created_at)
           VALUES (?, ?, ?, 'CONFIRMED', ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          req.user!.sub,
          paymentMethod,
          paymentStatus,
          totalInr,
          shippingName,
          shippingPhone,
          shippingAddress,
          shippingPincode,
          nowTs,
        );
      const orderId = Number(orderInfo.lastInsertRowid);

      for (const line of resolved) {
        db.prepare('INSERT INTO order_items (order_id, product_id, quantity, unit_price_inr) VALUES (?, ?, ?, ?)').run(
          orderId,
          line.product_id,
          line.quantity,
          line.unit_price_inr,
        );
        db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(line.quantity, line.product_id);
        db.prepare(
          "INSERT INTO user_interactions (user_id, product_id, interaction_type, created_at) VALUES (?, ?, 'purchase', ?)",
        ).run(req.user!.sub, line.product_id, nowTs);
        if (line.lock_code) {
          db.prepare('UPDATE bargain_locks SET redeemed = 1 WHERE lock_code = ?').run(line.lock_code);
        }
      }

      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      res.status(201).json({
        order,
        items: resolved.map(({ product_id, name, quantity, unit_price_inr }) => ({
          product_id,
          name,
          quantity,
          unit_price_inr,
        })),
      });
    });

    // Customer Order History
    app.get('/api/orders/mine', requireAuth, (req: AuthedRequest, res) => {
      const orders = db
        .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
        .all(req.user!.sub) as Array<Record<string, unknown>>;
      for (const order of orders) {
        order.items = db
          .prepare(
            `SELECT oi.product_id, oi.quantity, oi.unit_price_inr, p.name, p.image_url
             FROM order_items oi
             JOIN products p ON p.id = oi.product_id
             WHERE oi.order_id = ?`,
          )
          .all(Number(order.id));
      }
      res.json({ orders });
    });

    // -------------------------------------------------------------------------
    // TIER 2: AI Bargaining Assistant (Backend Enforced min_price, Max 5 Rounds)
    // -------------------------------------------------------------------------
    const MAX_BARGAIN_ROUNDS = 5;
    const CONCESSION_CURVE = [0.35, 0.55, 0.74, 0.89, 1.0];

    function optionalUserId(req: Request): number | null {
      const auth = req.headers.authorization || '';
      if (!auth.startsWith('Bearer ')) return null;
      return verifyJwt(auth.slice(7).trim())?.sub ?? null;
    }

    function extractOfferInr(message: string): number | null {
      const cleaned = message.replace(/,/g, '');
      const matches = [...cleaned.matchAll(/(?:rs\.?|inr|₹)?\s*(\d{2,6})/gi)]
        .map((m) => Number(m[1]))
        .filter((n) => n >= 50 && n <= 500000);
      return matches.length > 0 ? matches[matches.length - 1] : null;
    }

    function createBargainLock(productId: number, userId: number | null, lockedPriceInr: number) {
      const lockCode = `TK-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      const now = new Date();
      const expires = new Date(now.getTime() + 15 * 60 * 1000);
      const expiresSql = expires.toISOString().slice(0, 19).replace('T', ' ');
      const nowSql = now.toISOString().slice(0, 19).replace('T', ' ');
      db.prepare(
        `INSERT INTO bargain_locks (lock_code, product_id, user_id, locked_price_inr, expires_at, redeemed, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
      ).run(lockCode, productId, userId, lockedPriceInr, expiresSql, nowSql);
      return {
        lock_code: lockCode,
        product_id: productId,
        locked_price_inr: lockedPriceInr,
        expires_at: expires.toISOString(),
      };
    }

    async function phraseBargainReply(
      productName: string,
      decision: 'ACCEPTED' | 'COUNTER' | 'FINAL_OFFER',
      mrp: number,
      userOffer: number,
      counterPrice: number,
      roundNum: number,
    ): Promise<{ reply: string; source: string }> {
      // SECURITY: min_price_inr is NEVER passed into this function or the Claude prompt.
      if (ANTHROPIC_API_KEY) {
        try {
          const response = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-api-key': ANTHROPIC_API_KEY,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model: CLAUDE_MODEL,
              max_tokens: 110,
              temperature: 0.4,
              messages: [
                {
                  role: 'user',
                  content: `You are TrustKart's friendly Indian shopping assistant negotiating on "${productName}" (MRP ₹${mrp}). The backend pricing engine decided: status=${decision}, customer_offer=₹${userOffer}, approved_price=₹${counterPrice}, round=${roundNum} of ${MAX_BARGAIN_ROUNDS}. Write a warm, respectful 1-2 sentence reply in INR (₹) using ONLY approved_price. Never promise lower.`,
                },
              ],
            }),
          });
          if (response.ok) {
            const data = (await response.json()) as { content?: Array<{ text?: string }> };
            const txt = data.content?.[0]?.text?.trim();
            if (txt) return { reply: txt, source: `claude (${CLAUDE_MODEL})` };
          }
        } catch {
          // Graceful rule-based fallback
        }
      }

      if (decision === 'ACCEPTED') {
        return {
          reply: `Deal! I can approve ${productName} for ₹${counterPrice.toLocaleString('en-IN')}. I've locked this price for the next 15 minutes.`,
          source: 'rule-based',
        };
      }
      if (decision === 'FINAL_OFFER') {
        return {
          reply: `₹${userOffer.toLocaleString('en-IN')} is below what we can sustain, and this is our final round (${roundNum}/${MAX_BARGAIN_ROUNDS}). The lowest I can offer is ₹${counterPrice.toLocaleString('en-IN')} — click Accept Deal to lock it for 15 minutes.`,
          source: 'rule-based',
        };
      }
      return {
        reply: `Thanks for offering ₹${userOffer.toLocaleString('en-IN')}! I can't go quite that low on ${productName} (MRP ₹${mrp.toLocaleString('en-IN')}), but I can meet you at ₹${counterPrice.toLocaleString('en-IN')}. Would that work? (Round ${roundNum}/${MAX_BARGAIN_ROUNDS})`,
        source: 'rule-based',
      };
    }

    app.post('/api/bargain/negotiate', async (req, res) => {
      const productId = Number(req.body?.product_id);
      const message = String(req.body?.message || '').trim();
      const sessionToken = req.body?.session_token ? String(req.body.session_token).trim() : null;
      const userId = optionalUserId(req);

      if (!Number.isInteger(productId) || !message) {
        res.status(400).json({ detail: 'Enter an offer message to negotiate.' });
        return;
      }

      const product = db
        .prepare('SELECT id, name, price_inr, min_price_inr, stock FROM products WHERE id = ?')
        .get(productId) as
        | { id: number; name: string; price_inr: number; min_price_inr: number; stock: number }
        | undefined;
      if (!product) {
        res.status(404).json({ detail: 'Product not found.' });
        return;
      }

      const mrp = product.price_inr;
      const floorPrice = product.min_price_inr; // Strictly enforced on backend
      const nowTs = nowSqlTimestamp();

      let session = sessionToken
        ? (db
            .prepare('SELECT * FROM bargain_sessions WHERE session_token = ? AND product_id = ?')
            .get(sessionToken, productId) as
            | {
                session_token: string;
                product_id: number;
                round_count: number;
                status: string;
                last_counter_inr: number | null;
              }
            | undefined)
        : undefined;

      if (!session) {
        const newTok = crypto.randomBytes(12).toString('hex');
        db.prepare(
          `INSERT INTO bargain_sessions (session_token, product_id, user_id, round_count, status, created_at, updated_at)
           VALUES (?, ?, ?, 0, 'OPEN', ?, ?)`,
        ).run(newTok, productId, userId, nowTs, nowTs);
        session = {
          session_token: newTok,
          product_id: productId,
          round_count: 0,
          status: 'OPEN',
          last_counter_inr: null,
        };
      }

      if (session.status === 'ACCEPTED') {
        res.status(400).json({ detail: 'This negotiation already has an accepted deal lock.' });
        return;
      }

      if (session.round_count >= MAX_BARGAIN_ROUNDS) {
        const finalPrice = session.last_counter_inr || floorPrice;
        res.json({
          session_token: session.session_token,
          round: MAX_BARGAIN_ROUNDS,
          max_rounds: MAX_BARGAIN_ROUNDS,
          status: 'FINAL_OFFER',
          counter_price_inr: finalPrice,
          reply: `You've reached the ${MAX_BARGAIN_ROUNDS}-round limit. Our final offer stands at ₹${finalPrice.toLocaleString('en-IN')}.`,
          source: 'rule-based',
          lock: null,
        });
        return;
      }

      const offer = extractOfferInr(message);
      if (offer === null) {
        const sampleOffer = Math.max(floorPrice, Math.round((mrp * 0.9) / 10) * 10);
        res.json({
          session_token: session.session_token,
          round: session.round_count,
          max_rounds: MAX_BARGAIN_ROUNDS,
          status: 'PROMPT_OFFER',
          counter_price_inr: session.last_counter_inr || mrp,
          reply: `Share a price in INR for ${product.name} (listed at ₹${mrp.toLocaleString('en-IN')}) — for example, "Can you do ₹${sampleOffer.toLocaleString('en-IN')}?"`,
          source: 'rule-based',
          lock: null,
        });
        return;
      }

      const nextRound = session.round_count + 1;
      const margin = Math.max(0, mrp - floorPrice);
      const rawStep = mrp - Math.round(margin * CONCESSION_CURVE[Math.min(nextRound - 1, CONCESSION_CURVE.length - 1)]);
      let stepCounter = Math.max(floorPrice, Math.round(rawStep / 10) * 10);
      if (session.last_counter_inr) {
        stepCounter = Math.max(floorPrice, Math.min(stepCounter, session.last_counter_inr));
      }

      let decision: 'ACCEPTED' | 'COUNTER' | 'FINAL_OFFER';
      let nextStatus: 'OPEN' | 'ACCEPTED' | 'EXHAUSTED';
      let counterPrice: number;
      let lockPayload: ReturnType<typeof createBargainLock> | null = null;

      if (offer >= stepCounter && offer >= floorPrice) {
        const approved = Math.min(offer, mrp);
        decision = 'ACCEPTED';
        nextStatus = 'ACCEPTED';
        counterPrice = approved;
        lockPayload = createBargainLock(productId, userId, approved);
      } else if (nextRound >= MAX_BARGAIN_ROUNDS) {
        if (offer >= floorPrice) {
          const approved = Math.min(offer, mrp);
          decision = 'ACCEPTED';
          nextStatus = 'ACCEPTED';
          counterPrice = approved;
          lockPayload = createBargainLock(productId, userId, approved);
        } else {
          decision = 'FINAL_OFFER';
          nextStatus = 'EXHAUSTED';
          counterPrice = floorPrice;
        }
      } else {
        decision = 'COUNTER';
        nextStatus = 'OPEN';
        counterPrice = stepCounter;
      }

      db.prepare(
        `UPDATE bargain_sessions
         SET round_count = ?, status = ?, last_offer_inr = ?, last_counter_inr = ?, updated_at = ?
         WHERE session_token = ?`,
      ).run(nextRound, nextStatus, offer, counterPrice, nowTs, session.session_token);

      const { reply, source } = await phraseBargainReply(
        product.name,
        decision,
        mrp,
        offer,
        counterPrice,
        nextRound,
      );
      res.json({
        session_token: session.session_token,
        round: nextRound,
        max_rounds: MAX_BARGAIN_ROUNDS,
        status: decision,
        counter_price_inr: counterPrice,
        reply,
        source,
        lock: lockPayload,
      });
    });

    app.post('/api/bargain/accept', (req, res) => {
      const sessionToken = String(req.body?.session_token || '').trim();
      const userId = optionalUserId(req);
      const session = db
        .prepare('SELECT * FROM bargain_sessions WHERE session_token = ?')
        .get(sessionToken) as { product_id: number; last_counter_inr: number | null } | undefined;
      if (!session || !session.last_counter_inr) {
        res.status(404).json({ detail: 'No active counter-offer found to accept.' });
        return;
      }
      const product = db
        .prepare('SELECT id, min_price_inr FROM products WHERE id = ?')
        .get(session.product_id) as { id: number; min_price_inr: number } | undefined;
      if (!product) {
        res.status(404).json({ detail: 'Product not found.' });
        return;
      }
      const approved = Math.max(product.min_price_inr, session.last_counter_inr);
      const lock = createBargainLock(product.id, userId, approved);
      db.prepare("UPDATE bargain_sessions SET status = 'ACCEPTED', updated_at = ? WHERE session_token = ?").run(
        nowSqlTimestamp(),
        sessionToken,
      );
      res.json({ status: 'ACCEPTED', lock });
    });

    // -------------------------------------------------------------------------
    // TIER 2: "Plan My Budget" Assistant (Claude JSON + Keyword Fallback)
    // -------------------------------------------------------------------------
    function extractBudgetInr(prompt: string): number {
      const cleaned = prompt.replace(/,/g, '');
      const tagged = cleaned.match(/(?:under|within|below|budget|rs\.?|inr|₹)\s*(\d{3,6})/i);
      if (tagged) return Math.max(800, Math.min(100000, Number(tagged[1])));
      const allNums = cleaned.match(/\b(\d{3,6})\b/g);
      if (allNums && allNums.length > 0) {
        return Math.max(800, Math.min(100000, Number(allNums[allNums.length - 1])));
      }
      return 5000;
    }

    function ruleBudgetAllocations(prompt: string, budgetInr: number) {
      const p = prompt.toLowerCase();
      if (/(hostel|dorm|pg\b|college room|semester)/.test(p)) {
        return {
          budget_inr: budgetInr,
          goal_summary: 'Essential Indian hostel room & late-night study setup',
          allocations: [
            { category: 'hostel essentials', share_pct: 55, reason: 'Core daily hostel utility with safe 6A power draw' },
            { category: 'electronics', share_pct: 30, reason: 'Dependable study & lecture electronics' },
            { category: 'home', share_pct: 15, reason: 'Comfortable everyday room upgrade' },
          ],
        };
      }
      if (/(gift|diwali|birthday|wedding|hamper|faculty)/.test(p)) {
        return {
          budget_inr: budgetInr,
          goal_summary: 'Thoughtful Indian artisanal gift curation',
          allocations: [
            { category: 'gifts', share_pct: 60, reason: 'Gift-ready boutique presentation box' },
            { category: 'accessories', share_pct: 40, reason: 'Refined everyday carry keepsake' },
          ],
        };
      }
      if (/(coding|desk|wfh|office|study|tech|laptop)/.test(p)) {
        return {
          budget_inr: budgetInr,
          goal_summary: 'Ergonomic coding & productivity desk kit',
          allocations: [
            { category: 'electronics', share_pct: 55, reason: 'Quiet, dependable coding peripherals' },
            { category: 'hostel essentials', share_pct: 25, reason: 'Ergonomic riser, warm study light & surge guard' },
            { category: 'accessories', share_pct: 20, reason: 'Clean cable & laptop protection' },
          ],
        };
      }
      if (/(fashion|outfit|interview|wardrobe|kurta|college wear)/.test(p)) {
        return {
          budget_inr: budgetInr,
          goal_summary: 'Understated Indian campus & interview wardrobe',
          allocations: [
            { category: 'fashion', share_pct: 65, reason: 'Breathable natural fabrics with clean drape' },
            { category: 'accessories', share_pct: 35, reason: 'Minimalist finishing accessories without loud logos' },
          ],
        };
      }
      return {
        budget_inr: budgetInr,
        goal_summary: 'Balanced high-trust everyday essentials bundle',
        allocations: [
          { category: 'hostel essentials', share_pct: 35, reason: 'High-value everyday practical essential' },
          { category: 'electronics', share_pct: 35, reason: 'Audited tech with dependable battery backup' },
          { category: 'home', share_pct: 30, reason: 'Calm, durable upgrade for your space' },
        ],
      };
    }

    app.post('/api/budget/plan', async (req, res) => {
      const prompt = String(req.body?.prompt || '').trim();
      if (prompt.length < 4) {
        res.status(400).json({ detail: 'Describe what you want to shop for and your INR budget.' });
        return;
      }

      const fallbackBudget = extractBudgetInr(prompt);
      let plan = ruleBudgetAllocations(prompt, fallbackBudget);
      let source = 'rule-based';

      if (ANTHROPIC_API_KEY) {
        try {
          const response = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-api-key': ANTHROPIC_API_KEY,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model: CLAUDE_MODEL,
              max_tokens: 320,
              temperature: 0.2,
              messages: [
                {
                  role: 'user',
                  content: `Return strict JSON ONLY with keys: budget_inr (integer), goal_summary (short string), and allocations (array of 2-4 objects with category from ['electronics','fashion','home','hostel essentials','gifts','accessories'], share_pct integer summing to 100, and reason string).\n\nShopper request: ${prompt}`,
                },
              ],
            }),
          });
          if (response.ok) {
            const data = (await response.json()) as { content?: Array<{ text?: string }> };
            const raw = data.content?.[0]?.text?.trim() || '';
            const match = raw.match(/\{[\s\S]*\}/);
            if (match) {
              const parsed = JSON.parse(match[0]);
              if (Array.isArray(parsed.allocations) && parsed.allocations.length > 0) {
                plan = {
                  budget_inr: Number(parsed.budget_inr) || fallbackBudget,
                  goal_summary: String(parsed.goal_summary || plan.goal_summary),
                  allocations: parsed.allocations,
                };
                source = `claude (${CLAUDE_MODEL})`;
              }
            }
          }
        } catch {
          // Rule-based fallback already set
        }
      }

      const budgetInr = Math.max(500, Math.round(Number(plan.budget_inr) || fallbackBudget));
      const allProducts = (
        db
          .prepare('SELECT * FROM products WHERE stock > 0 ORDER BY trust_score DESC, price_inr ASC')
          .all() as Array<Record<string, unknown>>
      ).map(stripMinPrice);

      const selected: Array<{ product: Record<string, unknown>; reason: string }> = [];
      const usedIds = new Set<number>();
      let spent = 0;

      for (const alloc of plan.allocations) {
        const cat = String(alloc.category || '').toLowerCase();
        const sharePct = Math.max(10, Math.min(100, Number(alloc.share_pct) || 33));
        const reason = String(alloc.reason || 'High-trust pick within your budget');
        const catCap = Math.round(budgetInr * (sharePct / 100));
        let catSpent = 0;

        const catItems = allProducts.filter(
          (p) => String(p.category).toLowerCase() === cat && !usedIds.has(Number(p.id)),
        );
        for (const prod of catItems) {
          const price = Number(prod.price_inr);
          if (spent + price <= budgetInr && (catSpent + price <= catCap * 1.15 || catSpent === 0)) {
            selected.push({
              product: prod,
              reason: `${reason} (Trust ${prod.trust_score}/100).`,
            });
            usedIds.add(Number(prod.id));
            spent += price;
            catSpent += price;
            if (selected.length >= 6) break;
          }
        }
      }

      res.json({
        budget_inr: budgetInr,
        total_inr: spent,
        remaining_inr: Math.max(0, budgetInr - spent),
        goal_summary: plan.goal_summary,
        source,
        items: selected,
      });
    });

    // -------------------------------------------------------------------------
    // TIER 2: Explainable Hybrid Recommender (TF-IDF Content + Item-Item CF)
    // -------------------------------------------------------------------------
    app.post('/api/interactions/view', (req, res) => {
      const userId = optionalUserId(req);
      const productId = Number(req.body?.product_id);
      if (!userId || !Number.isInteger(productId)) {
        res.json({ recorded: false });
        return;
      }
      db.prepare(
        "INSERT INTO user_interactions (user_id, product_id, interaction_type, created_at) VALUES (?, ?, 'view', ?)",
      ).run(userId, productId, nowSqlTimestamp());
      res.json({ recorded: true });
    });

    app.get('/api/recommendations', (req, res) => {
      const productIdParam = req.query.product_id ? Number(req.query.product_id) : null;
      const recentParam = String(req.query.recent_ids || '');
      const limit = Math.max(1, Math.min(8, Number(req.query.limit) || 4));
      const userId = optionalUserId(req);

      const products = db.prepare('SELECT * FROM products').all() as Array<Record<string, unknown>>;
      const interactions = db
        .prepare('SELECT user_id, product_id, interaction_type FROM user_interactions')
        .all() as Array<{ user_id: number; product_id: number; interaction_type: string }>;

      let anchors: number[] = [];
      let mode: 'product' | 'history' = 'product';
      if (productIdParam && Number.isInteger(productIdParam)) {
        anchors = [productIdParam];
      } else {
        mode = 'history';
        anchors = recentParam
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n) && n > 0);
        if (anchors.length === 0 && userId) {
          const hist = db
            .prepare('SELECT product_id FROM user_interactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 4')
            .all(userId) as Array<{ product_id: number }>;
          anchors = hist.map((h) => h.product_id);
        }
      }

      if (anchors.length === 0) {
        res.json({ recommendations: [] });
        return;
      }

      // 1. TF-IDF Content Similarity
      const tokenize = (txt: string) =>
        txt
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length > 2);

      const docs = products.map((p) =>
        tokenize(`${p.category} ${p.category} ${p.brand} ${p.name} ${p.description}`),
      );
      const df = new Map<string, number>();
      for (const toks of docs) {
        for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
      }
      const nDocs = Math.max(1, docs.length);
      const vectors = new Map<number, { map: Map<string, number>; norm: number }>();
      products.forEach((p, idx) => {
        const tf = new Map<string, number>();
        for (const t of docs[idx]) tf.set(t, (tf.get(t) || 0) + 1);
        const total = Math.max(1, docs[idx].length);
        const map = new Map<string, number>();
        let sq = 0;
        for (const [term, count] of tf.entries()) {
          const idf = Math.log((1 + nDocs) / (1 + (df.get(term) || 0))) + 1;
          const val = (count / total) * idf;
          map.set(term, val);
          sq += val * val;
        }
        vectors.set(Number(p.id), { map, norm: Math.sqrt(sq) || 1 });
      });

      const contentCosine = (idA: number, idB: number) => {
        const a = vectors.get(idA);
        const b = vectors.get(idB);
        if (!a || !b) return 0;
        let dot = 0;
        for (const [t, val] of a.map.entries()) {
          const vb = b.map.get(t);
          if (vb) dot += val * vb;
        }
        return dot / (a.norm * b.norm);
      };

      // 2. Item-Item Collaborative Filtering Cosine Similarity
      const itemUsers = new Map<number, Map<number, number>>();
      for (const row of interactions) {
        const weight = row.interaction_type === 'purchase' ? 2.0 : 1.0;
        if (!itemUsers.has(row.product_id)) itemUsers.set(row.product_id, new Map());
        const umap = itemUsers.get(row.product_id)!;
        umap.set(row.user_id, Math.max(umap.get(row.user_id) || 0, weight));
      }
      const itemNorms = new Map<number, number>();
      for (const [pid, umap] of itemUsers.entries()) {
        let sq = 0;
        for (const w of umap.values()) sq += w * w;
        itemNorms.set(pid, Math.sqrt(sq) || 1);
      }
      const collabCosine = (idA: number, idB: number) => {
        const uA = itemUsers.get(idA);
        const uB = itemUsers.get(idB);
        if (!uA || !uB) return 0;
        let dot = 0;
        for (const [uid, wA] of uA.entries()) {
          const wB = uB.get(uid);
          if (wB) dot += wA * wB;
        }
        return dot / ((itemNorms.get(idA) || 1) * (itemNorms.get(idB) || 1));
      };

      const byId = new Map<number, Record<string, unknown>>();
      for (const p of products) byId.set(Number(p.id), p);
      const validAnchors = anchors.filter((id) => byId.has(id));
      const anchorSet = new Set(validAnchors);

      const ranked: Array<{
        product: Record<string, unknown>;
        reason: string;
        signal: string;
        score: number;
      }> = [];

      for (const prod of products) {
        const cid = Number(prod.id);
        if (anchorSet.has(cid) || Number(prod.stock) <= 0) continue;

        let bestScore = -1;
        let bestAnchorId = validAnchors[0];
        let bestContent = 0;
        let bestCollab = 0;

        for (const aid of validAnchors) {
          const cSim = contentCosine(aid, cid);
          const cfSim = collabCosine(aid, cid);
          const sameCatBoost = prod.category === byId.get(aid)!.category ? 0.08 : 0;
          const trustBonus = (Number(prod.trust_score) / 100) * 0.12;
          const blended = 0.52 * cSim + 0.48 * cfSim + sameCatBoost + trustBonus;
          if (blended > bestScore) {
            bestScore = blended;
            bestAnchorId = aid;
            bestContent = cSim;
            bestCollab = cfSim;
          }
        }

        const anchorName = String(byId.get(bestAnchorId)!.name);
        let reason: string;
        let signal: string;
        if (mode === 'history') {
          if (bestCollab >= 0.25 && bestContent >= 0.15) {
            reason = `Because you viewed ${anchorName} — frequently paired by similar shoppers`;
            signal = 'Content + Collaborative';
          } else if (bestCollab >= 0.25) {
            reason = `Because you viewed ${anchorName} — popular co-purchase in similar baskets`;
            signal = 'Collaborative Filtering';
          } else {
            reason = `Because you viewed ${anchorName} — close match in category & specs`;
            signal = 'Content Similarity';
          }
        } else {
          if (bestCollab >= 0.25 && bestContent >= 0.15) {
            reason = `Frequently bought with ${anchorName} & closely matched specs`;
            signal = 'Content + Collaborative';
          } else if (bestCollab >= 0.25) {
            reason = `Shoppers who viewed ${anchorName} also chose this`;
            signal = 'Collaborative Filtering';
          } else {
            reason = `Similar category and everyday utility to ${anchorName}`;
            signal = 'Content Similarity';
          }
        }

        ranked.push({
          product: stripMinPrice(prod),
          reason,
          signal,
          score: Number(bestScore.toFixed(4)),
        });
      }

      ranked.sort((a, b) => b.score - a.score || Number(b.product.trust_score) - Number(a.product.trust_score));
      res.json({ recommendations: ranked.slice(0, limit) });
    });

    // Admin Endpoints (strictly admin role; includes min_price_inr)
    app.get('/api/admin/products', requireAdmin, (_req, res) => {
      const products = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
      res.json({ products });
    });

    app.post('/api/admin/products', requireAdmin, (req, res) => {
      const name = String(req.body?.name || '').trim();
      const category = String(req.body?.category || '').trim().toLowerCase();
      const brand = String(req.body?.brand || '').trim();
      const description = String(req.body?.description || '').trim();
      const priceInr = Number(req.body?.price_inr);
      const minPriceInr = Number(req.body?.min_price_inr);
      const stock = Number(req.body?.stock);

      if (name.length < 3 || brand.length < 2 || description.length < 10) {
        res.status(400).json({ detail: 'Enter valid product name, brand, and description.' });
        return;
      }
      if (!Number.isFinite(priceInr) || !Number.isFinite(minPriceInr) || priceInr < 50 || minPriceInr < 50 || minPriceInr > priceInr) {
        res.status(400).json({ detail: 'Price and hidden min_price must be >= ₹50, with min_price <= price.' });
        return;
      }
      if (!Number.isInteger(stock) || stock < 0) {
        res.status(400).json({ detail: 'Stock must be a non-negative integer.' });
        return;
      }

      const imageUrl = sanitizeImageUrl(req.body?.image_url, category);
      const info = db
        .prepare(
          `INSERT INTO products (name, category, brand, description, price_inr, min_price_inr, stock, image_url, trust_score, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 80, ?)`,
        )
        .run(name, category, brand, description, Math.round(priceInr), Math.round(minPriceInr), stock, imageUrl, nowSqlTimestamp());

      const created = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(info.lastInsertRowid));
      res.status(201).json({ product: created });
    });

    app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
      const productId = Number(req.params.id);
      const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
      if (!existing) {
        res.status(404).json({ detail: 'Product not found.' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const category = String(req.body?.category || '').trim().toLowerCase();
      const brand = String(req.body?.brand || '').trim();
      const description = String(req.body?.description || '').trim();
      const priceInr = Number(req.body?.price_inr);
      const minPriceInr = Number(req.body?.min_price_inr);
      const stock = Number(req.body?.stock);

      if (name.length < 3 || brand.length < 2 || description.length < 10) {
        res.status(400).json({ detail: 'Enter valid product name, brand, and description.' });
        return;
      }
      if (!Number.isFinite(priceInr) || !Number.isFinite(minPriceInr) || minPriceInr > priceInr || minPriceInr < 50) {
        res.status(400).json({ detail: 'Hidden min_price must be >= ₹50 and <= display price.' });
        return;
      }
      const imageUrl = sanitizeImageUrl(req.body?.image_url, category);
      db.prepare(
        `UPDATE products
         SET name = ?, category = ?, brand = ?, description = ?, price_inr = ?, min_price_inr = ?, stock = ?, image_url = ?
         WHERE id = ?`,
      ).run(name, category, brand, description, Math.round(priceInr), Math.round(minPriceInr), Math.round(stock), imageUrl, productId);

      const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      res.json({ product: updated });
    });

    app.get('/api/admin/orders', requireAdmin, (_req, res) => {
      const orders = db
        .prepare(
          `SELECT o.*, u.email AS customer_email
           FROM orders o
           JOIN users u ON u.id = o.user_id
           ORDER BY o.created_at DESC`,
        )
        .all() as Array<Record<string, unknown>>;
      for (const order of orders) {
        order.items = db
          .prepare(
            `SELECT oi.product_id, oi.quantity, oi.unit_price_inr, p.name
             FROM order_items oi
             JOIN products p ON p.id = oi.product_id
             WHERE oi.order_id = ?`,
          )
          .all(Number(order.id));
      }
      res.json({ orders });
    });

    app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
      const orderId = Number(req.params.id);
      const status = String(req.body?.order_status || '').toUpperCase();
      if (!['CONFIRMED', 'SHIPPED', 'DELIVERED'].includes(status)) {
        res.status(400).json({ detail: 'Order status must be CONFIRMED, SHIPPED, or DELIVERED.' });
        return;
      }
      db.prepare('UPDATE orders SET order_status = ? WHERE id = ?').run(status, orderId);
      const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      if (!updated) {
        res.status(404).json({ detail: 'Order not found.' });
        return;
      }
      res.json({ order: updated });
    });

    app.patch('/api/admin/products/:id/restock', requireAdmin, (req, res) => {
      const productId = Number(req.params.id);
      const delta = Math.max(1, Math.min(500, Math.round(Number(req.body?.delta ?? 20))));
      const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
      if (!existing) {
        res.status(404).json({ detail: 'Product not found.' });
        return;
      }
      db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(delta, productId);
      const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      res.json({ product: updated });
    });

    // TIER 3: Admin Insights (3-Day Moving Average + OLS Linear Regression Forecast, Top Sellers, Low-Stock Alerts)
    app.get('/api/admin/insights', requireAdmin, (_req, res) => {
      const orders = db
        .prepare('SELECT id, total_inr, created_at FROM orders ORDER BY created_at ASC')
        .all() as Array<{ id: number; total_inr: number; created_at: string }>;
      const orderItems = db
        .prepare(
          `SELECT oi.product_id, oi.quantity, oi.unit_price_inr, o.created_at,
                  p.name, p.brand, p.category, p.trust_score, p.stock
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           JOIN products p ON p.id = oi.product_id`,
        )
        .all() as Array<{
        product_id: number;
        quantity: number;
        unit_price_inr: number;
        created_at: string;
        name: string;
        brand: string;
        category: string;
        trust_score: number;
        stock: number;
      }>;
      const lowStock = db
        .prepare(
          `SELECT id, name, brand, category, price_inr, stock, trust_score
           FROM products
           WHERE stock <= 15
           ORDER BY stock ASC, trust_score DESC`,
        )
        .all();

      const formatDayKey = (dt: Date) => dt.toISOString().slice(0, 10);
      const formatLabel = (dt: Date) =>
        dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });

      let latestMs = Date.now();
      if (orders.length > 0) {
        latestMs = Math.max(
          ...orders.map((o) => Date.parse(`${String(o.created_at).slice(0, 10)}T00:00:00Z`) || Date.now()),
        );
      }
      const latestDate = new Date(latestMs);

      const dateKeys: string[] = [];
      const revByDay = new Map<string, number>();
      const unitsByDay = new Map<string, number>();
      for (let i = 29; i >= 0; i--) {
        const dt = new Date(latestDate.getTime() - i * 86400 * 1000);
        const key = formatDayKey(dt);
        dateKeys.push(key);
        revByDay.set(key, 0);
        unitsByDay.set(key, 0);
      }

      for (const o of orders) {
        const d = String(o.created_at).slice(0, 10);
        if (revByDay.has(d)) revByDay.set(d, (revByDay.get(d) || 0) + Number(o.total_inr));
      }
      for (const it of orderItems) {
        const d = String(it.created_at).slice(0, 10);
        if (unitsByDay.has(d)) unitsByDay.set(d, (unitsByDay.get(d) || 0) + Number(it.quantity));
      }

      const revs = dateKeys.map((d) => revByDay.get(d) || 0);
      const n = revs.length;
      const dailySales = dateKeys.map((d, idx) => {
        const start = Math.max(0, idx - 2);
        const slice = revs.slice(start, idx + 1);
        const ma3 = Math.round(slice.reduce((s, v) => s + v, 0) / slice.length);
        return {
          date: d,
          label: formatLabel(new Date(`${d}T00:00:00Z`)),
          revenue_inr: revs[idx],
          units: unitsByDay.get(d) || 0,
          moving_avg_3d: ma3,
        };
      });

      // OLS Linear Regression: y = slope * x + intercept
      const meanX = (n - 1) / 2;
      const meanY = revs.reduce((s, v) => s + v, 0) / n;
      let num = 0;
      let den = 0;
      for (let i = 0; i < n; i++) {
        num += (i - meanX) * (revs[i] - meanY);
        den += (i - meanX) * (i - meanX);
      }
      const slope = den > 0 ? num / den : 0;
      const intercept = meanY - slope * meanX;

      const forecastDays = Array.from({ length: 7 }, (_, idx) => {
        const k = idx + 1;
        const fdate = new Date(latestDate.getTime() + k * 86400 * 1000);
        const predicted = Math.max(0, Math.round(slope * (n - 1 + k) + intercept));
        return {
          date: formatDayKey(fdate),
          label: formatLabel(fdate),
          predicted_revenue_inr: predicted,
        };
      });

      const sellerMap = new Map<
        number,
        {
          product_id: number;
          name: string;
          brand: string;
          category: string;
          trust_score: number;
          stock: number;
          units_sold: number;
          revenue_inr: number;
        }
      >();
      for (const it of orderItems) {
        const existing = sellerMap.get(it.product_id) || {
          product_id: it.product_id,
          name: it.name,
          brand: it.brand,
          category: it.category,
          trust_score: it.trust_score,
          stock: it.stock,
          units_sold: 0,
          revenue_inr: 0,
        };
        existing.units_sold += Number(it.quantity);
        existing.revenue_inr += Number(it.quantity) * Number(it.unit_price_inr);
        sellerMap.set(it.product_id, existing);
      }
      const topSellers = Array.from(sellerMap.values())
        .sort((a, b) => b.units_sold - a.units_sold || b.revenue_inr - a.revenue_inr)
        .slice(0, 6);

      res.json({
        total_30d_revenue_inr: revs.reduce((s, v) => s + v, 0),
        total_30d_units: Array.from(unitsByDay.values()).reduce((s, v) => s + v, 0),
        projected_7d_revenue_inr: forecastDays.reduce((s, d) => s + d.predicted_revenue_inr, 0),
        slope_per_day_inr: Number(slope.toFixed(1)),
        daily_sales: dailySales,
        forecast_days: forecastDays,
        top_sellers: topSellers,
        low_stock_alerts: lowStock,
        low_stock_threshold: 15,
      });
    });
  }

  // Mount Vite dev middleware in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[TrustKart] Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[TrustKart] Startup failure:', err);
  process.exit(1);
});
