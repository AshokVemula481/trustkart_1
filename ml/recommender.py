"""
TrustKart Explainable Hybrid Recommender (Tier 2)
-------------------------------------------------
Combines two simple, explainable recommendation algorithms:
  1. Content-Based Filtering:
     TF-IDF cosine similarity over (category + brand + name + description).
  2. Item-Item Collaborative Filtering:
     Cosine similarity over the user-item interaction matrix built from
     seeded & live views (weight 1.0) and purchases (weight 2.0).

Every recommendation includes a human-readable explanation such as:
  - "Because you viewed Prestige PKOSS 1.5L Stainless Electric Kettle"
  - "Shoppers who bought boAt Nirvana Studio ANC Headphones also chose this"
  - "Similar category and features to Nappa Dori Leather Bifold Wallet"
"""

from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any


def _tokenize(text: str) -> list[str]:
    return [t for t in re.sub(r"[^a-z0-9\s]", " ", text.lower()).split() if len(t) > 2]


def _compute_content_similarity(products: list[dict[str, Any]]) -> dict[int, dict[int, float]]:
    """Pairwise cosine similarity on TF-IDF product text representations."""
    docs = [
        f"{p['category']} {p['category']} {p['brand']} {p['name']} {p['description']}"
        for p in products
    ]
    ids = [int(p["id"]) for p in products]

    try:
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.metrics.pairwise import cosine_similarity

        vec = TfidfVectorizer(stop_words="english", max_features=600)
        mat = vec.fit_transform(docs)
        sim_matrix = cosine_similarity(mat)
        out: dict[int, dict[int, float]] = {}
        for i, pid in enumerate(ids):
            out[pid] = {ids[j]: float(sim_matrix[i, j]) for j in range(len(ids)) if i != j}
        return out
    except ImportError:
        pass

    # Pure-Python TF-IDF cosine similarity fallback
    tokenized = [_tokenize(d) for d in docs]
    df: Counter[str] = Counter()
    for toks in tokenized:
        for t in set(toks):
            df[t] += 1
    n_docs = max(1, len(docs))
    idf = {t: math.log((1 + n_docs) / (1 + c)) + 1.0 for t, c in df.items()}

    vectors: list[dict[str, float]] = []
    norms: list[float] = []
    for toks in tokenized:
        tf = Counter(toks)
        total = max(1, len(toks))
        v = {t: (c / total) * idf[t] for t, c in tf.items()}
        norm = math.sqrt(sum(val * val for val in v.values())) or 1.0
        vectors.append(v)
        norms.append(norm)

    out = {}
    for i, pid in enumerate(ids):
        row_sim: dict[int, float] = {}
        vi = vectors[i]
        for j, other_id in enumerate(ids):
            if i == j:
                continue
            vj = vectors[j]
            dot = sum(val * vj.get(term, 0.0) for term, val in vi.items())
            row_sim[other_id] = dot / (norms[i] * norms[j])
        out[pid] = row_sim
    return out


def _compute_item_collab_similarity(
    interactions: list[dict[str, Any]],
) -> dict[int, dict[int, float]]:
    """Item-item cosine similarity over user-item view/purchase vectors."""
    item_users: dict[int, dict[int, float]] = {}
    for row in interactions:
        uid = int(row["user_id"])
        pid = int(row["product_id"])
        weight = 2.0 if row.get("interaction_type") == "purchase" else 1.0
        item_users.setdefault(pid, {})
        item_users[pid][uid] = max(item_users[pid].get(uid, 0.0), weight)

    norms = {
        pid: math.sqrt(sum(w * w for w in umap.values())) or 1.0
        for pid, umap in item_users.items()
    }

    sim: dict[int, dict[int, float]] = {}
    pids = list(item_users.keys())
    for pid in pids:
        sim[pid] = {}
        u1 = item_users[pid]
        for other in pids:
            if pid == other:
                continue
            u2 = item_users[other]
            common = set(u1.keys()) & set(u2.keys())
            if not common:
                continue
            dot = sum(u1[u] * u2[u] for u in common)
            sim[pid][other] = dot / (norms[pid] * norms[other])
    return sim


def recommend_products(
    products: list[dict[str, Any]],
    interactions: list[dict[str, Any]],
    anchor_product_ids: list[int],
    limit: int = 4,
    mode: str = "product",
) -> list[dict[str, Any]]:
    """
    Generate top explainable recommendations given one or more anchor products.
    Strips hidden min_price_inr defensively.
    """
    if not products or not anchor_product_ids:
        return []

    by_id = {int(p["id"]): p for p in products}
    valid_anchors = [pid for pid in anchor_product_ids if pid in by_id]
    if not valid_anchors:
        return []

    content_sim = _compute_content_similarity(products)
    collab_sim = _compute_item_collab_similarity(interactions)
    anchor_set = set(valid_anchors)

    candidates: list[dict[str, Any]] = []
    for prod in products:
        cand_id = int(prod["id"])
        if cand_id in anchor_set or int(prod.get("stock", 0)) <= 0:
            continue

        best_score = -1.0
        best_anchor_id = valid_anchors[0]
        best_content = 0.0
        best_collab = 0.0

        for aid in valid_anchors:
            c_sim = content_sim.get(aid, {}).get(cand_id, 0.0)
            cf_sim = collab_sim.get(aid, {}).get(cand_id, 0.0)
            same_cat_boost = 0.08 if prod["category"] == by_id[aid]["category"] else 0.0
            trust_bonus = (float(prod.get("trust_score", 70)) / 100.0) * 0.12
            blended = (0.52 * c_sim) + (0.48 * cf_sim) + same_cat_boost + trust_bonus
            if blended > best_score:
                best_score = blended
                best_anchor_id = aid
                best_content = c_sim
                best_collab = cf_sim

        anchor_name = by_id[best_anchor_id]["name"]
        if mode == "history":
            if best_collab >= 0.25 and best_content >= 0.15:
                reason = f"Because you viewed {anchor_name} — frequently paired by similar shoppers"
                signal = "Content + Collaborative"
            elif best_collab >= 0.25:
                reason = f"Because you viewed {anchor_name} — popular co-purchase in similar baskets"
                signal = "Collaborative Filtering"
            else:
                reason = f"Because you viewed {anchor_name} — close match in category & specs"
                signal = "Content Similarity"
        else:
            if best_collab >= 0.25 and best_content >= 0.15:
                reason = f"Frequently bought with {anchor_name} & closely matched specs"
                signal = "Content + Collaborative"
            elif best_collab >= 0.25:
                reason = f"Shoppers who viewed {anchor_name} also chose this"
                signal = "Collaborative Filtering"
            else:
                reason = f"Similar category and everyday utility to {anchor_name}"
                signal = "Content Similarity"

        safe_prod = {k: v for k, v in prod.items() if k != "min_price_inr"}
        candidates.append(
            {
                "product": safe_prod,
                "reason": reason,
                "signal": signal,
                "score": round(best_score, 4),
            }
        )

    candidates.sort(key=lambda item: (-item["score"], -int(item["product"]["trust_score"])))
    return candidates[:limit]
