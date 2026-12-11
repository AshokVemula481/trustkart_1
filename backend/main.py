"""
TrustKart FastAPI Backend (Tier 1: Core Shop, Auth, Fuzzy Search, Trust Score & Review Summary)
-----------------------------------------------------------------------------------------------
Run locally:
  uvicorn backend.main:app --reload --port 8000

Security & Architecture Highlights (for Viva):
  1. Passwords hashed with salted scrypt (hashlib.scrypt) - never stored in plaintext.
  2. Stateless JWT Bearer authentication with role-based access control ('customer' | 'admin').
  3. Product `min_price_inr` is strictly stripped from all public/customer API responses.
  4. All SQL queries are parameterized to prevent SQL injection.
  5. Anthropic Claude API is invoked ONLY on the server using env vars (`ANTHROPIC_API_KEY`,
     `CLAUDE_MODEL`), with an automatic deterministic keyword-frequency fallback.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "ml"))

load_dotenv(ROOT_DIR / ".env")

DB_ENGINE = os.getenv("DB_ENGINE", "sqlite").lower()
SQLITE_PATH = Path(os.getenv("SQLITE_PATH", str(ROOT_DIR / "db" / "trustkart.db")))
if not SQLITE_PATH.is_absolute():
    SQLITE_PATH = ROOT_DIR / SQLITE_PATH

JWT_SECRET = os.getenv("JWT_SECRET") or secrets.token_hex(32)
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "").strip()
CLAUDE_MODEL = os.getenv("CLAUDE_MODEL", "claude-3-5-haiku-latest").strip()
ADMIN_PASSWORD_ENV = os.getenv("ADMIN_PASSWORD", "").strip()

app = FastAPI(title="TrustKart API", version="1.0.0")

# Explicit local origins (never wildcard '*' on authenticated endpoints)
ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


# ------------------------------------------------------------------------------
# Database Helpers (SQLite default + MySQL via .env)
# ------------------------------------------------------------------------------
def get_conn():
    if DB_ENGINE == "mysql":
        import pymysql

        return pymysql.connect(
            host=os.getenv("MYSQL_HOST", "127.0.0.1"),
            port=int(os.getenv("MYSQL_PORT", "3306")),
            user=os.getenv("MYSQL_USER", "root"),
            password=os.getenv("MYSQL_PASSWORD", ""),
            database=os.getenv("MYSQL_DATABASE", "trustkart"),
            cursorclass=pymysql.cursors.DictCursor,
        )
    conn = sqlite3.connect(str(SQLITE_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def q(sql: str) -> str:
    """Adapt SQLite '?' placeholders to MySQL '%s' when DB_ENGINE=mysql."""
    return sql.replace("?", "%s") if DB_ENGINE == "mysql" else sql


def fetch_all(conn, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
    cur = conn.cursor()
    cur.execute(q(sql), params)
    return [dict(r) for r in cur.fetchall()]


def fetch_one(conn, sql: str, params: tuple = ()) -> dict[str, Any] | None:
    cur = conn.cursor()
    cur.execute(q(sql), params)
    row = cur.fetchone()
    return dict(row) if row else None


# ------------------------------------------------------------------------------
# Password Hashing (scrypt) & JWT Helpers
# ------------------------------------------------------------------------------
def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1)
    return f"scrypt${salt}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash or not stored_hash.startswith("scrypt$"):
        return False
    _, salt, expected_hex = stored_hash.split("$", 2)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1)
    return hmac.compare_digest(derived.hex(), expected_hex)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def create_jwt(user: dict[str, Any], ttl_seconds: int = 86400 * 3) -> str:
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    payload = _b64url(
        json.dumps(
            {
                "sub": user["id"],
                "name": user["name"],
                "email": user["email"],
                "role": user["role"],
                "exp": int(time.time()) + ttl_seconds,
            }
        ).encode("utf-8")
    )
    sig = hmac.new(JWT_SECRET.encode("utf-8"), f"{header}.{payload}".encode("utf-8"), hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url(sig)}"


def decode_jwt(token: str) -> dict[str, Any]:
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=401, detail="Invalid authentication token.")
    header, payload, sig = parts
    expected = _b64url(
        hmac.new(JWT_SECRET.encode("utf-8"), f"{header}.{payload}".encode("utf-8"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig, expected):
        raise HTTPException(status_code=401, detail="Authentication signature mismatch.")
    claims = json.loads(_b64url_decode(payload).decode("utf-8"))
    if claims.get("exp", 0) < int(time.time()):
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    return claims


def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    return decode_jwt(authorization.split(" ", 1)[1].strip())


def require_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin permissions required.")
    return user


# ------------------------------------------------------------------------------
# Fuzzy Matching (Levenshtein Edit Distance + Token Overlap for Typo Tolerance)
# ------------------------------------------------------------------------------
def levenshtein(a: str, b: str) -> int:
    if len(a) < len(b):
        return levenshtein(b, a)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


# ------------------------------------------------------------------------------
# TIER 3: Hindi & Hinglish Product Keyword Dictionary (Devanagari + Romanized)
# ------------------------------------------------------------------------------
HINDI_TO_ENGLISH_DICT: dict[str, str] = {
    # Devanagari Hindi
    "जूता": "sneakers shoes",
    "जूते": "sneakers shoes",
    "चश्मा": "sunglasses",
    "धूप का चश्मा": "sunglasses",
    "घड़ी": "watch",
    "लैंप": "lamp",
    "रोशनी": "lamp",
    "केतली": "kettle",
    "बस्ता": "backpack",
    "बैग": "backpack tote",
    "कुर्ता": "kurta",
    "कमीज": "shirt",
    "शर्ट": "shirt",
    "तकिया": "pillow",
    "चादर": "bedsheet",
    "बटुआ": "wallet",
    "पर्स": "wallet",
    "बेल्ट": "belt",
    "उपहार": "gift",
    "तोहफा": "gift",
    "हेडफोन": "headphones",
    "ईयरबड्स": "earbuds",
    "स्पीकर": "speaker",
    "बोतल": "bottle flask",
    "पानी की बोतल": "bottle",
    "चाय": "tea chai",
    "कॉफी": "coffee",
    "कलम": "pen",
    "पेन": "pen",
    "प्रेस": "iron",
    "इस्त्री": "iron",
    "कीबोर्ड": "keyboard",
    "माउस": "mouse",
    "पावर बैंक": "power bank",
    "चार्जर": "charger",
    "मोमबत्ती": "candle",
    "दिया": "diya",
    "कप": "mug",
    "कालीन": "rug",
    "डायरी": "planner",
    "हॉस्टल": "hostel",
    "इलेक्ट्रॉनिक्स": "electronics",
    "कपड़े": "fashion kurta shirt",
    # Romanized Hinglish
    "joota": "sneakers shoes",
    "jute": "sneakers shoes",
    "jootey": "sneakers shoes",
    "chashma": "sunglasses",
    "ghadi": "watch",
    "ghari": "watch",
    "ketli": "kettle",
    "basta": "backpack",
    "takiya": "pillow",
    "chadar": "bedsheet",
    "batua": "wallet",
    "tohfa": "gift",
    "uphaar": "gift",
    "botal": "bottle flask",
    "paani": "bottle",
    "roshni": "lamp",
    "kalam": "pen",
    "istri": "iron",
    "kapde": "fashion kurta shirt",
    "kameez": "shirt",
    "mombatti": "candle",
    "diya": "diya",
    "chai": "tea chai",
    "garam": "kettle flask",
    "sasta": "",
    "accha": "",
    "dikhao": "",
    "chahiye": "",
}


def translate_hindi_query(raw_query: str) -> tuple[str, str | None]:
    """
    Translates Devanagari Hindi or Romanized Hinglish product words into English
    catalog keywords before running Levenshtein fuzzy search.
    Returns (effective_query, translated_query_or_none).
    """
    cleaned = raw_query.strip()
    if not cleaned:
        return "", None

    working = cleaned.lower()
    changed = False

    # First replace multi-word Hindi phrases
    for phrase, eng in sorted(HINDI_TO_ENGLISH_DICT.items(), key=lambda kv: -len(kv[0])):
        if " " in phrase and phrase in working:
            working = working.replace(phrase, f" {eng} ")
            changed = True

    tokens = re.split(r"[\s,।|?!/]+", working)
    out_tokens: list[str] = []
    for tok in tokens:
        if not tok:
            continue
        if tok in HINDI_TO_ENGLISH_DICT:
            mapped = HINDI_TO_ENGLISH_DICT[tok]
            changed = True
            if mapped:
                out_tokens.append(mapped)
        else:
            out_tokens.append(tok)

    translated = " ".join(out_tokens).strip()
    if changed and translated and translated != cleaned.lower():
        return translated, translated
    return cleaned, None


def fuzzy_match_score(query_text: str, product: dict[str, Any]) -> float:
    query_tokens = [t for t in re.sub(r"[^a-z0-9\s]", " ", query_text.lower()).split() if len(t) >= 2]
    if not query_tokens:
        return 1.0
    haystack = f"{product['name']} {product['brand']} {product['category']} {product['description']}".lower()
    hay_tokens = list(set(re.sub(r"[^a-z0-9\s]", " ", haystack).split()))

    score = 0.0
    for qt in query_tokens:
        if qt in haystack:
            score += 1.0
            continue
        best = 0.0
        for ht in hay_tokens:
            if abs(len(ht) - len(qt)) > 2:
                continue
            dist = levenshtein(qt, ht)
            sim = 1.0 - dist / max(len(qt), len(ht))
            if sim > best:
                best = sim
        if best >= 0.68:
            score += best
    return score / len(query_tokens)


# ------------------------------------------------------------------------------
# Review Summary: Anthropic Claude API with Rule-Based Keyword Fallback
# ------------------------------------------------------------------------------
PRO_KEYWORDS = [
    ("battery", "Dependable battery backup for daily sessions"),
    ("build", "Sturdy, well-finished build quality"),
    ("fabric", "Breathable fabric with neat stitching"),
    ("comfortable", "Comfortable for extended everyday use"),
    ("compact", "Compact footprint suited to hostels and flats"),
    ("packaging", "Clean, gift-ready protective packaging"),
    ("matte", "Refined matte finish without loud branding"),
    ("fast", "Quick heating or responsive everyday performance"),
    ("value", "Strong reliability for its INR price bracket"),
]

CON_KEYWORDS = [
    ("short", "Power cord or cable length feels slightly short"),
    ("heavy", "Slightly heavier than ultralight travel alternatives"),
    ("heavier", "Slightly heavier than ultralight travel alternatives"),
    ("snug", "Fit or storage slots feel snug when fully packed"),
    ("warm", "Can get mildly warm during extended fast charging"),
    ("slow", "Takes slightly longer when filled to maximum capacity"),
    ("smaller", "Compact capacity may feel tight for large families"),
    ("stiff", "Needs a brief break-in period before softening"),
    ("scuff", "Outer matte finish can show minor marks without care"),
    ("latency", "Noticeable wireless delay for competitive gaming"),
]


def rule_based_review_summary(product_name: str, genuine_reviews: list[dict[str, Any]]) -> dict[str, Any]:
    if not genuine_reviews:
        return {
            "source": "rule-based",
            "genuine_count": 0,
            "pros": ["Not enough verified reviews yet to list confirmed strengths."],
            "cons": ["Hold off or compare alternatives until verified buyers share detailed feedback."],
            "who_should_not_buy": "Shoppers who require peer-verified buyer feedback before purchasing.",
        }

    combined = " ".join(r["review_text"].lower() for r in genuine_reviews)
    pros: list[str] = []
    for kw, line in PRO_KEYWORDS:
        if kw in combined and line not in pros:
            pros.append(line)
        if len(pros) >= 3:
            break
    if not pros:
        pros = [
            f"Consistent satisfaction across {len(genuine_reviews)} verified buyer reviews",
            "Matches advertised specifications cleanly",
        ]

    cons: list[str] = []
    for kw, line in CON_KEYWORDS:
        if kw in combined and line not in cons:
            cons.append(line)
        if len(cons) >= 3:
            break
    if not cons:
        cons = ["Few recurring flaws reported, though careful daily handling is advised"]

    low_reviews = [r for r in genuine_reviews if r["rating"] <= 3]
    if "family" in combined or "smaller" in combined:
        avoid = "Large families needing bulk capacity rather than 1–2 person daily utility."
    elif "gamer" in combined or "latency" in combined:
        avoid = "Competitive low-latency gamers or professional studio audio editors."
    elif "cord" in combined or "short" in combined:
        avoid = "Buyers who do not have a wall socket or extension board close to their desk."
    elif "break in" in combined or "snug" in combined:
        avoid = "Shoppers looking for an oversized or ultra-loose fit out of the box."
    elif low_reviews:
        avoid = "Power users expecting heavy-duty commercial performance beyond everyday student or home use."
    else:
        avoid = f"Bargain hunters looking purely for the cheapest unbranded alternative to {product_name}."

    return {
        "source": "rule-based",
        "genuine_count": len(genuine_reviews),
        "pros": pros,
        "cons": cons,
        "who_should_not_buy": avoid,
    }


def generate_review_summary(product_name: str, genuine_reviews: list[dict[str, Any]]) -> dict[str, Any]:
    if not genuine_reviews:
        return rule_based_review_summary(product_name, genuine_reviews)

    if ANTHROPIC_API_KEY:
        try:
            import anthropic

            client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
            snippets = "\n".join(
                f"- ({r['rating']}/5) {r['review_text']}" for r in genuine_reviews[:12]
            )
            prompt = (
                f"Summarize ONLY these verified genuine Indian customer reviews for '{product_name}'. "
                "Return strict JSON with keys: pros (array of 3 concise strings), cons (array of 2-3 concise strings), "
                "and who_should_not_buy (1 honest sentence).\n\nReviews:\n" + snippets
            )
            resp = client.messages.create(
                model=CLAUDE_MODEL,
                max_tokens=360,
                temperature=0.2,
                messages=[{"role": "user", "content": prompt}],
            )
            raw = resp.content[0].text.strip()
            match = re.search(r"\{.*\}", raw, re.DOTALL)
            parsed = json.loads(match.group(0) if match else raw)
            return {
                "source": f"claude ({CLAUDE_MODEL})",
                "genuine_count": len(genuine_reviews),
                "pros": list(parsed.get("pros", []))[:4],
                "cons": list(parsed.get("cons", []))[:4],
                "who_should_not_buy": str(parsed.get("who_should_not_buy", "")),
            }
        except Exception:
            # Automatic graceful fallback if API key is invalid, offline, or rate-limited
            pass

    return rule_based_review_summary(product_name, genuine_reviews)


def strip_min_price(product: dict[str, Any]) -> dict[str, Any]:
    """Security boundary: NEVER leak hidden min_price_inr to customer responses."""
    return {k: v for k, v in product.items() if k != "min_price_inr"}


# ------------------------------------------------------------------------------
# Pydantic Request Schemas
# ------------------------------------------------------------------------------
class SignupBody(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=190)
    password: str = Field(..., min_length=6, max_length=128)


class LoginBody(BaseModel):
    email: str
    password: str


class ClaimAdminBody(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=190)
    password: str = Field(..., min_length=6, max_length=128)


class ReviewCreateBody(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    review_text: str = Field(..., min_length=4, max_length=1500)


class OrderItemInput(BaseModel):
    product_id: int
    quantity: int = Field(..., ge=1, le=20)
    bargain_lock_code: str | None = None


class OrderCreateBody(BaseModel):
    items: list[OrderItemInput] = Field(..., min_length=1)
    payment_method: str = Field(..., pattern="^(UPI|CARD|COD)$")
    shipping_name: str = Field(..., min_length=2, max_length=120)
    shipping_phone: str = Field(..., min_length=10, max_length=15)
    shipping_address: str = Field(..., min_length=8, max_length=400)
    shipping_pincode: str = Field(..., pattern="^[0-9]{6}$")


class ProductUpsertBody(BaseModel):
    name: str = Field(..., min_length=3, max_length=180)
    category: str = Field(..., min_length=2, max_length=60)
    brand: str = Field(..., min_length=2, max_length=100)
    description: str = Field(..., min_length=10, max_length=2000)
    price_inr: int = Field(..., ge=50, le=500000)
    min_price_inr: int = Field(..., ge=50, le=500000)
    stock: int = Field(..., ge=0, le=10000)
    image_url: str = Field(default="/src/assets/images/flagship_headphones_1796759251232.jpg")


class OrderStatusPatchBody(BaseModel):
    order_status: str = Field(..., pattern="^(CONFIRMED|SHIPPED|DELIVERED)$")


class RestockBody(BaseModel):
    delta: int = Field(default=20, ge=1, le=500)


class BargainNegotiateBody(BaseModel):
    product_id: int
    message: str = Field(..., min_length=1, max_length=300)
    session_token: str | None = None


class BargainAcceptBody(BaseModel):
    session_token: str


class BudgetPlanBody(BaseModel):
    prompt: str = Field(..., min_length=4, max_length=400)


class ViewInteractionBody(BaseModel):
    product_id: int


# ------------------------------------------------------------------------------
# Auth Endpoints
# ------------------------------------------------------------------------------
@app.get("/api/health")
def health():
    return {"status": "ok", "engine": DB_ENGINE}


@app.get("/api/auth/admin-status")
def admin_status():
    conn = get_conn()
    admin_row = fetch_one(conn, "SELECT id, email FROM users WHERE role = 'admin' LIMIT 1")
    conn.close()
    return {
        "has_admin": bool(admin_row) or bool(ADMIN_PASSWORD_ENV),
        "can_claim_first_admin": (not admin_row) and (not ADMIN_PASSWORD_ENV),
    }


@app.post("/api/auth/claim-admin")
def claim_admin(body: ClaimAdminBody):
    if ADMIN_PASSWORD_ENV:
        raise HTTPException(status_code=403, detail="Admin access is configured via server environment.")
    conn = get_conn()
    existing_admin = fetch_one(conn, "SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    if existing_admin:
        conn.close()
        raise HTTPException(status_code=403, detail="An admin account has already been claimed.")

    email_norm = body.email.strip().lower()
    existing_email = fetch_one(conn, "SELECT id FROM users WHERE email = ?", (email_norm,))
    if existing_email:
        conn.close()
        raise HTTPException(status_code=409, detail="That email is already registered.")

    pw_hash = hash_password(body.password)
    cur = conn.cursor()
    cur.execute(
        q("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'admin', ?)"),
        (body.name.strip(), email_norm, pw_hash, datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")),
    )
    conn.commit()
    user = fetch_one(conn, "SELECT id, name, email, role, created_at FROM users WHERE email = ?", (email_norm,))
    conn.close()
    return {"token": create_jwt(user), "user": user}


@app.post("/api/auth/signup")
def signup(body: SignupBody):
    email_norm = body.email.strip().lower()
    conn = get_conn()
    if fetch_one(conn, "SELECT id FROM users WHERE email = ?", (email_norm,)):
        conn.close()
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    pw_hash = hash_password(body.password)
    cur = conn.cursor()
    cur.execute(
        q("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'customer', ?)"),
        (body.name.strip(), email_norm, pw_hash, datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")),
    )
    conn.commit()
    user = fetch_one(conn, "SELECT id, name, email, role, created_at FROM users WHERE email = ?", (email_norm,))
    conn.close()
    return {"token": create_jwt(user), "user": user}


@app.post("/api/auth/login")
def login(body: LoginBody):
    email_norm = body.email.strip().lower()
    conn = get_conn()
    user = fetch_one(conn, "SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = ?", (email_norm,))

    # Support server-configured ADMIN_PASSWORD bootstrap login when set in .env
    if ADMIN_PASSWORD_ENV and email_norm == "admin@trustkart.in" and hmac.compare_digest(body.password, ADMIN_PASSWORD_ENV):
        if not user:
            cur = conn.cursor()
            cur.execute(
                q("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'admin', ?)"),
                ("TrustKart Admin", email_norm, hash_password(ADMIN_PASSWORD_ENV), datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")),
            )
            conn.commit()
            user = fetch_one(conn, "SELECT id, name, email, role, created_at FROM users WHERE email = ?", (email_norm,))
        conn.close()
        safe_user = {k: v for k, v in user.items() if k != "password_hash"}
        return {"token": create_jwt(safe_user), "user": safe_user}

    conn.close()
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    safe_user = {k: v for k, v in user.items() if k != "password_hash"}
    return {"token": create_jwt(safe_user), "user": safe_user}


@app.get("/api/auth/me")
def auth_me(user: dict[str, Any] = Depends(get_current_user)):
    return {"user": user}


# ------------------------------------------------------------------------------
# Catalog, Fuzzy Search, Trust Score & Genuine Review Summary
# ------------------------------------------------------------------------------
@app.get("/api/products")
def list_products(
    search: str = Query(default=""),
    category: str = Query(default="all"),
    min_price: int | None = Query(default=None, ge=0),
    max_price: int | None = Query(default=None, ge=0),
    sort: str = Query(default="trust_desc"),
):
    conn = get_conn()
    clauses = ["1=1"]
    params: list[Any] = []
    if category and category.lower() != "all":
        clauses.append("LOWER(category) = ?")
        params.append(category.lower())
    if min_price is not None:
        clauses.append("price_inr >= ?")
        params.append(min_price)
    if max_price is not None:
        clauses.append("price_inr <= ?")
        params.append(max_price)

    rows = fetch_all(conn, f"SELECT * FROM products WHERE {' AND '.join(clauses)}", tuple(params))
    count_rows = fetch_all(conn, "SELECT LOWER(category) AS cat, COUNT(*) AS cnt FROM products GROUP BY LOWER(category)")
    conn.close()

    category_counts = {r["cat"]: int(r["cnt"]) for r in count_rows}
    category_counts["all"] = sum(category_counts.values())

    cleaned = [strip_min_price(r) for r in rows]
    query_trimmed = search.strip()
    effective_query, translated_query = translate_hindi_query(query_trimmed)
    if effective_query:
        scored = []
        for p in cleaned:
            s = fuzzy_match_score(effective_query, p)
            if s >= 0.45:
                scored.append((s, p))
        scored.sort(key=lambda pair: (-pair[0], -pair[1]["trust_score"]))
        cleaned = [pair[1] for pair in scored]
    else:
        if sort == "price_asc":
            cleaned.sort(key=lambda x: x["price_inr"])
        elif sort == "price_desc":
            cleaned.sort(key=lambda x: -x["price_inr"])
        elif sort == "trust_asc":
            cleaned.sort(key=lambda x: x["trust_score"])
        else:
            cleaned.sort(key=lambda x: (-x["trust_score"], x["id"]))

    return {
        "products": cleaned,
        "total": len(cleaned),
        "fuzzy_applied": bool(effective_query),
        "translated_query": translated_query,
        "category_counts": category_counts,
    }


@app.get("/api/products/{product_id}")
def get_product_detail(product_id: int):
    conn = get_conn()
    product = fetch_one(conn, "SELECT * FROM products WHERE id = ?", (product_id,))
    if not product:
        conn.close()
        raise HTTPException(status_code=404, detail="Product not found.")

    reviews = fetch_all(
        conn,
        """
        SELECT r.id, r.product_id, r.user_id, r.rating, r.review_text, r.created_at,
               r.is_flagged, r.fake_probability, r.flag_reasons,
               u.name AS reviewer_name, u.created_at AS reviewer_joined_at
        FROM reviews r
        JOIN users u ON u.id = r.user_id
        WHERE r.product_id = ?
        ORDER BY r.created_at DESC
        """,
        (product_id,),
    )
    conn.close()

    genuine_reviews = []
    flagged_reviews = []
    for r in reviews:
        parsed_reasons = json.loads(r["flag_reasons"]) if isinstance(r["flag_reasons"], str) else r["flag_reasons"]
        item = {**r, "flag_reasons": parsed_reasons}
        if r["is_flagged"]:
            flagged_reviews.append(item)
        else:
            genuine_reviews.append(item)

    avg_genuine_rating = (
        round(sum(r["rating"] for r in genuine_reviews) / len(genuine_reviews), 1)
        if genuine_reviews
        else 0.0
    )
    summary = generate_review_summary(product["name"], genuine_reviews)
    return {
        "product": strip_min_price(product),
        "avg_genuine_rating": avg_genuine_rating,
        "genuine_reviews": genuine_reviews,
        "flagged_reviews": flagged_reviews,
        "review_summary": summary,
    }


@app.post("/api/products/{product_id}/reviews")
def add_review(product_id: int, body: ReviewCreateBody, user: dict[str, Any] = Depends(get_current_user)):
    conn = get_conn()
    product = fetch_one(conn, "SELECT id FROM products WHERE id = ?", (product_id,))
    if not product:
        conn.close()
        raise HTTPException(status_code=404, detail="Product not found.")

    cur = conn.cursor()
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    cur.execute(
        q(
            """
            INSERT INTO reviews (product_id, user_id, rating, review_text, created_at, ground_truth_fake, is_flagged, fake_probability, flag_reasons)
            VALUES (?, ?, ?, ?, ?, 0, 0, 0.0, '[]')
            """
        ),
        (product_id, user["sub"], body.rating, body.review_text.strip(), now_str),
    )
    conn.commit()
    conn.close()

    # Re-run ML fake-review detector on SQLite so the new review is audited live
    if DB_ENGINE == "sqlite":
        from fake_review_model import score_all_reviews_in_sqlite

        score_all_reviews_in_sqlite(SQLITE_PATH)

    return get_product_detail(product_id)


# ------------------------------------------------------------------------------
# Orders & Checkout (Mock UPI / Card + Cash on Delivery + Verified Bargain Locks)
# ------------------------------------------------------------------------------
@app.post("/api/orders")
def create_order(body: OrderCreateBody, user: dict[str, Any] = Depends(get_current_user)):
    conn = get_conn()
    total_inr = 0
    resolved_items: list[tuple[int, int, int, str, str | None]] = []
    now_dt = datetime.now(timezone.utc)
    now_str = now_dt.strftime("%Y-%m-%d %H:%M:%S")

    for item in body.items:
        prod = fetch_one(
            conn,
            "SELECT id, name, price_inr, min_price_inr, stock FROM products WHERE id = ?",
            (item.product_id,),
        )
        if not prod:
            conn.close()
            raise HTTPException(status_code=404, detail=f"Product #{item.product_id} no longer exists.")
        if prod["stock"] < item.quantity:
            conn.close()
            raise HTTPException(status_code=400, detail=f"Only {prod['stock']} unit(s) left for {prod['name']}.")

        unit_price = int(prod["price_inr"])
        lock_to_redeem: str | None = None
        if item.bargain_lock_code:
            lock_row = fetch_one(
                conn,
                "SELECT * FROM bargain_locks WHERE lock_code = ? AND product_id = ? AND redeemed = 0",
                (item.bargain_lock_code, item.product_id),
            )
            if lock_row and str(lock_row["expires_at"]) > now_str and int(lock_row["locked_price_inr"]) >= int(prod["min_price_inr"]):
                unit_price = int(lock_row["locked_price_inr"])
                lock_to_redeem = item.bargain_lock_code

        total_inr += unit_price * item.quantity
        resolved_items.append((prod["id"], item.quantity, unit_price, prod["name"], lock_to_redeem))

    payment_status = "COD_PENDING" if body.payment_method == "COD" else "PAID"
    cur = conn.cursor()
    cur.execute(
        q(
            """
            INSERT INTO orders
                (user_id, payment_method, payment_status, order_status, total_inr, shipping_name, shipping_phone, shipping_address, shipping_pincode, created_at)
            VALUES (?, ?, ?, 'CONFIRMED', ?, ?, ?, ?, ?, ?)
            """
        ),
        (
            user["sub"],
            body.payment_method,
            payment_status,
            total_inr,
            body.shipping_name.strip(),
            body.shipping_phone.strip(),
            body.shipping_address.strip(),
            body.shipping_pincode.strip(),
            now_str,
        ),
    )
    order_id = cur.lastrowid

    for pid, qty, unit_price, _name, lock_code in resolved_items:
        cur.execute(
            q("INSERT INTO order_items (order_id, product_id, quantity, unit_price_inr) VALUES (?, ?, ?, ?)"),
            (order_id, pid, qty, unit_price),
        )
        cur.execute(q("UPDATE products SET stock = stock - ? WHERE id = ?"), (qty, pid))
        cur.execute(
            q("INSERT INTO user_interactions (user_id, product_id, interaction_type, created_at) VALUES (?, ?, 'purchase', ?)"),
            (user["sub"], pid, now_str),
        )
        if lock_code:
            cur.execute(q("UPDATE bargain_locks SET redeemed = 1 WHERE lock_code = ?"), (lock_code,))

    conn.commit()
    order = fetch_one(conn, "SELECT * FROM orders WHERE id = ?", (order_id,))
    conn.close()
    return {
        "order": order,
        "items": [
            {"product_id": pid, "name": name, "quantity": qty, "unit_price_inr": price}
            for pid, qty, price, name, _lock in resolved_items
        ],
    }


@app.get("/api/orders/mine")
def get_my_orders(user: dict[str, Any] = Depends(get_current_user)):
    conn = get_conn()
    orders = fetch_all(conn, "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC", (user["sub"],))
    for order in orders:
        order["items"] = fetch_all(
            conn,
            """
            SELECT oi.product_id, oi.quantity, oi.unit_price_inr, p.name, p.image_url
            FROM order_items oi
            JOIN products p ON p.id = oi.product_id
            WHERE oi.order_id = ?
            """,
            (order["id"],),
        )
    conn.close()
    return {"orders": orders}


# ------------------------------------------------------------------------------
# TIER 2: AI Bargaining Assistant (Backend Enforced min_price Floor, Max 5 Rounds)
# ------------------------------------------------------------------------------
MAX_BARGAIN_ROUNDS = 5
CONCESSION_CURVE = [0.35, 0.55, 0.74, 0.89, 1.0]


def _extract_offer_inr(message: str) -> int | None:
    cleaned = message.replace(",", "")
    matches = re.findall(r"(?:rs\.?|inr|₹)?\s*(\d{2,6})", cleaned, flags=re.IGNORECASE)
    if not matches:
        return None
    nums = [int(m) for m in matches if 50 <= int(m) <= 500000]
    return nums[-1] if nums else None


def _phrase_bargain_reply(
    product_name: str,
    decision: str,
    mrp: int,
    user_offer: int | None,
    counter_price: int,
    round_num: int,
) -> tuple[str, str]:
    """
    SECURITY RULE: `min_price_inr` is NEVER passed into this function or the Claude prompt.
    Claude only crafts polite conversational wording around the backend-decided `counter_price`.
    """
    if ANTHROPIC_API_KEY:
        try:
            import anthropic

            client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
            prompt = (
                f"You are TrustKart's friendly, concise Indian shopping assistant negotiating on '{product_name}' "
                f"(MRP Rs {mrp}). The backend pricing engine decided: status={decision}, customer_offer=Rs {user_offer}, "
                f"approved_price=Rs {counter_price}, round={round_num} of {MAX_BARGAIN_ROUNDS}. "
                "Write a warm, respectful 1-2 sentence reply in INR (₹) using ONLY the approved_price. Never promise lower."
            )
            resp = client.messages.create(
                model=CLAUDE_MODEL,
                max_tokens=110,
                temperature=0.4,
                messages=[{"role": "user", "content": prompt}],
            )
            text = resp.content[0].text.strip()
            if text:
                return text, f"claude ({CLAUDE_MODEL})"
        except Exception:
            pass

    # Deterministic rule-based friendly copy fallback
    if decision == "ACCEPTED":
        return (
            f"Deal! I can approve {product_name} for ₹{counter_price:,}. I have locked this special price for you for the next 15 minutes.",
            "rule-based",
        )
    if decision == "FINAL_OFFER":
        return (
            f"₹{user_offer:,} is below what we can sustain, and this is our final round ({round_num}/{MAX_BARGAIN_ROUNDS}). "
            f"The absolute best I can offer is ₹{counter_price:,}—click Accept Deal to lock it in for 15 minutes.",
            "rule-based",
        )
    return (
        f"Thanks for the offer of ₹{user_offer:,}! I can't go quite that low on {product_name} (MRP ₹{mrp:,}), "
        f"but I can meet you at ₹{counter_price:,}. Would that work for you? (Round {round_num}/{MAX_BARGAIN_ROUNDS})",
        "rule-based",
    )


def _create_price_lock(conn, product_id: int, user_id: int | None, locked_price_inr: int) -> dict[str, Any]:
    from datetime import timedelta

    lock_code = f"TK-{secrets.token_hex(5).upper()}"
    now_dt = datetime.now(timezone.utc)
    expires_dt = now_dt + timedelta(minutes=15)
    cur = conn.cursor()
    cur.execute(
        q(
            """
            INSERT INTO bargain_locks (lock_code, product_id, user_id, locked_price_inr, expires_at, redeemed, created_at)
            VALUES (?, ?, ?, ?, ?, 0, ?)
            """
        ),
        (
            lock_code,
            product_id,
            user_id,
            locked_price_inr,
            expires_dt.strftime("%Y-%m-%d %H:%M:%S"),
            now_dt.strftime("%Y-%m-%d %H:%M:%S"),
        ),
    )
    conn.commit()
    return {
        "lock_code": lock_code,
        "product_id": product_id,
        "locked_price_inr": locked_price_inr,
        "expires_at": expires_dt.isoformat(),
    }


@app.post("/api/bargain/negotiate")
def bargain_negotiate(body: BargainNegotiateBody, authorization: str | None = Header(default=None)):
    user_id = None
    if authorization and authorization.startswith("Bearer "):
        try:
            user_id = decode_jwt(authorization.split(" ", 1)[1].strip()).get("sub")
        except HTTPException:
            user_id = None

    conn = get_conn()
    product = fetch_one(
        conn,
        "SELECT id, name, price_inr, min_price_inr, stock FROM products WHERE id = ?",
        (body.product_id,),
    )
    if not product:
        conn.close()
        raise HTTPException(status_code=404, detail="Product not found.")

    mrp = int(product["price_inr"])
    floor_price = int(product["min_price_inr"])  # Enforced strictly in Python code

    session = None
    if body.session_token:
        session = fetch_one(
            conn,
            "SELECT * FROM bargain_sessions WHERE session_token = ? AND product_id = ?",
            (body.session_token, body.product_id),
        )

    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    if not session:
        token = secrets.token_hex(12)
        cur = conn.cursor()
        cur.execute(
            q(
                """
                INSERT INTO bargain_sessions (session_token, product_id, user_id, round_count, status, created_at, updated_at)
                VALUES (?, ?, ?, 0, 'OPEN', ?, ?)
                """
            ),
            (token, body.product_id, user_id, now_str, now_str),
        )
        conn.commit()
        session = fetch_one(conn, "SELECT * FROM bargain_sessions WHERE session_token = ?", (token,))

    if session["status"] == "ACCEPTED":
        conn.close()
        raise HTTPException(status_code=400, detail="This negotiation already resulted in a locked deal.")
    if int(session["round_count"]) >= MAX_BARGAIN_ROUNDS:
        conn.close()
        return {
            "session_token": session["session_token"],
            "round": MAX_BARGAIN_ROUNDS,
            "max_rounds": MAX_BARGAIN_ROUNDS,
            "status": "FINAL_OFFER",
            "counter_price_inr": int(session["last_counter_inr"] or floor_price),
            "reply": f"You've reached the {MAX_BARGAIN_ROUNDS}-round limit. Our final locked offer stands at ₹{int(session['last_counter_inr'] or floor_price):,}.",
            "source": "rule-based",
            "lock": None,
        }

    offer = _extract_offer_inr(body.message)
    if offer is None:
        conn.close()
        return {
            "session_token": session["session_token"],
            "round": int(session["round_count"]),
            "max_rounds": MAX_BARGAIN_ROUNDS,
            "status": "PROMPT_OFFER",
            "counter_price_inr": int(session["last_counter_inr"] or mrp),
            "reply": f"Tell me the price in INR you have in mind for {product['name']} (listed at ₹{mrp:,}) — for example, 'Can you do ₹{max(floor_price, int(mrp * 0.9)):,}?'",
            "source": "rule-based",
            "lock": None,
        }

    next_round = int(session["round_count"]) + 1
    margin = max(0, mrp - floor_price)
    raw_step = mrp - int(round(margin * CONCESSION_CURVE[min(next_round - 1, len(CONCESSION_CURVE) - 1)]))
    # Round cleanly to nearest ₹10 while strictly never dropping below hidden min_price_inr
    step_counter = max(floor_price, int(round(raw_step / 10.0) * 10))
    if session["last_counter_inr"]:
        step_counter = max(floor_price, min(step_counter, int(session["last_counter_inr"])))

    lock_payload = None
    if offer >= step_counter and offer >= floor_price:
        approved = min(offer, mrp)
        decision = "ACCEPTED"
        new_status = "ACCEPTED"
        counter_price = approved
        lock_payload = _create_price_lock(conn, body.product_id, user_id, approved)
    elif next_round >= MAX_BARGAIN_ROUNDS:
        if offer >= floor_price:
            approved = min(offer, mrp)
            decision = "ACCEPTED"
            new_status = "ACCEPTED"
            counter_price = approved
            lock_payload = _create_price_lock(conn, body.product_id, user_id, approved)
        else:
            decision = "FINAL_OFFER"
            new_status = "EXHAUSTED"
            counter_price = floor_price
    else:
        decision = "COUNTER"
        new_status = "OPEN"
        counter_price = step_counter

    cur = conn.cursor()
    cur.execute(
        q(
            """
            UPDATE bargain_sessions
            SET round_count = ?, status = ?, last_offer_inr = ?, last_counter_inr = ?, updated_at = ?
            WHERE session_token = ?
            """
        ),
        (next_round, new_status, offer, counter_price, now_str, session["session_token"]),
    )
    conn.commit()
    conn.close()

    reply_text, source = _phrase_bargain_reply(
        product["name"], decision, mrp, offer, counter_price, next_round
    )
    return {
        "session_token": session["session_token"],
        "round": next_round,
        "max_rounds": MAX_BARGAIN_ROUNDS,
        "status": decision,
        "counter_price_inr": counter_price,
        "reply": reply_text,
        "source": source,
        "lock": lock_payload,
    }


@app.post("/api/bargain/accept")
def bargain_accept(body: BargainAcceptBody, authorization: str | None = Header(default=None)):
    user_id = None
    if authorization and authorization.startswith("Bearer "):
        try:
            user_id = decode_jwt(authorization.split(" ", 1)[1].strip()).get("sub")
        except HTTPException:
            user_id = None

    conn = get_conn()
    session = fetch_one(conn, "SELECT * FROM bargain_sessions WHERE session_token = ?", (body.session_token,))
    if not session or not session.get("last_counter_inr"):
        conn.close()
        raise HTTPException(status_code=404, detail="No active counter-offer found for this session.")

    product = fetch_one(conn, "SELECT id, name, min_price_inr FROM products WHERE id = ?", (session["product_id"],))
    if not product:
        conn.close()
        raise HTTPException(status_code=404, detail="Product not found.")

    approved = max(int(product["min_price_inr"]), int(session["last_counter_inr"]))
    lock_payload = _create_price_lock(conn, int(product["id"]), user_id, approved)
    cur = conn.cursor()
    cur.execute(
        q("UPDATE bargain_sessions SET status = 'ACCEPTED', updated_at = ? WHERE session_token = ?"),
        (datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"), body.session_token),
    )
    conn.commit()
    conn.close()
    return {"status": "ACCEPTED", "lock": lock_payload}


# ------------------------------------------------------------------------------
# TIER 2: "Plan My Budget" Assistant (Structured JSON + Keyword Fallback)
# ------------------------------------------------------------------------------
def _extract_budget_inr(prompt: str) -> int:
    cleaned = prompt.replace(",", "")
    m = re.search(r"(?:under|within|below|budget|rs\.?|inr|₹)\s*(\d{3,6})", cleaned, flags=re.IGNORECASE)
    if m:
        return max(800, min(100000, int(m.group(1))))
    nums = re.findall(r"\b(\d{3,6})\b", cleaned)
    if nums:
        return max(800, min(100000, int(nums[-1])))
    return 5000


def _rule_budget_allocations(prompt: str, budget_inr: int) -> dict[str, Any]:
    p = prompt.lower()
    if any(k in p for k in ("hostel", "dorm", "pg ", "college room", "semester")):
        return {
            "budget_inr": budget_inr,
            "goal_summary": "Essential Indian hostel room & late-night study setup",
            "allocations": [
                {"category": "hostel essentials", "share_pct": 55, "reason": "Core daily hostel utility with safe power draw"},
                {"category": "electronics", "share_pct": 30, "reason": "Reliable study & lecture electronics"},
                {"category": "home", "share_pct": 15, "reason": "Restful sleep and room comfort"},
            ],
        }
    if any(k in p for k in ("gift", "diwali", "birthday", "wedding", "hamper", "faculty")):
        return {
            "budget_inr": budget_inr,
            "goal_summary": "Thoughtful Indian artisanal gift curation",
            "allocations": [
                {"category": "gifts", "share_pct": 60, "reason": "Gift-ready boutique presentation"},
                {"category": "accessories", "share_pct": 40, "reason": "Lasting everyday carry keepsake"},
            ],
        }
    if any(k in p for k in ("coding", "desk", "wfh", "office", "study", "tech", "laptop")):
        return {
            "budget_inr": budget_inr,
            "goal_summary": "Ergonomic coding & productivity desk kit",
            "allocations": [
                {"category": "electronics", "share_pct": 55, "reason": "Quiet, dependable desk peripherals"},
                {"category": "hostel essentials", "share_pct": 25, "reason": "Ergonomic stand, lighting & surge safety"},
                {"category": "accessories", "share_pct": 20, "reason": "Clean cable & laptop organization"},
            ],
        }
    if any(k in p for k in ("fashion", "outfit", "interview", "wardrobe", "kurta", "college wear")):
        return {
            "budget_inr": budget_inr,
            "goal_summary": "Understated Indian campus & formal wardrobe",
            "allocations": [
                {"category": "fashion", "share_pct": 65, "reason": "Breathable natural fabrics with clean drape"},
                {"category": "accessories", "share_pct": 35, "reason": "Refined finishing touches without loud logos"},
            ],
        }
    return {
        "budget_inr": budget_inr,
        "goal_summary": "Balanced high-trust everyday essentials bundle",
        "allocations": [
            {"category": "hostel essentials", "share_pct": 35, "reason": "High-value everyday practical essential"},
            {"category": "electronics", "share_pct": 35, "reason": "Audited tech with strong battery & reliability"},
            {"category": "home", "share_pct": 30, "reason": "Calm, durable upgrade for your space"},
        ],
    }


def _plan_budget_allocations(prompt: str) -> tuple[dict[str, Any], str]:
    fallback_budget = _extract_budget_inr(prompt)
    if ANTHROPIC_API_KEY:
        try:
            import anthropic

            client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
            system_msg = (
                "Return strict JSON ONLY with keys: budget_inr (integer), goal_summary (short string), "
                "and allocations (array of 2-4 objects with category from "
                "['electronics','fashion','home','hostel essentials','gifts','accessories'], share_pct integer summing to 100, and reason string)."
            )
            resp = client.messages.create(
                model=CLAUDE_MODEL,
                max_tokens=300,
                temperature=0.2,
                messages=[{"role": "user", "content": f"{system_msg}\n\nShopper request: {prompt}"}],
            )
            raw = resp.content[0].text.strip()
            match = re.search(r"\{.*\}", raw, re.DOTALL)
            parsed = json.loads(match.group(0) if match else raw)
            if parsed.get("allocations"):
                parsed["budget_inr"] = int(parsed.get("budget_inr") or fallback_budget)
                return parsed, f"claude ({CLAUDE_MODEL})"
        except Exception:
            pass
    return _rule_budget_allocations(prompt, fallback_budget), "rule-based"


@app.post("/api/budget/plan")
def plan_my_budget(body: BudgetPlanBody):
    plan, source = _plan_budget_allocations(body.prompt.strip())
    budget_inr = max(500, int(plan["budget_inr"]))

    conn = get_conn()
    all_products = [
        strip_min_price(r)
        for r in fetch_all(conn, "SELECT * FROM products WHERE stock > 0 ORDER BY trust_score DESC, price_inr ASC")
    ]
    conn.close()

    selected: list[dict[str, Any]] = []
    used_ids: set[int] = set()
    spent = 0

    for alloc in plan["allocations"]:
        cat = str(alloc.get("category", "")).lower()
        share_pct = max(10, min(100, int(alloc.get("share_pct", 33))))
        reason = str(alloc.get("reason", "High-trust pick within your budget"))
        cat_cap = int(budget_inr * (share_pct / 100.0))
        cat_spent = 0

        cat_items = [p for p in all_products if p["category"].lower() == cat and p["id"] not in used_ids]
        # Prefer high-trust items that fit cleanly inside category allocation & overall remaining budget
        for prod in cat_items:
            price = int(prod["price_inr"])
            if spent + price <= budget_inr and (cat_spent + price <= cat_cap * 1.15 or cat_spent == 0):
                selected.append(
                    {
                        "product": prod,
                        "reason": f"{reason} (Trust {prod['trust_score']}/100).",
                    }
                )
                used_ids.add(int(prod["id"]))
                spent += price
                cat_spent += price
                if len(selected) >= 6:
                    break

    return {
        "budget_inr": budget_inr,
        "total_inr": spent,
        "remaining_inr": max(0, budget_inr - spent),
        "goal_summary": plan.get("goal_summary", "Curated high-trust bundle"),
        "source": source,
        "items": selected,
    }


# ------------------------------------------------------------------------------
# TIER 2: Explainable Hybrid Recommender (Content TF-IDF + Item-Item Collab)
# ------------------------------------------------------------------------------
@app.post("/api/interactions/view")
def record_view_interaction(body: ViewInteractionBody, authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        return {"recorded": False}
    try:
        user = decode_jwt(authorization.split(" ", 1)[1].strip())
    except HTTPException:
        return {"recorded": False}

    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        q("INSERT INTO user_interactions (user_id, product_id, interaction_type, created_at) VALUES (?, ?, 'view', ?)"),
        (user["sub"], body.product_id, datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")),
    )
    conn.commit()
    conn.close()
    return {"recorded": True}


@app.get("/api/recommendations")
def get_recommendations(
    product_id: int | None = Query(default=None),
    recent_ids: str = Query(default=""),
    limit: int = Query(default=4, ge=1, le=8),
    authorization: str | None = Header(default=None),
):
    from recommender import recommend_products

    conn = get_conn()
    products = fetch_all(conn, "SELECT * FROM products")
    interactions = fetch_all(conn, "SELECT user_id, product_id, interaction_type FROM user_interactions")

    anchors: list[int] = []
    mode = "product"
    if product_id is not None:
        anchors.append(product_id)
    else:
        mode = "history"
        for tok in recent_ids.split(","):
            tok = tok.strip()
            if tok.isdigit():
                anchors.append(int(tok))
        if not anchors and authorization and authorization.startswith("Bearer "):
            try:
                user = decode_jwt(authorization.split(" ", 1)[1].strip())
                user_hist = fetch_all(
                    conn,
                    "SELECT product_id FROM user_interactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 4",
                    (user["sub"],),
                )
                anchors = [int(r["product_id"]) for r in user_hist]
            except HTTPException:
                pass
    conn.close()

    recs = recommend_products(products, interactions, anchors, limit=limit, mode=mode)
    return {"recommendations": recs}


# ------------------------------------------------------------------------------
# Admin Panel Endpoints (Role-Protected; Exposes min_price_inr ONLY to Admin)
# ------------------------------------------------------------------------------
@app.get("/api/admin/products")
def admin_list_products(_admin: dict[str, Any] = Depends(require_admin)):
    conn = get_conn()
    rows = fetch_all(conn, "SELECT * FROM products ORDER BY id DESC")
    conn.close()
    return {"products": rows}


@app.post("/api/admin/products")
def admin_create_product(body: ProductUpsertBody, _admin: dict[str, Any] = Depends(require_admin)):
    if body.min_price_inr > body.price_inr:
        raise HTTPException(status_code=400, detail="Secret min_price cannot exceed display price.")
    conn = get_conn()
    cur = conn.cursor()
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    cur.execute(
        q(
            """
            INSERT INTO products (name, category, brand, description, price_inr, min_price_inr, stock, image_url, trust_score, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 80, ?)
            """
        ),
        (
            body.name.strip(),
            body.category.strip().lower(),
            body.brand.strip(),
            body.description.strip(),
            body.price_inr,
            body.min_price_inr,
            body.stock,
            body.image_url.strip(),
            now_str,
        ),
    )
    conn.commit()
    created = fetch_one(conn, "SELECT * FROM products WHERE id = ?", (cur.lastrowid,))
    conn.close()
    return {"product": created}


@app.put("/api/admin/products/{product_id}")
def admin_update_product(product_id: int, body: ProductUpsertBody, _admin: dict[str, Any] = Depends(require_admin)):
    if body.min_price_inr > body.price_inr:
        raise HTTPException(status_code=400, detail="Secret min_price cannot exceed display price.")
    conn = get_conn()
    if not fetch_one(conn, "SELECT id FROM products WHERE id = ?", (product_id,)):
        conn.close()
        raise HTTPException(status_code=404, detail="Product not found.")
    cur = conn.cursor()
    cur.execute(
        q(
            """
            UPDATE products
            SET name = ?, category = ?, brand = ?, description = ?, price_inr = ?, min_price_inr = ?, stock = ?, image_url = ?
            WHERE id = ?
            """
        ),
        (
            body.name.strip(),
            body.category.strip().lower(),
            body.brand.strip(),
            body.description.strip(),
            body.price_inr,
            body.min_price_inr,
            body.stock,
            body.image_url.strip(),
            product_id,
        ),
    )
    conn.commit()
    updated = fetch_one(conn, "SELECT * FROM products WHERE id = ?", (product_id,))
    conn.close()
    return {"product": updated}


@app.get("/api/admin/orders")
def admin_list_orders(_admin: dict[str, Any] = Depends(require_admin)):
    conn = get_conn()
    orders = fetch_all(
        conn,
        """
        SELECT o.*, u.email AS customer_email
        FROM orders o
        JOIN users u ON u.id = o.user_id
        ORDER BY o.created_at DESC
        """,
    )
    for order in orders:
        order["items"] = fetch_all(
            conn,
            """
            SELECT oi.product_id, oi.quantity, oi.unit_price_inr, p.name
            FROM order_items oi
            JOIN products p ON p.id = oi.product_id
            WHERE oi.order_id = ?
            """,
            (order["id"],),
        )
    conn.close()
    return {"orders": orders}


@app.patch("/api/admin/orders/{order_id}")
def admin_update_order_status(order_id: int, body: OrderStatusPatchBody, _admin: dict[str, Any] = Depends(require_admin)):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(q("UPDATE orders SET order_status = ? WHERE id = ?"), (body.order_status, order_id))
    conn.commit()
    updated = fetch_one(conn, "SELECT * FROM orders WHERE id = ?", (order_id,))
    conn.close()
    if not updated:
        raise HTTPException(status_code=404, detail="Order not found.")
    return {"order": updated}


@app.patch("/api/admin/products/{product_id}/restock")
def admin_restock_product(product_id: int, body: RestockBody, _admin: dict[str, Any] = Depends(require_admin)):
    conn = get_conn()
    existing = fetch_one(conn, "SELECT id, stock FROM products WHERE id = ?", (product_id,))
    if not existing:
        conn.close()
        raise HTTPException(status_code=404, detail="Product not found.")
    cur = conn.cursor()
    cur.execute(q("UPDATE products SET stock = stock + ? WHERE id = ?"), (body.delta, product_id))
    conn.commit()
    updated = fetch_one(conn, "SELECT * FROM products WHERE id = ?", (product_id,))
    conn.close()
    return {"product": updated}


# ------------------------------------------------------------------------------
# TIER 3: Admin Insights (3-Day Moving Avg + OLS Linear Regression Forecast,
#         Top Sellers & Low-Stock Alerts)
# ------------------------------------------------------------------------------
@app.get("/api/admin/insights")
def admin_insights(_admin: dict[str, Any] = Depends(require_admin)):
    from datetime import timedelta

    conn = get_conn()
    orders = fetch_all(conn, "SELECT id, total_inr, created_at FROM orders ORDER BY created_at ASC")
    order_items = fetch_all(
        conn,
        """
        SELECT oi.product_id, oi.quantity, oi.unit_price_inr, o.created_at,
               p.name, p.brand, p.category, p.trust_score, p.stock
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        JOIN products p ON p.id = oi.product_id
        """,
    )
    low_stock = fetch_all(
        conn,
        """
        SELECT id, name, brand, category, price_inr, stock, trust_score
        FROM products
        WHERE stock <= 15
        ORDER BY stock ASC, trust_score DESC
        """,
    )
    conn.close()

    # Anchor 30-day window on the latest order date (fallback to today)
    if orders:
        latest_date = max(datetime.strptime(str(o["created_at"])[:10], "%Y-%m-%d") for o in orders)
    else:
        latest_date = datetime.now(timezone.utc).replace(tzinfo=None)

    date_keys = [(latest_date - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(29, -1, -1)]
    rev_by_day: dict[str, int] = {d: 0 for d in date_keys}
    units_by_day: dict[str, int] = {d: 0 for d in date_keys}

    for o in orders:
        d = str(o["created_at"])[:10]
        if d in rev_by_day:
            rev_by_day[d] += int(o["total_inr"])
    for it in order_items:
        d = str(it["created_at"])[:10]
        if d in units_by_day:
            units_by_day[d] += int(it["quantity"])

    # Compute 3-day Moving Average and Ordinary Least Squares (OLS) Linear Regression y = m*x + b
    revs = [rev_by_day[d] for d in date_keys]
    n = len(revs)
    daily_sales = []
    for i, d in enumerate(date_keys):
        window = revs[max(0, i - 2) : i + 1]
        ma3 = round(sum(window) / len(window))
        dt_obj = datetime.strptime(d, "%Y-%m-%d")
        daily_sales.append(
            {
                "date": d,
                "label": dt_obj.strftime("%d %b"),
                "revenue_inr": revs[i],
                "units": units_by_day[d],
                "moving_avg_3d": ma3,
            }
        )

    xs = list(range(n))
    mean_x = sum(xs) / n
    mean_y = sum(revs) / n
    denom = sum((x - mean_x) ** 2 for x in xs) or 1.0
    slope = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, revs)) / denom
    intercept = mean_y - slope * mean_x

    forecast_days = []
    for k in range(1, 8):
        x_future = (n - 1) + k
        pred = max(0, round(slope * x_future + intercept))
        fdate = latest_date + timedelta(days=k)
        forecast_days.append(
            {
                "date": fdate.strftime("%Y-%m-%d"),
                "label": fdate.strftime("%d %b"),
                "predicted_revenue_inr": pred,
            }
        )

    # Top sellers by units sold and revenue
    seller_map: dict[int, dict[str, Any]] = {}
    for it in order_items:
        pid = int(it["product_id"])
        entry = seller_map.setdefault(
            pid,
            {
                "product_id": pid,
                "name": it["name"],
                "brand": it["brand"],
                "category": it["category"],
                "trust_score": int(it["trust_score"]),
                "stock": int(it["stock"]),
                "units_sold": 0,
                "revenue_inr": 0,
            },
        )
        entry["units_sold"] += int(it["quantity"])
        entry["revenue_inr"] += int(it["quantity"]) * int(it["unit_price_inr"])

    top_sellers = sorted(
        seller_map.values(),
        key=lambda x: (-x["units_sold"], -x["revenue_inr"]),
    )[:6]

    return {
        "total_30d_revenue_inr": sum(revs),
        "total_30d_units": sum(units_by_day.values()),
        "projected_7d_revenue_inr": sum(f["predicted_revenue_inr"] for f in forecast_days),
        "slope_per_day_inr": round(slope, 1),
        "daily_sales": daily_sales,
        "forecast_days": forecast_days,
        "top_sellers": top_sellers,
        "low_stock_alerts": low_stock,
        "low_stock_threshold": 15,
    }
