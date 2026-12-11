# TrustKart — Trustworthy AI Shopping Assistant

B.Tech 4th-Year Minor Project Prototype (Uttaranchal University, CSP-01).

TrustKart solves fake reviews, decision fatigue, rigid fixed pricing, and weak regional-language support with a calm, editorial storefront built for Indian shoppers.

## Project Structure

- `/src` — React (Vite) + Tailwind CSS frontend (Warm Editorial Minimal UI)
- `/backend` — Python FastAPI REST API + Anthropic Claude integration (with rule-based fallbacks)
- `/ml` — `fake_review_model.py` (TF-IDF + behavioral features Logistic Regression) & `evaluate.py` (viva metrics)
- `/db` — `schema.sql` (MySQL/SQLite relational schema with foreign keys) & `seed.py` (48 products, 330+ reviews)
- `/server.ts` — Express + Vite preview server (auto-proxies to FastAPI when `FASTAPI_PROXY_URL` is set)

---

## 10-Minute Local Setup (SQLite Zero-Config Default)

### 1. Configure Environment
```bash
cp .env.example .env
# Optional: set ANTHROPIC_API_KEY and CLAUDE_MODEL in .env
# (Every AI feature works automatically with a rule-based fallback if left empty.)
```

### 2. Seed Database & Run Fake-Review ML Evaluation
```bash
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt

# Seed 48 Indian-market products + 330+ genuine & synthetic fake reviews
python3 db/seed.py

# Print Accuracy, Precision, Recall, F1 & Confusion Matrix for viva + score Trust Scores
python3 ml/evaluate.py
```

### 3. Run Python FastAPI Backend (Port 8000)
```bash
uvicorn backend.main:app --reload --port 8000
```

### 4. Run Frontend (Port 3000)
```bash
npm install
# Set FASTAPI_PROXY_URL=http://127.0.0.1:8000 in .env to route all API calls to FastAPI
npm run dev
```
Open `http://localhost:3000`.

---

## Optional: Using MySQL Instead of SQLite

1. Create the database in MySQL:
   ```sql
   CREATE DATABASE trustkart CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
2. Update `.env`:
   ```env
   DB_ENGINE=mysql
   MYSQL_HOST=127.0.0.1
   MYSQL_PORT=3306
   MYSQL_USER=root
   MYSQL_PASSWORD=your_password
   MYSQL_DATABASE=trustkart
   ```
3. Run `python3 db/seed.py` to apply `db/schema.sql` and seed all tables.

---

## First-Time Admin Access

To keep credentials secure (no hardcoded passwords in source code), either:
- Click **Admin** in the top navigation bar to claim the first Admin account interactively, **or**
- Set `ADMIN_PASSWORD=your_chosen_password` in `.env` and sign in as `admin@trustkart.in`.
