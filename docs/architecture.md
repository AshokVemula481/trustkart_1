# TrustKart — System Architecture, Diagrams & Algorithm Reference

**Project:** TrustKart — AI-Powered Multilingual E-Commerce Assistant for Indian Shoppers  
**Course:** B.Tech 4th-Year Minor Project (Uttaranchal University, CSP-01)

---

## 1. System Architecture Overview

TrustKart follows a clean **Three-Tier Service-Oriented Architecture** designed for transparency, offline resilience, and strict security boundaries between buyer-facing data and confidential seller pricing:

1. **Presentation Layer (`/src`, React 19 + Vite + Tailwind CSS v4)**
   - Renders an uncluttered storefront with prominent Trust Scores, contextual slide-over drawers (AI Bargaining, Plan My Budget, Shopping Bag), Web Speech API voice search (`en-IN` / `hi-IN`), Google `<model-viewer>` interactive 3D/AR inspection, and Chart.js admin analytics.
   - Holds the authenticated JWT strictly in React memory (never persisted in `localStorage`) and never receives confidential seller pricing (`min_price_inr`).
2. **Application & AI Orchestration Layer (`/backend/main.py` FastAPI; mirrored in `/server.ts` Express preview bridge)**
   - Exposes REST endpoints for authentication (salted `scrypt` + HS256 JWT + RBAC), Hindi/Hinglish + Levenshtein fuzzy search, Trust Score & flagged-review inspection, deterministic 5-round bargaining, budget planning, explainable recommendations, checkout (UPI / Card / COD), and admin inventory + demand-forecast insights.
   - Calls the **Anthropic Claude API** exclusively from the backend using `.env` variables (`ANTHROPIC_API_KEY`, `CLAUDE_MODEL`). Every LLM feature includes a deterministic rule-based fallback so the platform runs cleanly offline or without API credits.
3. **Machine Learning & Data Layer (`/ml` + `/db`)**
   - **Database:** Normalized relational schema (`/db/schema.sql`) targeting MySQL 8+ with a zero-setup SQLite fallback (`DB_ENGINE=sqlite`).
   - **ML Pipelines:**
     - `/ml/fake_review_model.py` & `/ml/evaluate.py`: TF-IDF + Behavioral Logistic Regression fake-review detector and Trust Score engine.
     - `/ml/recommender.py`: Hybrid Content-Based (TF-IDF Cosine Similarity) + Item-Item Collaborative Filtering engine.

```mermaid
flowchart LR
    subgraph Client["Presentation Tier (React + Vite + Tailwind)"]
        UI["Storefront & PDP"]
        Voice["Web Speech API\n(en-IN / hi-IN)"]
        Viewer3D["Google <model-viewer>\n3D / AR (.glb)"]
        Charts["Chart.js Admin\nInsights & Forecast"]
    end

    subgraph Backend["Application & AI Tier (FastAPI / Express)"]
        Auth["Auth & RBAC\n(scrypt + HS256 JWT)"]
        Search["Hindi Dict +\nLevenshtein Search"]
        Bargain["Deterministic 5-Round\nBargain Floor Engine"]
        Budget["Budget Planner\n(JSON + Rules)"]
        Insights["3-Day MA +\nOLS Forecast"]
        Claude["Anthropic Claude API\n(Server-side + Fallback)"]
    end

    subgraph DataML["ML & Relational Storage Tier"]
        FakeML["TF-IDF + Behavioral\nLogReg (ml/evaluate.py)"]
        RecML["Hybrid TF-IDF +\nItem-Item CF"]
        DB[("MySQL 8+ /\nSQLite Fallback")]
    end

    UI --> Auth & Search & Bargain & Budget
    Voice --> Search
    UI --> Viewer3D
    Charts --> Insights

    Bargain --> Claude
    Budget --> Claude
    Search --> DB
    Auth --> DB
    Bargain --> DB
    Budget --> DB
    Insights --> DB
    FakeML <--> DB
    RecML <--> DB
```

---

## 2. Entity-Relationship (ER) Diagram

The relational database (`/db/schema.sql`) uses 8 normalized tables with foreign keys enforcing referential integrity across users, products, ML-audited reviews, orders, negotiation locks, and shopper interaction history.

```mermaid
erDiagram
    USERS ||--o{ REVIEWS : "writes"
    USERS ||--o{ ORDERS : "places"
    USERS ||--o{ BARGAIN_SESSIONS : "starts"
    USERS ||--o{ BARGAIN_LOCKS : "holds"
    USERS ||--o{ USER_INTERACTIONS : "generates"

    PRODUCTS ||--o{ REVIEWS : "receives"
    PRODUCTS ||--o{ ORDER_ITEMS : "ordered_in"
    PRODUCTS ||--o{ BARGAIN_SESSIONS : "negotiated_for"
    PRODUCTS ||--o{ BARGAIN_LOCKS : "locked_on"
    PRODUCTS ||--o{ USER_INTERACTIONS : "targeted_by"

    ORDERS ||--|{ ORDER_ITEMS : "contains"

    USERS {
        int id PK
        varchar name
        varchar email UK
        varchar password_hash
        varchar role
        datetime created_at
    }

    PRODUCTS {
        int id PK
        varchar name
        varchar category
        varchar brand
        text description
        int price_inr
        int min_price_inr "Secret floor (admin/backend only)"
        int stock
        varchar image_url
        varchar model_3d_url
        int trust_score
        int genuine_review_count
        int flagged_review_count
        datetime created_at
    }

    REVIEWS {
        int id PK
        int product_id FK
        int user_id FK
        int rating
        text review_text
        tinyint ground_truth_fake
        tinyint is_flagged
        double fake_probability
        text flag_reasons
        datetime created_at
    }

    ORDERS {
        int id PK
        int user_id FK
        varchar payment_method
        varchar payment_status
        varchar order_status
        int total_inr
        varchar shipping_name
        varchar shipping_phone
        text shipping_address
        varchar shipping_pincode
        datetime created_at
    }

    ORDER_ITEMS {
        int id PK
        int order_id FK
        int product_id FK
        int quantity
        int unit_price_inr
    }

    BARGAIN_SESSIONS {
        int id PK
        varchar session_token UK
        int product_id FK
        int user_id FK
        int round_count
        varchar status
        int last_offer_inr
        int last_counter_inr
        datetime created_at
    }

    BARGAIN_LOCKS {
        int id PK
        varchar lock_code UK
        int product_id FK
        int user_id FK
        int locked_price_inr
        datetime expires_at
        tinyint redeemed
    }

    USER_INTERACTIONS {
        int id PK
        int user_id FK
        int product_id FK
        varchar interaction_type
        datetime created_at
    }
```

---

## 3. Data Flow Diagrams (DFD)

### 3.1 DFD Level 0 (Context Diagram)

```mermaid
flowchart LR
    Shopper["Shopper\n(Customer)"]
    Admin["Store Admin"]
    Claude["Anthropic Claude API\n(External LLM)"]

    System(("0.0\nTrustKart\nAI E-Commerce\nSystem"))

    Shopper -- "Voice/Hindi/Text queries,\nbargain offers, budget goals,\nreviews & orders" --> System
    System -- "Audited catalog, Trust Scores,\nflagged reasons, price locks,\nrecommendations & receipts" --> Shopper

    Admin -- "Product CRUD, secret min_price,\nrestock & order status updates" --> System
    System -- "Sales trends, 7-day forecast,\ntop sellers & low-stock alerts" --> Admin

    System -- "Genuine reviews only,\nbackend-approved counter price,\nbudget goal prompt" --> Claude
    Claude -- "Pros/Cons/Avoid JSON,\npolite negotiation reply,\ncategory split JSON" --> System
```

### 3.2 DFD Level 1 (Core Processes & Data Stores)

```mermaid
flowchart TB
    Shopper["Shopper"]
    Admin["Store Admin"]
    Claude["Claude API\n(w/ Rule Fallback)"]

    P1(("1.0\nAuth & RBAC"))
    P2(("2.0\nHindi + Fuzzy\nCatalog Search"))
    P3(("3.0\nFake-Review ML &\nReview Summary"))
    P4(("4.0\nAI Bargaining &\nPrice Lock"))
    P5(("5.0\nBudget Planner &\nRecommender"))
    P6(("6.0\nCheckout &\nOrder Engine"))
    P7(("7.0\nAdmin Inventory &\nDemand Forecast"))

    D1[("D1: users")]
    D2[("D2: products")]
    D3[("D3: reviews")]
    D4[("D4: bargain_sessions\n& bargain_locks")]
    D5[("D5: orders &\norder_items")]
    D6[("D6: user_interactions")]

    Shopper --> P1 & P2 & P3 & P4 & P5 & P6
    Admin --> P1 & P7

    P1 <--> D1
    P2 <--> D2
    P3 <--> D2 & D3 & D1
    P3 <--> Claude
    P4 <--> D2 & D4
    P4 <--> Claude
    P5 <--> D2 & D6
    P5 <--> Claude
    P6 <--> D2 & D4 & D5 & D6
    P7 <--> D2 & D5
```

---

## 4. Core Algorithm Explanations (Synopsis Ready)

### 4.1 Fake-Review Detection & Trust Score (`/ml/fake_review_model.py`)
- **Feature Engineering:** Each review combines textual and behavioral signals:
  1. **Textual TF-IDF (Unigrams + Bigrams):** Captures generic spam phrasing (e.g., *"nice product good"*, *"must buy 5 stars"*).
  2. **Review Length (`word_count`):** Flags ultra-short low-effort praise.
  3. **Burst Posting Gap (`time_gap_minutes`):** Minimum timestamp gap to the nearest neighboring review on the same product (coordinated review farms post within minutes).
  4. **Account Age (`account_age_days`):** Days between user signup and review timestamp (newly created spam accounts have near-zero age).
  5. **Rating Extremity:** Binary indicator for 1★ or 5★ ratings.
  6. **Repetitive Phrase Indicator:** Detects known generic spam lexicon patterns.
- **Classifier:** L2-regularized **Logistic Regression** (`P(fake | x) = sigmoid(w·x + b)`) trained on an 80/20 stratified split and evaluated via `/ml/evaluate.py` (printing Accuracy, Precision, Recall, F1, and Confusion Matrix).
- **Explainable Flags:** Reviews with `P(fake) >= 0.50` are quarantined (`is_flagged = 1`) and tagged with human-readable reasons (e.g., *"Posted inside a rapid review burst (gap: 4 min)"*, *"Brand-new account (1 day old)"*).
- **Trust Score Formula (0–100):** Combines genuine review ratio, average genuine star rating, and a penalty for high fake-review concentration:
  - `clean_ratio = genuine_count / total_reviews`
  - `rating_quality = avg_genuine_rating / 5.0`
  - `trust_score = clamp(round(100 * (0.55 * clean_ratio + 0.35 * rating_quality + 0.10) - burst_penalty), 12, 99)`

### 4.2 Genuine-Only Review Summary
- Quarantined (`is_flagged = 1`) reviews are excluded at the SQL/service layer before summarization.
- Only genuine reviews are sent to Anthropic Claude to return structured JSON (`pros`, `cons`, `who_should_not_buy`).
- If `ANTHROPIC_API_KEY` is absent or unreachable, a deterministic keyword-frequency extractor produces the exact same structure offline.

### 4.3 Backend-Enforced 5-Round AI Bargaining Engine
- **Security Guarantee:** `min_price_inr` never leaves the backend and is **never included in the LLM prompt** (eliminating prompt-injection price leaks).
- **Concession Schedule:** Across up to 5 rounds, the backend computes a deterministic counter-price using a stepped concession curve `[0.35, 0.55, 0.74, 0.89, 1.0]` over the seller margin `(price_inr - min_price_inr)`, clamped with `max(min_price_inr, step_counter)`.
- **Time-Limited Cart Lock:** Accepting an approved price generates a single-use `bargain_locks` record (`TK-XXXXXXXXXX`) valid for 15 minutes and verified again inside `POST /api/orders`.

### 4.4 "Plan My Budget" Structured Allocator
- Parses a natural-language Indian shopping goal (e.g., *"Set up my hostel room under Rs 8000"*) into category percentage splits via Claude JSON output (or keyword-to-category rules offline).
- Queries in-stock products ordered by `trust_score DESC, price_inr ASC` and greedily packs high-trust items so total cart cost never exceeds `budget_inr`.

### 4.5 Hybrid Explainable Recommender (`/ml/recommender.py`)
- **Content-Based Filtering (52% weight):** TF-IDF cosine similarity over `category + brand + name + description`.
- **Item-Item Collaborative Filtering (48% weight):** Cosine similarity over user-item interaction vectors (`purchase = 2.0`, `view = 1.0`) from `user_interactions`.
- **Explainability:** Each recommended product inspects which component contributed most strongly (`Content + Collaborative`, `Collaborative Filtering`, or `Content Similarity`) and generates a plain-English reason such as *"Because you viewed Prestige Electric Kettle — frequently paired by similar shoppers"*.

### 4.6 Multilingual Voice + Hindi/Hinglish Fuzzy Search
- Browser **Web Speech API** (`SpeechRecognition` / `webkitSpeechRecognition`) supports `en-IN` and `hi-IN` voice capture and populates the search query.
- The backend maps Devanagari Hindi (e.g., `जूता`, `चश्मा`, `केतली`, `घड़ी`) and Romanized Hinglish (e.g., `joota`, `chashma`, `ketli`, `botal`) to catalog English keywords before running **Levenshtein Edit Distance** fuzzy token matching (similarity threshold `>= 0.68`) for typo tolerance.

### 4.7 Admin Demand Forecast (3-Day Moving Average + OLS Linear Regression)
- Aggregates 30 days of historical INR order revenue into daily buckets `y_0, y_1, ..., y_29`.
- Computes a **3-day Moving Average** `MA3[i] = mean(y[max(0, i-2) .. i])` to smooth short-term volatility.
- Fits **Ordinary Least Squares (OLS) Linear Regression**:
  - `m = sum((x_i - x̄)(y_i - ȳ)) / sum((x_i - x̄)^2)`
  - `b = ȳ - m * x̄`
  - Projects `ŷ_{30+k} = max(0, round(m * (29 + k) + b))` for `k = 1..7` days and renders the actual curve, moving average, and 7-day dashed forecast in Chart.js alongside Top Sellers and Low-Stock Alerts (`stock <= 15`).
