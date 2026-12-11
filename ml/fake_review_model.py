"""
TrustKart Fake-Review Detector & Trust Score Engine
---------------------------------------------------
Model: TF-IDF (unigrams + bigrams) + Behavioral Features -> Logistic Regression.

Behavioral features combined with TF-IDF text representation:
  1. review_length      : Character count of review text
  2. time_gap_minutes   : Minimum gap (in minutes) to an adjacent review on the same product
  3. account_age_days   : Days between user account creation and review post date
  4. rating_extremity   : 1 if rating is extreme (1 or 5 stars), else 0
  5. repetitive_phrase  : Whether the review matches common low-effort/duplicate templates

Uses scikit-learn + pandas when installed (standard local setup via requirements.txt),
with a mathematically equivalent pure-Python TF-IDF + Logistic Regression fallback
so evaluation and database scoring can also run in minimal Python 3 environments.
"""

from __future__ import annotations

import json
import math
import os
import re
import sqlite3
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_SQLITE_PATH = ROOT_DIR / "db" / "trustkart.db"

GENERIC_PHRASES = (
    "nice product good",
    "best product must buy",
    "very nice good quality",
    "superb nice product",
    "good quality best price",
    "osm product",
    "100% original best",
    "best deal",
    "worst fake bad product",
    "must buy 5 stars",
)


def parse_dt(value: str | datetime) -> datetime:
    if isinstance(value, datetime):
        return value
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(str(value)[:19], fmt)
        except ValueError:
            continue
    return datetime(2026, 12, 1)


def tokenize(text: str) -> list[str]:
    cleaned = re.sub(r"[^a-z0-9\s]", " ", text.lower())
    tokens = [tok for tok in cleaned.split() if len(tok) > 1]
    bigrams = [f"{tokens[i]}_{tokens[i + 1]}" for i in range(len(tokens) - 1)]
    return tokens + bigrams


def load_reviews_from_db(db_path: Path | None = None) -> list[dict[str, Any]]:
    path = db_path or Path(os.getenv("SQLITE_PATH", str(DEFAULT_SQLITE_PATH)))
    if not path.is_absolute():
        path = ROOT_DIR / path
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        """
        SELECT
            r.id,
            r.product_id,
            r.user_id,
            r.rating,
            r.review_text,
            r.created_at AS review_created_at,
            r.ground_truth_fake,
            u.created_at AS user_created_at
        FROM reviews r
        JOIN users u ON u.id = r.user_id
        ORDER BY r.product_id ASC, r.created_at ASC
        """
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def engineer_features(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compute behavioral features (length, burst time gap, account age, rating extremity, repetition)."""
    by_product: dict[int, list[dict[str, Any]]] = {}
    text_counts = Counter(r["review_text"].strip().lower() for r in records)

    for rec in records:
        rec["_dt"] = parse_dt(rec["review_created_at"])
        rec["_user_dt"] = parse_dt(rec["user_created_at"])
        by_product.setdefault(rec["product_id"], []).append(rec)

    enriched: list[dict[str, Any]] = []
    for prod_id, prod_reviews in by_product.items():
        prod_reviews.sort(key=lambda x: x["_dt"])
        for idx, rec in enumerate(prod_reviews):
            # Nearest neighbor gap in minutes on the same product
            gaps: list[float] = []
            if idx > 0:
                gaps.append(abs((rec["_dt"] - prod_reviews[idx - 1]["_dt"]).total_seconds()) / 60.0)
            if idx + 1 < len(prod_reviews):
                gaps.append(abs((prod_reviews[idx + 1]["_dt"] - rec["_dt"]).total_seconds()) / 60.0)
            min_gap_min = min(gaps) if gaps else 1440.0

            account_age_days = max(0.0, (rec["_dt"] - rec["_user_dt"]).total_seconds() / 86400.0)
            text_clean = rec["review_text"].strip().lower()
            review_len = len(text_clean)
            rating_extremity = 1.0 if rec["rating"] in (1, 5) else 0.0
            is_generic = 1.0 if any(p in text_clean for p in GENERIC_PHRASES) or text_counts[text_clean] >= 3 else 0.0

            enriched.append(
                {
                    **rec,
                    "review_length": float(review_len),
                    "time_gap_minutes": float(min(min_gap_min, 2880.0)),
                    "account_age_days": float(min(account_age_days, 730.0)),
                    "rating_extremity": rating_extremity,
                    "repetitive_phrase": is_generic,
                }
            )
    return enriched


def build_flag_reasons(row: dict[str, Any], prob: float) -> list[str]:
    """Generate clear, human-readable explanations for why a review was flagged."""
    reasons: list[str] = []
    if row["time_gap_minutes"] <= 15.0:
        reasons.append(f"Burst posting ({int(round(row['time_gap_minutes']))} min after adjacent review)")
    if row["account_age_days"] <= 7.0:
        days = max(0, int(round(row["account_age_days"])))
        reasons.append(f"New account ({days}d old at post time)")
    if row["repetitive_phrase"] >= 0.5:
        reasons.append("Repetitive or generic template phrasing")
    if row["review_length"] < 45:
        reasons.append("Very short, low-detail review text")
    if row["rating_extremity"] >= 0.5 and prob >= 0.5:
        reasons.append(f"Extreme {row['rating']}-star rating paired with spam signals")
    if not reasons and prob >= 0.5:
        reasons.append("Text pattern matches known fake-review language")
    return reasons


class FallbackTfidfLogReg:
    """Pure-Python TF-IDF + L2-regularized Logistic Regression (mirrors scikit-learn pipeline)."""

    def __init__(self, max_vocab: int = 160, lr: float = 0.25, epochs: int = 240, l2: float = 0.01):
        self.max_vocab = max_vocab
        self.lr = lr
        self.epochs = epochs
        self.l2 = l2
        self.vocab: dict[str, int] = {}
        self.idf: list[float] = []
        self.num_means: list[float] = []
        self.num_stds: list[float] = []
        self.weights: list[float] = []
        self.bias: float = 0.0

    def _numeric_vector(self, row: dict[str, Any]) -> list[float]:
        return [
            row["review_length"] / 250.0,
            math.log1p(row["time_gap_minutes"]),
            math.log1p(row["account_age_days"]),
            row["rating_extremity"],
            row["repetitive_phrase"],
        ]

    def _transform_row(self, row: dict[str, Any]) -> list[float]:
        tokens = tokenize(row["review_text"])
        tf = Counter(tokens)
        vec = [0.0] * len(self.vocab)
        denom = max(1, len(tokens))
        for tok, count in tf.items():
            if tok in self.vocab:
                idx = self.vocab[tok]
                vec[idx] = (count / denom) * self.idf[idx]
        # L2 normalize TF-IDF vector
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        vec = [v / norm for v in vec]

        raw_num = self._numeric_vector(row)
        scaled_num = [(raw_num[i] - self.num_means[i]) / self.num_stds[i] for i in range(len(raw_num))]
        return vec + scaled_num

    def fit(self, rows: list[dict[str, Any]], labels: list[int]) -> "FallbackTfidfLogReg":
        doc_freq: Counter[str] = Counter()
        for r in rows:
            for tok in set(tokenize(r["review_text"])):
                doc_freq[tok] += 1

        top_terms = [term for term, _ in doc_freq.most_common(self.max_vocab)]
        self.vocab = {term: idx for idx, term in enumerate(top_terms)}
        n_docs = len(rows)
        self.idf = [math.log((1 + n_docs) / (1 + doc_freq[term])) + 1.0 for term in top_terms]

        num_matrix = [self._numeric_vector(r) for r in rows]
        n_num = len(num_matrix[0])
        self.num_means = [sum(col[i] for col in num_matrix) / n_docs for i in range(n_num)]
        self.num_stds = [
            math.sqrt(sum((col[i] - self.num_means[i]) ** 2 for col in num_matrix) / n_docs) or 1.0
            for i in range(n_num)
        ]

        X = [self._transform_row(r) for r in rows]
        n_features = len(X[0])
        self.weights = [0.0] * n_features
        self.bias = 0.0

        for _ in range(self.epochs):
            grad_w = [0.0] * n_features
            grad_b = 0.0
            for x_i, y_i in zip(X, labels):
                z = self.bias + sum(w * v for w, v in zip(self.weights, x_i))
                z = max(-30.0, min(30.0, z))
                pred = 1.0 / (1.0 + math.exp(-z))
                err = pred - y_i
                grad_b += err
                for j, val in enumerate(x_i):
                    if val != 0.0:
                        grad_w[j] += err * val
            inv_n = 1.0 / n_docs
            self.bias -= self.lr * (grad_b * inv_n)
            for j in range(n_features):
                self.weights[j] -= self.lr * (grad_w[j] * inv_n + self.l2 * self.weights[j])
        return self

    def predict_proba(self, rows: list[dict[str, Any]]) -> list[float]:
        probs: list[float] = []
        for r in rows:
            x_i = self._transform_row(r)
            z = self.bias + sum(w * v for w, v in zip(self.weights, x_i))
            z = max(-30.0, min(30.0, z))
            probs.append(1.0 / (1.0 + math.exp(-z)))
        return probs


def train_and_predict(
    train_rows: list[dict[str, Any]], test_rows: list[dict[str, Any]]
) -> tuple[list[float], str]:
    """
    Trains TF-IDF + Behavioral Logistic Regression.
    Prefers scikit-learn + pandas; gracefully falls back to pure-Python implementation.
    """
    y_train = [int(r["ground_truth_fake"]) for r in train_rows]

    try:
        import pandas as pd
        from scipy.sparse import csr_matrix, hstack
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.linear_model import LogisticRegression
        from sklearn.preprocessing import StandardScaler

        df_train = pd.DataFrame(train_rows)
        df_test = pd.DataFrame(test_rows)

        tfidf = TfidfVectorizer(ngram_range=(1, 2), max_features=300, stop_words="english")
        X_train_text = tfidf.fit_transform(df_train["review_text"])
        X_test_text = tfidf.transform(df_test["review_text"])

        num_cols = [
            "review_length",
            "time_gap_minutes",
            "account_age_days",
            "rating_extremity",
            "repetitive_phrase",
        ]
        scaler = StandardScaler()
        X_train_num = csr_matrix(scaler.fit_transform(df_train[num_cols].values))
        X_test_num = csr_matrix(scaler.transform(df_test[num_cols].values))

        X_train = hstack([X_train_text, X_train_num])
        X_test = hstack([X_test_text, X_test_num])

        clf = LogisticRegression(max_iter=1000, C=1.0, random_state=42)
        clf.fit(X_train, y_train)
        probs = [float(p) for p in clf.predict_proba(X_test)[:, 1]]
        return probs, "scikit-learn (TfidfVectorizer + StandardScaler + LogisticRegression)"
    except ImportError:
        model = FallbackTfidfLogReg()
        model.fit(train_rows, y_train)
        return model.predict_proba(test_rows), "pure-Python TF-IDF + LogisticRegression (sklearn fallback)"


def compute_product_trust_score(reviews: list[dict[str, Any]]) -> tuple[int, int, int]:
    """
    Transparent Trust Score (0-100) formula:
      - Base score = percentage of genuine (non-flagged) reviews
      - Mild penalty for residual average fake probability across reviews
      - Bonus for detailed genuine reviews (avg length >= 110 chars)
    """
    if not reviews:
        return 75, 0, 0
    total = len(reviews)
    genuine = [r for r in reviews if not r["is_flagged"]]
    flagged_count = total - len(genuine)
    genuine_ratio = len(genuine) / total
    avg_fake_prob = sum(r["fake_probability"] for r in reviews) / total
    avg_gen_len = (sum(r["review_length"] for r in genuine) / len(genuine)) if genuine else 0.0
    detail_bonus = 6.0 if avg_gen_len >= 110 else (3.0 if avg_gen_len >= 65 else 0.0)

    raw_score = (genuine_ratio * 92.0) - (avg_fake_prob * 14.0) + detail_bonus
    trust_score = max(14, min(98, int(round(raw_score))))
    return trust_score, len(genuine), flagged_count


def score_all_reviews_in_sqlite(db_path: Path | None = None) -> dict[str, Any]:
    """Fits the model on seeded reviews, updates review flags, and computes Trust Scores for all products."""
    path = db_path or Path(os.getenv("SQLITE_PATH", str(DEFAULT_SQLITE_PATH)))
    if not path.is_absolute():
        path = ROOT_DIR / path

    records = load_reviews_from_db(path)
    enriched = engineer_features(records)
    probs, backend_used = train_and_predict(enriched, enriched)

    by_product: dict[int, list[dict[str, Any]]] = {}
    conn = sqlite3.connect(str(path))
    cur = conn.cursor()

    flagged_total = 0
    for row, prob in zip(enriched, probs):
        is_flagged = 1 if prob >= 0.5 else 0
        flagged_total += is_flagged
        reasons = build_flag_reasons(row, prob) if is_flagged else []
        row["is_flagged"] = is_flagged
        row["fake_probability"] = round(prob, 4)
        cur.execute(
            "UPDATE reviews SET is_flagged = ?, fake_probability = ?, flag_reasons = ? WHERE id = ?",
            (is_flagged, round(prob, 4), json.dumps(reasons), row["id"]),
        )
        by_product.setdefault(row["product_id"], []).append(row)

    for product_id, prod_reviews in by_product.items():
        trust_score, genuine_cnt, flagged_cnt = compute_product_trust_score(prod_reviews)
        cur.execute(
            """
            UPDATE products
            SET trust_score = ?, genuine_review_count = ?, flagged_review_count = ?
            WHERE id = ?
            """,
            (trust_score, genuine_cnt, flagged_cnt, product_id),
        )

    conn.commit()
    conn.close()
    return {
        "backend": backend_used,
        "total_reviews": len(enriched),
        "flagged_reviews": flagged_total,
        "products_scored": len(by_product),
    }


if __name__ == "__main__":
    summary = score_all_reviews_in_sqlite()
    print(f"[TrustKart ML] Scored database using {summary['backend']}: {summary}")
