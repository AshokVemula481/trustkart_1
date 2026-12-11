"""
TrustKart Fake-Review Model Evaluation Script (For Viva Demonstration)
---------------------------------------------------------------------
Loads the seeded reviews, performs an 80/20 stratified train/test split,
trains the TF-IDF + Behavioral Features Logistic Regression classifier,
and prints:
  - Accuracy
  - Precision
  - Recall
  - F1-Score
  - Confusion Matrix (TP, FP, FN, TN)

Also refreshes Trust Scores and review flags in the local SQLite database.

Usage:
  python3 ml/evaluate.py
"""

from __future__ import annotations

import random
from pathlib import Path

from fake_review_model import (
    engineer_features,
    load_reviews_from_db,
    score_all_reviews_in_sqlite,
    train_and_predict,
)


def stratified_split(rows: list[dict], test_ratio: float = 0.2, seed: int = 42):
    rng = random.Random(seed)
    positives = [r for r in rows if int(r["ground_truth_fake"]) == 1]
    negatives = [r for r in rows if int(r["ground_truth_fake"]) == 0]
    rng.shuffle(positives)
    rng.shuffle(negatives)

    p_cut = max(1, int(len(positives) * test_ratio))
    n_cut = max(1, int(len(negatives) * test_ratio))

    test_rows = positives[:p_cut] + negatives[:n_cut]
    train_rows = positives[p_cut:] + negatives[n_cut:]
    return train_rows, test_rows


def evaluate() -> None:
    records = load_reviews_from_db()
    if not records:
        print("No reviews found in database. Run `python3 db/seed.py` first.")
        return

    enriched = engineer_features(records)
    train_rows, test_rows = stratified_split(enriched, test_ratio=0.2, seed=42)

    probs, engine_name = train_and_predict(train_rows, test_rows)
    y_true = [int(r["ground_truth_fake"]) for r in test_rows]
    y_pred = [1 if p >= 0.5 else 0 for p in probs]

    tp = sum(1 for yt, yp in zip(y_true, y_pred) if yt == 1 and yp == 1)
    tn = sum(1 for yt, yp in zip(y_true, y_pred) if yt == 0 and yp == 0)
    fp = sum(1 for yt, yp in zip(y_true, y_pred) if yt == 0 and yp == 1)
    fn = sum(1 for yt, yp in zip(y_true, y_pred) if yt == 1 and yp == 0)

    total = len(y_true)
    accuracy = (tp + tn) / total if total else 0.0
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0

    print("=" * 68)
    print("  TrustKart — Fake-Review Detection Model Evaluation (80/20 Split)")
    print("=" * 68)
    print(f"  Pipeline   : {engine_name}")
    print(f"  Dataset    : {len(enriched)} total reviews ({len(train_rows)} train / {len(test_rows)} test)")
    print(f"  Features   : TF-IDF (1-2 grams) + review_length + time_gap_minutes")
    print(f"               + account_age_days + rating_extremity + repetitive_phrase")
    print("-" * 68)
    print(f"  Accuracy   : {accuracy * 100:6.2f}%")
    print(f"  Precision  : {precision * 100:6.2f}%")
    print(f"  Recall     : {recall * 100:6.2f}%")
    print(f"  F1-Score   : {f1 * 100:6.2f}%")
    print("-" * 68)
    print("  Confusion Matrix (Rows = Actual, Columns = Predicted):")
    print("                       Pred Genuine (0)   Pred Fake (1)")
    print(f"    Actual Genuine (0)       {tn:4d}              {fp:4d}")
    print(f"    Actual Fake    (1)       {fn:4d}              {tp:4d}")
    print("=" * 68)

    # Also update the live SQLite database with model predictions & Trust Scores
    summary = score_all_reviews_in_sqlite()
    print(
        f"  Database updated: {summary['products_scored']} products scored, "
        f"{summary['flagged_reviews']}/{summary['total_reviews']} reviews flagged."
    )


if __name__ == "__main__":
    evaluate()
