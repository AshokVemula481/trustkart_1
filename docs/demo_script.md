# TrustKart — 5-Minute Live Viva Demo Script

**Project:** TrustKart (B.Tech 4th-Year Minor Project, Uttaranchal University, CSP-01)  
**Target Duration:** ~5 minutes (plus 15-second terminal ML proof)

---

## Pre-Demo Checklist (30 seconds before examiner arrives)
1. Ensure database is freshly seeded and ML-evaluated:
   ```bash
   python3 db/seed.py && python3 ml/evaluate.py
   ```
   *(Keep the terminal visible in a second tab so you can immediately point to Accuracy, Precision, Recall, F1, and the Confusion Matrix.)*
2. Start the app (`npm run dev` on `http://localhost:3000`, or FastAPI on `:8000` + Vite frontend).
3. Open **Chrome or Edge** (for Web Speech API voice search & `<model-viewer>` WebGL 3D rendering).

---

## Step-by-Step 5-Minute Demo Flow

### 0:00 – 0:40 | 1. Browse & Clean Uncluttered Storefront
- **Action:** Show the homepage split hero and scroll into the 48-product Indian catalog (all priced in INR `₹`).
- **Point out:** Zero sponsored listings, zero fake countdown timers, category filters (`Electronics`, `Fashion`, `Home`, `Hostel Essentials`, `Gifts`, `Accessories`), price filters, and typo-tolerant search (type **`hedphones`** or **`ketle`** to show Levenshtein fuzzy search matching immediately).
- **Viva Line:** *"Unlike crowded marketplaces, TrustKart ranks items by ML-verified Trust Score rather than paid ad slots."*

### 0:40 – 1:15 | 2. Trust Score & Honest Buyer Summary
- **Action:** Click a high-trust product (e.g., **boAt Nirvana Studio ANC Headphones** or **Prestige Electric Kettle**).
- **Point out:**
  - Prominent **Trust Score** (`90+/100`) showing genuine vs. flagged review counts.
  - **Honest Buyer Summary**: Confirmed Pros, Honest Caveats & Cons, and **"Who Should NOT Buy This"** — generated strictly from genuine reviews only (Claude API with automatic rule-based fallback).

### 1:15 – 1:55 | 3. Flagged Fake Reviews & Live ML Audit
- **Action:** Go back to Catalog, change Sort to **`Lowest Trust (Flagged Audit)`**, and open a suspicious listing (e.g., **Zebronics Sound Feast 80 Portable Speaker** or **Boult Audio Z40 Pro Earbuds**).
- **Point out:**
  - Low Trust Score clearly marked in crimson with explicit text.
  - Switch the **Review Transparency Ledger** tab to **`Flagged Fake`**. Show quarantined reviews like *"nice product good"* with exact ML risk % and human-readable reasons (rapid burst gap, brand-new account age, repetitive praise, short length).
  - *(Optional live flex)* Switch to your terminal tab to show `python3 ml/evaluate.py` metrics (~98.5% accuracy, 100% precision, ~94% recall, confusion matrix).

### 1:55 – 2:45 | 4. AI Bargaining Assistant (Backend Price Floor)
- **Action:** Click **`Negotiate Price with AI Assistant`** on the product page (opens the slide-over drawer).
- **Test Sequence:**
  1. Type a lowball offer (e.g., **`Can you do Rs 500?`**) — bot politely counters in steps across rounds (`Round 1/5`, `Round 2/5`).
  2. Push through to Round 5 or click **`Accept ₹... & Lock Deal`**.
- **Point out:**
  - Open **Bag** — show the **locked deal price** with the live **15-minute countdown timer** and lock code (`TK-...`).
  - **Viva Line:** *"The seller's hidden `min_price_inr` is enforced purely in backend code—never sent to the frontend and never placed in the Claude prompt—so prompt injection cannot break the price floor."*

### 2:45 – 3:25 | 5. "Plan My Budget" AI Cart Builder
- **Action:** Click **`Budget Planner`** in the top navigation bar.
- **Test Sequence:** Click or type **`Set up my hostel room under Rs 8000`** and click **`Build Plan`**.
- **Point out:**
  - Total stays strictly within `₹8,000` with remaining INR clearly shown.
  - Every suggested item includes a **one-line explanation** and its **Trust Score**.
  - Click **`Add All to Bag`** to move the entire curated bundle into the cart in one click (and show UPI / Card / **Cash on Delivery** checkout).

### 3:25 – 3:55 | 6. Explainable Recommendations
- **Action:** Scroll down on any Product Detail Page to **`Recommended Alternatives & Pairings`**, then return to **`Shop`** and scroll to **`Picked For You`**.
- **Point out:** Each recommendation displays its ML signal (`Content + Collaborative`, `Collaborative Filtering`, or `Content Similarity`) and a plain-English reason like *"Because you viewed … — frequently paired by similar shoppers"*.

### 3:55 – 4:30 | 7. Voice + Hindi Search & 3D/AR Product Viewer
- **Action (Voice + Hindi):**
  1. In the catalog search bar, click **`EN`** to toggle to **`हिं` (`hi-IN`)**.
  2. Click the **Mic** icon and say **`जूता`** (or type **`जूता`** / **`chashma`** / **`केतली`** if in a noisy viva room).
  3. Point out the live translation note (`Hindi/Hinglish mapped: "जूता" → "sneakers shoes"`) and matching results.
- **Action (3D / AR):**
  1. Click the **`3D / AR View`** filter button (shows all 5 3D-enabled flagship products) and open **Neeman's Cotton Classic Everyday Sneakers** or **Homesake Brass Table Lamp**.
  2. Click **`View in 3D / AR`** — rotate the live `.glb` model 360° with the mouse and point out WebXR/Scene Viewer AR support for phones.

### 4:30 – 5:00 | 8. Admin Dashboard (Chart.js Insights, Secret Floors & Orders)
- **Action:** Click **`Admin`** in the header (claim the first-time admin account or sign in as admin).
- **Point out:**
  1. **`Insights & Forecast` tab:**
     - **Chart.js Demand Forecast:** 30-day actual INR revenue, 3-day Moving Average, and 7-day OLS Linear Regression forecast (`+₹/day` slope).
     - **Top Selling Products** horizontal bar chart.
     - **Low-Stock Alerts (`<= 15 units`):** Click **`Restock +20`** on one low-stock item to show live database persistence and instant alert refresh.
  2. **`Products & Secret Floors` tab:** Show that **`Secret min_price`** is visible *only* to authenticated admins, plus **`Add Product`** / **`Edit`**.
  3. **`Customer Orders` tab:** Show seeded + newly placed orders and live status updates (`CONFIRMED → SHIPPED → DELIVERED`).

---

## Quick Backup Prompts If Offline During Viva
- All AI features (Review Summary, Bargaining copy, Budget Planner) automatically run their deterministic rule-based fallbacks with zero crashes when `ANTHROPIC_API_KEY` is blank or offline.
- If the exam room Wi-Fi blocks `.glb` model downloads, `Model3DModal` displays a clean fallback message instead of a broken screen.
