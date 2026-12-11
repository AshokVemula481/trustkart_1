import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Box, Mic, MicOff, Search, SlidersHorizontal, X } from 'lucide-react';
import { api } from './api';
import { AuthModal } from './components/AuthModal';
import { AdminView } from './components/AdminView';
import { BudgetPlannerDrawer } from './components/BudgetPlannerDrawer';
import { CartDrawer } from './components/CartDrawer';
import { Header, type ActiveView } from './components/Header';
import { OrdersView } from './components/OrdersView';
import { ProductDetailView } from './components/ProductDetailView';
import { ProductVisual, TrustScoreDisplay } from './components/TrustScoreDisplay';
import {
  formatINR,
  PRODUCT_CATEGORIES,
  type AuthUser,
  type BargainLock,
  type CartItem,
  type Product,
  type RecommendationItem,
} from './types';

const HERO_IMAGE = '/src/assets/images/hero_trustkart_editorial_1796756537391.jpg';

const PRICE_RANGES = [
  { key: 'all', label: 'Any Price', min: null, max: null },
  { key: 'under_1000', label: 'Under ₹1,000', min: null, max: 1000 },
  { key: '1000_2500', label: '₹1,000 – ₹2,500', min: 1000, max: 2500 },
  { key: 'above_2500', label: 'Above ₹2,500', min: 2500, max: null },
] as const;

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('shop');
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);

  // In-memory JWT auth state (never stored in localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Catalog state
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [priceRangeKey, setPriceRangeKey] = useState<(typeof PRICE_RANGES)[number]['key']>('all');
  const [sortBy, setSortBy] = useState('trust_desc');
  const [only3D, setOnly3D] = useState(false);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [visibleLimit, setVisibleLimit] = useState(30);

  // Tier 3: Voice (en-IN / hi-IN) + Hindi keyword translation state
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [isListening, setIsListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);
  const [translatedQuery, setTranslatedQuery] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Shopping Bag & Contextual AI Drawers
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [budgetOpen, setBudgetOpen] = useState(false);

  // Tier 2: Recently viewed products & explainable homepage recommendations
  const [recentViewedIds, setRecentViewedIds] = useState<number[]>([]);
  const [homeRecs, setHomeRecs] = useState<RecommendationItem[]>([]);

  // Subtle toast notification
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 3200);
  }, []);

  // Debounce fuzzy search input
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    const range = PRICE_RANGES.find((r) => r.key === priceRangeKey) || PRICE_RANGES[0];
    try {
      const res = await api.listProducts({
        search: debouncedSearch,
        category,
        min_price: range.min,
        max_price: range.max,
        sort: sortBy,
      });
      setProducts(res.products);
      setTranslatedQuery(res.translated_query || null);
      if (res.category_counts) setCategoryCounts(res.category_counts);
      setVisibleLimit(30);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to load catalog.');
    } finally {
      setLoadingCatalog(false);
    }
  }, [debouncedSearch, category, priceRangeKey, sortBy]);

  // Tier 3: Browser Web Speech API (en-IN & hi-IN) mapped directly into search
  const toggleVoiceSearch = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    type SpeechRecCtor = new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onstart: (() => void) | null;
      onend: (() => void) | null;
      onerror: ((ev: { error: string }) => void) | null;
      onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      start: () => void;
      stop: () => void;
    };

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceHint(
        'Voice input needs Chrome or Edge. You can type Hindi or Hinglish directly — try "जूता", "चश्मा", "केतली", or "joota".',
      );
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = voiceLang;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => {
        setIsListening(true);
        setVoiceHint(
          voiceLang === 'hi-IN'
            ? 'Listening in Hindi (hi-IN)… say e.g. "जूता", "चश्मा", or "केतली"'
            : 'Listening in Indian English (en-IN)… say e.g. "headphones" or "kettle"',
        );
      };
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
        if (transcript) {
          setSearchInput(transcript);
          setVoiceHint(`Heard (${voiceLang}): "${transcript}"`);
        }
      };
      recognition.onerror = (event) => {
        setIsListening(false);
        setVoiceHint(
          event.error === 'not-allowed'
            ? 'Microphone permission was blocked. Type Hindi/Hinglish keywords directly (e.g. "joota", "chashma").'
            : `Voice recognition paused (${event.error}). Try speaking again or type directly.`,
        );
      };
      recognition.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceHint('Could not start microphone in this browser. Type Hindi or Hinglish directly.');
    }
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  // Fetch personalized explainable recommendations based on recent views or logged-in user history
  useEffect(() => {
    if (recentViewedIds.length === 0 && !token) {
      setHomeRecs([]);
      return;
    }
    api
      .getRecommendations({ recent_ids: recentViewedIds, limit: 3 }, token)
      .then((res) => setHomeRecs(res.recommendations))
      .catch(() => setHomeRecs([]));
  }, [recentViewedIds, token]);

  const handleAddToCart = (product: Product, quantity = 1, bargainLock?: BargainLock) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id
            ? {
                ...i,
                quantity: Math.min(product.stock, i.quantity + quantity),
                bargainLock: bargainLock || i.bargainLock,
              }
            : i,
        );
      }
      return [...prev, { product, quantity, bargainLock }];
    });
    if (!bargainLock) {
      notify(`Added ${product.name} to your bag.`);
    }
  };

  const handleAddBundleToCart = (bundleProducts: Product[]) => {
    setCart((prev) => {
      const next = [...prev];
      for (const product of bundleProducts) {
        const idx = next.findIndex((i) => i.product.id === product.id);
        if (idx >= 0) {
          next[idx] = {
            ...next[idx],
            quantity: Math.min(product.stock, next[idx].quantity + 1),
          };
        } else {
          next.push({ product, quantity: 1 });
        }
      }
      return next;
    });
    notify(`Added ${bundleProducts.length} budget-planned items to your bag.`);
    setCartOpen(true);
  };

  const handleUpdateCartQty = (productId: number, quantity: number) => {
    if (quantity <= 0) {
      setCart((prev) => prev.filter((i) => i.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((i) => (i.product.id === productId ? { ...i, quantity } : i)),
    );
  };

  const handleRemoveCart = (productId: number) => {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  };

  const handleOpenProduct = (productId: number) => {
    setSelectedProductId(productId);
    setActiveView('product');
    setRecentViewedIds((prev) => [productId, ...prev.filter((id) => id !== productId)].slice(0, 5));
    if (token) {
      api.recordView(productId, token).catch(() => {});
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (view: ActiveView) => {
    setActiveView(view);
    if (view !== 'product') setSelectedProductId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const visibleProducts = only3D ? products.filter((p) => Boolean(p.model_3d_url)) : products;
  const displayedProducts = visibleProducts.slice(0, visibleLimit);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F3] text-[#181A17]">
      <Header
        activeView={activeView}
        onNavigate={handleNavigate}
        onOpenBudgetPlanner={() => setBudgetOpen(true)}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={() => {
          setToken(null);
          setUser(null);
          notify('Signed out safely.');
        }}
        cartCount={cartCount}
        onOpenCart={() => setCartOpen(true)}
      />

      <main className="flex-1">
        {activeView === 'shop' && (
          <>
            {/* Section 1: Editorial Split Hero */}
            <section className="border-b border-[#E5DEC9]">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
                  <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                    <p className="text-xs font-medium tracking-wide text-[#575D54]">
                      ML-Audited Indian Storefront · Zero Sponsored Listings
                    </p>
                    <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.35rem] leading-[1.08] font-medium text-[#181A17] max-w-xl">
                      Honest Indian shopping, audited before you buy.
                    </h1>
                    <p className="text-base leading-relaxed text-[#575D54] max-w-lg">
                      Every listing on TrustKart is screened by our TF-IDF and behavioral fake-review model—surfacing a transparent Trust Score and honest summaries built solely from real buyers.
                    </p>
                    <div className="flex flex-wrap items-center gap-5 pt-1">
                      <a
                        href="#catalog"
                        className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors whitespace-nowrap"
                      >
                        Explore Audited Catalog
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setBudgetOpen(true)}
                        className="text-sm font-medium text-[#181A17] hover:text-[#1B4332] underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Plan My Budget
                      </button>
                    </div>

                    <div className="pt-4 border-t border-[#E5DEC9] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#575D54] tabular-nums">
                      <span>{categoryCounts.all || 180} Curated Products (30 / Category)</span>
                      <span aria-hidden="true">·</span>
                      <span>850+ Reviews ML-Audited</span>
                      <span aria-hidden="true">·</span>
                      <span>INR Pricing with COD &amp; UPI</span>
                    </div>
                  </div>

                  <div className="lg:col-span-6">
                    <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-[#E5DEC9] bg-[#F3EFE6]">
                      <img
                        src={HERO_IMAGE}
                        alt="Curated everyday essentials including matte headphones, brushed brass desk lamp, ceramic kettle, and organic linen throw on warm travertine stone"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Uncluttered Search, Filters & 3-Column Audited Catalog */}
            <section id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
              {/* Search & Controls Bar */}
              <div className="space-y-5 pb-8 border-b border-[#E5DEC9]">
                <div className="flex flex-col lg:flex-row gap-4 lg:items-center justify-between">
                  {/* Typo-Tolerant + Voice + Hindi Search Input */}
                  <div className="flex-1 max-w-2xl space-y-1.5">
                    <div className="relative flex items-center">
                      <Search
                        className="w-4 h-4 text-[#575D54] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        aria-label="Search products in English, Hindi, or by voice"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder={
                          voiceLang === 'hi-IN'
                            ? 'हिंदी या Hinglish में खोजें (जैसे "जूता", "चश्मा", "केतली", "joota")'
                            : 'Search English, Hindi, or typos (try "hedphones", "joota", "जूता")'
                        }
                        className="w-full rounded-lg border border-[#E5DEC9] bg-white pl-10 pr-32 py-2.5 text-sm text-[#181A17] placeholder:text-[#575D54]/70 focus:border-[#1B4332] focus:outline-none"
                      />
                      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        {searchInput && (
                          <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => {
                              setSearchInput('');
                              setVoiceHint(null);
                            }}
                            className="p-1.5 text-[#575D54] hover:text-[#181A17] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setVoiceLang((l) => (l === 'en-IN' ? 'hi-IN' : 'en-IN'))}
                          title="Switch voice & search language between English (en-IN) and Hindi (hi-IN)"
                          className="px-2 py-1 text-[11px] font-mono font-medium rounded border border-[#E5DEC9] bg-[#FAF8F3] text-[#181A17] hover:border-[#1B4332] transition-colors cursor-pointer"
                        >
                          {voiceLang === 'hi-IN' ? 'हिं' : 'EN'}
                        </button>
                        <button
                          type="button"
                          onClick={toggleVoiceSearch}
                          aria-label={isListening ? 'Stop voice search' : `Start voice search (${voiceLang})`}
                          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                            isListening
                              ? 'bg-[#9E2A2B] text-[#FAF8F3]'
                              : 'bg-[#F3EFE6] text-[#1B4332] hover:bg-[#E5DEC9]'
                          }`}
                        >
                          {isListening ? (
                            <MicOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Mic className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    {(translatedQuery || voiceHint) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        {translatedQuery && (
                          <p className="text-[#1B4332]">
                            Hindi/Hinglish mapped:{' '}
                            <span className="font-mono">
                              &ldquo;{debouncedSearch}&rdquo; → &ldquo;{translatedQuery}&rdquo;
                            </span>
                          </p>
                        )}
                        {voiceHint && <p className="text-[#575D54]">{voiceHint}</p>}
                      </div>
                    )}
                  </div>

                  {/* Price Filter & Sort */}
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="inline-flex items-center gap-2 text-xs text-[#575D54]">
                      <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      <select
                        aria-label="Filter by price range"
                        value={priceRangeKey}
                        onChange={(e) =>
                          setPriceRangeKey(e.target.value as (typeof PRICE_RANGES)[number]['key'])
                        }
                        className="rounded-lg border border-[#E5DEC9] bg-white px-3 py-2 text-xs font-medium text-[#181A17]"
                      >
                        {PRICE_RANGES.map((r) => (
                          <option key={r.key} value={r.key}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <select
                      aria-label="Sort products"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="rounded-lg border border-[#E5DEC9] bg-white px-3 py-2 text-xs font-medium text-[#181A17]"
                    >
                      <option value="trust_desc">Sort: Highest Trust Score</option>
                      <option value="trust_asc">Sort: Lowest Trust (Flagged Audit)</option>
                      <option value="price_asc">Sort: Price Low to High</option>
                      <option value="price_desc">Sort: Price High to Low</option>
                    </select>
                  </div>
                </div>

                {/* Category Segmented Filter Bar */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {PRODUCT_CATEGORIES.map((cat) => {
                      const cnt = categoryCounts[cat.key];
                      return (
                        <button
                          key={cat.key}
                          type="button"
                          onClick={() => setCategory(cat.key)}
                          className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            category === cat.key
                              ? 'bg-[#1B4332] text-[#FAF8F3]'
                              : 'bg-[#F3EFE6] text-[#575D54] hover:text-[#181A17]'
                          }`}
                        >
                          {cat.label}
                          {typeof cnt === 'number' ? ` (${cnt})` : ''}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setOnly3D((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                        only3D
                          ? 'bg-[#181A17] text-[#FAF8F3] border-[#181A17]'
                          : 'bg-white text-[#8C6826] border-[#E5DEC9] hover:border-[#B0893E]'
                      }`}
                    >
                      <Box className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>3D / AR View</span>
                    </button>
                  </div>
                  <p className="text-xs text-[#575D54] tabular-nums whitespace-nowrap">
                    Showing {displayedProducts.length} of {visibleProducts.length}{' '}
                    {visibleProducts.length === 1 ? 'item' : 'items'}
                    {debouncedSearch ? ` matching "${debouncedSearch}"` : ''}
                  </p>
                </div>
              </div>

              {/* Catalog Grid */}
              {catalogError && (
                <div className="mt-8 p-6 bg-white border border-[#E5DEC9] rounded-xl text-sm text-[#9E2A2B]">
                  {catalogError}
                </div>
              )}

              {loadingCatalog ? (
                <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-[#E5DEC9] rounded-xl overflow-hidden animate-pulse"
                    >
                      <div className="aspect-[4/3] bg-[#F3EFE6]" />
                      <div className="p-5 space-y-3">
                        <div className="h-3 w-24 bg-[#E5DEC9] rounded" />
                        <div className="h-5 w-3/4 bg-[#E5DEC9] rounded" />
                        <div className="h-4 w-20 bg-[#E5DEC9] rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleProducts.length === 0 ? (
                <div className="mt-12 p-12 bg-white border border-[#E5DEC9] rounded-xl text-center space-y-3">
                  <p className="font-serif text-xl text-[#181A17]">No matching products found</p>
                  <p className="text-sm text-[#575D54]">
                    Try clearing your price filter, disabling 3D-only mode, or searching a broader term.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setCategory('all');
                      setPriceRangeKey('all');
                      setOnly3D(false);
                    }}
                    className="mt-2 px-4 py-2 text-xs font-medium text-[#FAF8F3] bg-[#1B4332] rounded-lg cursor-pointer"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <>
                  <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
                    {displayedProducts.map((product) => (
                      <article
                        key={product.id}
                        className="group bg-white border border-[#E5DEC9] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenProduct(product.id)}
                          className="text-left focus-visible:outline-none cursor-pointer"
                        >
                          <ProductVisual
                            src={product.image_url}
                            alt={product.name}
                            category={product.category}
                            focus={product.image_focus}
                          />
                        </button>

                        <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 text-xs text-[#575D54]">
                              <span>{product.brand}</span>
                              <span aria-hidden="true">·</span>
                              <span className="capitalize">{product.category}</span>
                              {product.model_3d_url && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[#8C6826] font-medium">3D / AR</span>
                                </>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleOpenProduct(product.id)}
                              className="block text-left font-serif text-lg leading-snug font-medium text-[#181A17] group-hover:text-[#1B4332] transition-colors line-clamp-1 cursor-pointer"
                            >
                              {product.name}
                            </button>
                            <div className="flex items-baseline justify-between pt-0.5">
                              <span className="font-mono tabular-nums text-[15px] font-semibold text-[#181A17]">
                                {formatINR(product.price_inr)}
                              </span>
                              <span className="text-xs text-[#575D54]">
                                {product.stock > 0 ? 'In Stock' : 'Out of Stock'}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-3.5">
                            <TrustScoreDisplay
                              score={product.trust_score}
                              genuineCount={product.genuine_review_count}
                              flaggedCount={product.flagged_review_count}
                            />

                            <div className="flex items-center justify-between gap-3 pt-1">
                              <button
                                type="button"
                                onClick={() => handleOpenProduct(product.id)}
                                className="text-xs font-medium text-[#181A17] hover:text-[#1B4332] underline underline-offset-4 whitespace-nowrap cursor-pointer"
                              >
                                Inspect Audit
                              </button>
                              <button
                                type="button"
                                disabled={product.stock === 0}
                                onClick={() => handleAddToCart(product, 1)}
                                className="px-3.5 py-2 text-xs font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] disabled:bg-[#575D54]/40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                              >
                                Add to Bag
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>

                  {displayedProducts.length < visibleProducts.length && (
                    <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((n) => n + 30)}
                        className="px-5 py-2.5 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
                      >
                        Load 30 More ({visibleProducts.length - displayedProducts.length} remaining)
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleLimit(visibleProducts.length)}
                        className="px-4 py-2.5 text-sm font-medium text-[#181A17] bg-white hover:bg-[#F3EFE6] border border-[#E5DEC9] rounded-lg transition-colors cursor-pointer"
                      >
                        Show All {visibleProducts.length}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Explainable Personalized Picks (appears once user views items or signs in with history) */}
            {homeRecs.length > 0 && (
              <section className="border-t border-[#E5DEC9] bg-[#FAF8F3]">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
                  <div className="mb-8">
                    <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#181A17]">
                      Picked For You
                    </h2>
                    <p className="mt-1 text-sm text-[#575D54]">
                      Transparent suggestions powered by TF-IDF similarity and collaborative shopper baskets.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
                    {homeRecs.map((rec) => (
                      <article
                        key={rec.product.id}
                        className="group bg-white border border-[#E5DEC9] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenProduct(rec.product.id)}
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
                              onClick={() => handleOpenProduct(rec.product.id)}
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
                </div>
              </section>
            )}

            {/* Section 3: Transparent Methodology (Claim-to-Proof Adjacency) */}
            <section
              id="how-trust-works"
              className="border-t border-[#E5DEC9] bg-[#F3EFE6]/60"
            >
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
                <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#181A17]">
                  Why TrustKart Feels Calmer
                </h2>
                <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-8">
                  <div className="space-y-2">
                    <p className="font-serif text-lg font-medium text-[#181A17]">
                      01. Explainable Fake-Review ML
                    </p>
                    <p className="text-sm leading-relaxed text-[#575D54]">
                      We combine TF-IDF language patterns with burst-posting gaps, reviewer account age, length, and rating extremity to isolate coordinated spam before scoring any item.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <p className="font-serif text-lg font-medium text-[#181A17]">
                      02. Genuine-Only Summaries
                    </p>
                    <p className="text-sm leading-relaxed text-[#575D54]">
                      Flagged reviews are quarantined—never fed into our pros, cons, or &ldquo;Who Should NOT Buy This&rdquo; guidance—so you read the unvarnished truth in seconds.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <p className="font-serif text-lg font-medium text-[#181A17]">
                      03. Zero Sponsored Clutter
                    </p>
                    <p className="text-sm leading-relaxed text-[#575D54]">
                      No paid top slots, countdown timers, or artificial urgency banners. Sort by Highest Trust—or Lowest Trust to inspect how burst fraud looks up close.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {activeView === 'product' && selectedProductId !== null && (
          <ProductDetailView
            productId={selectedProductId}
            user={user}
            token={token}
            onBack={() => handleNavigate('shop')}
            onSelectProduct={handleOpenProduct}
            onAddToCart={handleAddToCart}
            onRequireAuth={() => setAuthModalOpen(true)}
            onNotify={notify}
          />
        )}

        {activeView === 'orders' && (
          <OrdersView
            user={user}
            token={token}
            onOpenAuth={() => setAuthModalOpen(true)}
            onBrowseShop={() => handleNavigate('shop')}
          />
        )}

        {activeView === 'admin' && (
          <AdminView
            user={user}
            token={token}
            onAuthSuccess={(newToken, newUser) => {
              setToken(newToken);
              setUser(newUser);
            }}
            onOpenAuth={() => setAuthModalOpen(true)}
            onCatalogMutated={fetchCatalog}
            onNotify={notify}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#E5DEC9] bg-[#FAF8F3]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#575D54]">
          <p className="font-serif text-sm text-[#181A17]">TrustKart</p>
          <p>
            Uttaranchal University · B.Tech Minor Project (CSP-01) · Audited Indian E-Commerce Prototype
          </p>
        </div>
      </footer>

      {/* Contextual Modals & Slide-Over Drawers */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(newToken, newUser) => {
          setToken(newToken);
          setUser(newUser);
          notify(`Welcome, ${newUser.name}.`);
        }}
      />

      <BudgetPlannerDrawer
        open={budgetOpen}
        onClose={() => setBudgetOpen(false)}
        onAddAllToCart={handleAddBundleToCart}
        onInspectProduct={handleOpenProduct}
      />

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cart}
        onUpdateQty={handleUpdateCartQty}
        onRemove={handleRemoveCart}
        onClearCart={() => setCart([])}
        user={user}
        token={token}
        onRequireAuth={() => setAuthModalOpen(true)}
        onOrderPlaced={fetchCatalog}
        onViewOrders={() => handleNavigate('orders')}
      />

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 max-w-sm bg-[#1B4332] text-[#FAF8F3] text-xs font-medium px-4 py-3 rounded-lg shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
