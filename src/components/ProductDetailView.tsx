import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Box, Check, Minus, Plus, ShieldAlert, Star, AlertTriangle, Tag } from 'lucide-react';
import { api } from '../api';
import {
  formatINR,
  type AuthUser,
  type BargainLock,
  type Product,
  type ProductDetailResponse,
  type RecommendationItem,
} from '../types';
import { BargainDrawer } from './BargainDrawer';
import { Model3DModal } from './Model3DModal';
import { ProductVisual, TrustScoreDisplay } from './TrustScoreDisplay';

interface ProductDetailViewProps {
  productId: number;
  user: AuthUser | null;
  token: string | null;
  onBack: () => void;
  onSelectProduct: (productId: number) => void;
  onAddToCart: (product: Product, quantity: number, bargainLock?: BargainLock) => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

export function ProductDetailView({
  productId,
  user,
  token,
  onBack,
  onSelectProduct,
  onAddToCart,
  onRequireAuth,
  onNotify,
}: ProductDetailViewProps) {
  const [data, setData] = useState<ProductDetailResponse | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [bargainOpen, setBargainOpen] = useState(false);
  const [model3DOpen, setModel3DOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [reviewTab, setReviewTab] = useState<'genuine' | 'flagged'>('genuine');

  // Live review submission form (audited immediately by ML detector)
  const [newRating, setNewRating] = useState(5);
  const [newText, setNewText] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const fetchDetail = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getProductDetail(productId);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load product details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setQuantity(1);
    setReviewTab('genuine');
    setBargainOpen(false);
    setModel3DOpen(false);
    fetchDetail();
    api
      .getRecommendations({ product_id: productId, limit: 3 }, token)
      .then((res) => setRecommendations(res.recommendations))
      .catch(() => setRecommendations([]));
  }, [productId, token]);

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    setReviewError(null);
    setSubmittingReview(true);
    try {
      await api.submitReview(productId, token, { rating: newRating, review_text: newText });
      setNewText('');
      await fetchDetail();
      onNotify('Review audited by our ML detector and added to the product ledger.');
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Could not post review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="h-5 w-32 bg-[#E5DEC9]/70 rounded animate-pulse mb-8" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-7 aspect-[4/3] bg-[#F3EFE6] rounded-xl animate-pulse" />
          <div className="lg:col-span-5 space-y-4">
            <div className="h-4 w-28 bg-[#E5DEC9]/70 rounded animate-pulse" />
            <div className="h-10 w-3/4 bg-[#E5DEC9]/70 rounded animate-pulse" />
            <div className="h-28 w-full bg-[#F3EFE6] rounded-xl animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-20 text-center">
        <p className="text-base text-[#9E2A2B] font-medium">{error || 'Product not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-6 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] rounded-lg cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Catalog
        </button>
      </div>
    );
  }

  const { product, avg_genuine_rating, genuine_reviews, flagged_reviews, review_summary } = data;
  const maxQty = Math.max(1, Math.min(product.stock, 10));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      {/* Breadcrumb back */}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#575D54] hover:text-[#181A17] transition-colors mb-8 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Back to Audited Catalog</span>
      </button>

      {/* Contiguous Two-Column Purchase Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Left: Studio Product Gallery */}
        <div className="lg:col-span-7 lg:sticky lg:top-24 space-y-4">
          <div className="rounded-xl overflow-hidden border border-[#E5DEC9]">
            <ProductVisual
              src={product.image_url}
              alt={product.name}
              category={product.category}
              focus={product.image_focus}
              aspectClass="aspect-[4/3]"
            />
          </div>
          {product.model_3d_url && (
            <button
              type="button"
              onClick={() => setModel3DOpen(true)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#181A17] bg-white hover:bg-[#F3EFE6] border border-[#E5DEC9] hover:border-[#B0893E] rounded-lg transition-colors cursor-pointer"
            >
              <Box className="w-4 h-4 text-[#8C6826]" aria-hidden="true" />
              <span>View in 3D / AR</span>
            </button>
          )}
          <div className="grid grid-cols-3 gap-4 pt-2 text-xs text-[#575D54] border-t border-[#E5DEC9]">
            <div>
              <p className="font-medium text-[#181A17]">Delivery</p>
              <p className="mt-0.5">Free over ₹999 · COD Ready</p>
            </div>
            <div>
              <p className="font-medium text-[#181A17]">Verified Rating</p>
              <p className="mt-0.5 font-mono tabular-nums">
                {avg_genuine_rating > 0 ? `${avg_genuine_rating} / 5.0` : 'Unrated'} ({genuine_reviews.length} real)
              </p>
            </div>
            <div>
              <p className="font-medium text-[#181A17]">Sponsored Bias</p>
              <p className="mt-0.5">None · Ranked by Trust</p>
            </div>
          </div>
        </div>

        {/* Right: Contiguous Purchase Column */}
        <div className="lg:col-span-5 space-y-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#575D54]">
              <span className="font-medium text-[#181A17]">{product.brand}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{product.category}</span>
            </div>
            <h1 className="mt-2 font-serif text-3xl sm:text-[2.1rem] leading-tight font-medium text-[#181A17]">
              {product.name}
            </h1>
            <div className="mt-4 flex items-baseline justify-between gap-4">
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#181A17]">
                {formatINR(product.price_inr)}
              </p>
              <p className="text-xs font-medium text-[#575D54] tabular-nums">
                {product.stock > 5
                  ? `In Stock (${product.stock} available)`
                  : product.stock > 0
                  ? `Low Stock (${product.stock} left)`
                  : 'Currently Out of Stock'}
              </p>
            </div>
          </div>

          <TrustScoreDisplay
            score={product.trust_score}
            genuineCount={product.genuine_review_count}
            flaggedCount={product.flagged_review_count}
            variant="detail"
          />

          <p className="text-[15px] leading-relaxed text-[#575D54]">{product.description}</p>

          {/* Quantity + Primary Purchase Action */}
          <div className="pt-2 space-y-3">
            <div className="flex items-center gap-4">
              <div className="inline-flex items-center border border-[#E5DEC9] bg-white rounded-lg">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={quantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="p-2.5 text-[#181A17] hover:bg-[#F3EFE6] disabled:opacity-40 rounded-l-lg cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-10 text-center font-mono text-sm font-medium tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={quantity >= maxQty}
                  onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                  className="p-2.5 text-[#181A17] hover:bg-[#F3EFE6] disabled:opacity-40 rounded-r-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={product.stock === 0}
                onClick={() => onAddToCart(product, quantity)}
                className="flex-1 px-6 py-3 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] disabled:bg-[#575D54]/40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {product.stock === 0
                  ? 'Out of Stock'
                  : `Add to Bag · ${formatINR(product.price_inr * quantity)}`}
              </button>
            </div>
            {product.stock > 0 && (
              <button
                type="button"
                onClick={() => setBargainOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-[#181A17] bg-[#F3EFE6] hover:bg-[#E5DEC9] border border-[#B0893E]/50 rounded-lg transition-colors cursor-pointer"
              >
                <Tag className="w-4 h-4 text-[#8C6826]" aria-hidden="true" />
                <span>Negotiate Price with AI Assistant</span>
              </button>
            )}
            <p className="text-xs text-[#575D54]">
              Inclusive of all Indian GST taxes. 7-day honest replacement guarantee.
            </p>
          </div>
        </div>
      </div>

      {/* Genuine-Only AI Review Summary */}
      <section className="mt-16 pt-12 border-t border-[#E5DEC9]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-8">
          <div>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#181A17]">
              Honest Buyer Summary
            </h2>
            <p className="mt-1 text-sm text-[#575D54]">
              Synthesized strictly from {review_summary.genuine_count} genuine reviews—all{' '}
              {flagged_reviews.length} flagged spam posts are excluded.
            </p>
          </div>
          <p className="text-xs font-mono text-[#575D54] whitespace-nowrap">
            Summary engine: {review_summary.source}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 bg-white border border-[#E5DEC9] rounded-xl p-6 sm:p-8">
          {/* Pros */}
          <div className="space-y-3">
            <h3 className="font-sans text-sm font-semibold text-[#1B4332]">
              Confirmed Pros
            </h3>
            <ul className="space-y-2.5 text-sm text-[#181A17] leading-relaxed">
              {review_summary.pros.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Cons */}
          <div className="space-y-3 md:border-l md:border-[#E5DEC9] md:pl-8">
            <h3 className="font-sans text-sm font-semibold text-[#8C6826]">
              Honest Caveats & Cons
            </h3>
            <ul className="space-y-2.5 text-sm text-[#181A17] leading-relaxed">
              {review_summary.cons.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <Minus className="w-4 h-4 text-[#B0893E] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Who should NOT buy this */}
          <div className="space-y-3 md:border-l md:border-[#E5DEC9] md:pl-8">
            <h3 className="font-sans text-sm font-semibold text-[#9E2A2B]">
              Who Should NOT Buy This
            </h3>
            <p className="text-sm text-[#181A17] leading-relaxed">
              {review_summary.who_should_not_buy}
            </p>
          </div>
        </div>
      </section>

      {/* Transparent Review Audit Ledger (Genuine vs Flagged Fake Reviews) */}
      <section className="mt-16 pt-12 border-t border-[#E5DEC9]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#181A17]">
              Review Transparency Ledger
            </h2>
            <p className="mt-1 text-sm text-[#575D54]">
              Inspect verified customer reviews alongside every suspicious review caught by our TF-IDF + Behavioral ML model.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-[#F3EFE6] border border-[#E5DEC9] rounded-lg self-start">
            <button
              type="button"
              onClick={() => setReviewTab('genuine')}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                reviewTab === 'genuine'
                  ? 'bg-white text-[#181A17] shadow-xs'
                  : 'text-[#575D54] hover:text-[#181A17]'
              }`}
            >
              Verified Reviews ({genuine_reviews.length})
            </button>
            <button
              type="button"
              onClick={() => setReviewTab('flagged')}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                reviewTab === 'flagged'
                  ? 'bg-white text-[#9E2A2B] shadow-xs'
                  : 'text-[#575D54] hover:text-[#9E2A2B]'
              }`}
            >
              Flagged Fake ({flagged_reviews.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Review List */}
          <div className="lg:col-span-8 space-y-4">
            {reviewTab === 'genuine' ? (
              genuine_reviews.length === 0 ? (
                <div className="p-8 bg-white border border-[#E5DEC9] rounded-xl text-sm text-[#575D54]">
                  No verified reviews yet. Be the first shopper to leave an honest review.
                </div>
              ) : (
                genuine_reviews.map((rev) => (
                  <article
                    key={rev.id}
                    className="bg-white border border-[#E5DEC9] rounded-xl p-6 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#575D54]">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#181A17]">{rev.reviewer_name}</span>
                        <span aria-hidden="true">·</span>
                        <span>Verified Genuine</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{rev.created_at.slice(0, 10)}</span>
                      </div>
                      <div className="flex items-center gap-1 font-mono tabular-nums text-[#1B4332] font-semibold">
                        <Star className="w-3.5 h-3.5 fill-[#B0893E] text-[#B0893E]" aria-hidden="true" />
                        <span>{rev.rating}.0 / 5</span>
                      </div>
                    </div>
                    <p className="text-[15px] leading-relaxed text-[#181A17]">{rev.review_text}</p>
                    <p className="text-xs text-[#575D54] font-mono tabular-nums">
                      ML Fake Probability: {Math.round(rev.fake_probability * 100)}% (Cleared)
                    </p>
                  </article>
                ))
              )
            ) : flagged_reviews.length === 0 ? (
              <div className="p-8 bg-white border border-[#E5DEC9] rounded-xl text-sm text-[#1B4332]">
                Clean record—our fake-review classifier found zero suspicious reviews on this listing.
              </div>
            ) : (
              flagged_reviews.map((rev) => (
                <article
                  key={rev.id}
                  className="bg-[#FAF5F4] border border-[#E6C5C5] rounded-xl p-6 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-[#575D54]">
                      <span className="font-semibold text-[#181A17]">{rev.reviewer_name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{rev.created_at}</span>
                    </div>
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-[#9E2A2B]">
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                      Flagged ({Math.round(rev.fake_probability * 100)}% fake risk)
                    </span>
                  </div>
                  <p className="text-[15px] text-[#181A17] italic">&ldquo;{rev.review_text}&rdquo;</p>
                  <div className="pt-2 border-t border-[#E6C5C5]/70 space-y-1">
                    <p className="text-xs font-semibold text-[#9E2A2B]">Why this review was flagged:</p>
                    <ul className="space-y-1 text-xs text-[#575D54]">
                      {rev.flag_reasons.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#9E2A2B] shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              ))
            )}
          </div>

          {/* Live Review Submission & ML Audit Sandbox */}
          <aside className="lg:col-span-4 bg-[#F3EFE6]/70 border border-[#E5DEC9] rounded-xl p-6">
            <h3 className="font-serif text-xl font-medium text-[#181A17]">
              Submit a Review
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#575D54]">
              Test our ML detector live: detailed, honest feedback passes verification, while short spam like &ldquo;nice product good&rdquo; is flagged immediately.
            </p>

            <form onSubmit={handleReviewSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#181A17] mb-1.5">
                  Rating
                </label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setNewRating(star)}
                      className={`px-3 py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
                        newRating === star
                          ? 'bg-[#1B4332] text-[#FAF8F3] border-[#1B4332]'
                          : 'bg-white text-[#575D54] border-[#E5DEC9] hover:border-[#1B4332]'
                      }`}
                    >
                      {star}★
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="review-text" className="block text-xs font-medium text-[#181A17] mb-1.5">
                  Your experience
                </label>
                <textarea
                  id="review-text"
                  rows={4}
                  required
                  minLength={4}
                  value={newText}
                  onChange={(e) => setNewText(e.target.value)}
                  placeholder="Share build quality, daily usage, or any honest drawbacks..."
                  className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm text-[#181A17] placeholder:text-[#575D54]/60 focus:border-[#1B4332] focus:outline-none"
                />
              </div>

              {reviewError && <p className="text-xs text-[#9E2A2B] font-medium">{reviewError}</p>}

              <button
                type="submit"
                disabled={submittingReview}
                className="w-full px-4 py-2.5 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                {submittingReview
                  ? 'Auditing with ML Model...'
                  : user
                  ? 'Post & Audit Review'
                  : 'Sign In to Post Review'}
              </button>
            </form>
          </aside>
        </div>
      </section>
      {/* Explainable Hybrid Recommendations (Content TF-IDF + Item-Item Collaborative) */}
      {recommendations.length > 0 && (
        <section className="mt-16 pt-12 border-t border-[#E5DEC9]">
          <div className="mb-8">
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#181A17]">
              Recommended Alternatives &amp; Pairings
            </h2>
            <p className="mt-1 text-sm text-[#575D54]">
              Explainable picks combining TF-IDF product similarity with item-item collaborative purchase patterns.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
            {recommendations.map((rec) => (
              <article
                key={rec.product.id}
                className="group bg-white border border-[#E5DEC9] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
              >
                <button
                  type="button"
                  onClick={() => onSelectProduct(rec.product.id)}
                  className="text-left cursor-pointer"
                >
                  <ProductVisual
                    src={rec.product.image_url}
                    alt={rec.product.name}
                    category={rec.product.category}
                    focus={rec.product.image_focus}
                  />
                </button>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-mono text-[#8C6826]">{rec.signal}</p>
                    <button
                      type="button"
                      onClick={() => onSelectProduct(rec.product.id)}
                      className="block text-left font-serif text-base font-medium text-[#181A17] group-hover:text-[#1B4332] line-clamp-1 cursor-pointer"
                    >
                      {rec.product.name}
                    </button>
                    <p className="text-xs leading-relaxed text-[#575D54]">{rec.reason}</p>
                  </div>
                  <div className="pt-3 border-t border-[#E5DEC9]/80 flex items-center justify-between text-xs">
                    <span className="font-mono tabular-nums font-semibold text-[#181A17]">
                      {formatINR(rec.product.price_inr)}
                    </span>
                    <span className="font-mono tabular-nums text-[#1B4332] font-medium">
                      Trust {rec.product.trust_score}/100
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Contextual Slide-Over AI Bargaining Drawer */}
      <BargainDrawer
        open={bargainOpen}
        onClose={() => setBargainOpen(false)}
        product={product}
        token={token}
        onLockDeal={(prod, lock) => {
          onAddToCart(prod, 1, lock);
          onNotify(
            `Locked ${prod.name} at ${formatINR(lock.locked_price_inr)} for 15 minutes.`,
          );
        }}
      />

      {/* Interactive 3D / AR Model Viewer Modal */}
      <Model3DModal
        open={model3DOpen}
        onClose={() => setModel3DOpen(false)}
        product={product}
      />
    </div>
  );
}
