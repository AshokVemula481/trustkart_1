import { useState, type FormEvent } from 'react';
import { Calculator, ShoppingBag, X } from 'lucide-react';
import { api } from '../api';
import { formatINR, type BudgetPlanResponse, type Product } from '../types';

interface BudgetPlannerDrawerProps {
  open: boolean;
  onClose: () => void;
  onAddAllToCart: (products: Product[]) => void;
  onInspectProduct: (productId: number) => void;
}

const SAMPLE_PROMPTS = [
  'Set up my hostel room under Rs 8000',
  'Coding & desk productivity setup under ₹6500',
  'Thoughtful Indian gifts and accessories under Rs 4000',
];

export function BudgetPlannerDrawer({
  open,
  onClose,
  onAddAllToCart,
  onInspectProduct,
}: BudgetPlannerDrawerProps) {
  const [prompt, setPrompt] = useState('Set up my hostel room under Rs 8000');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BudgetPlanResponse | null>(null);

  if (!open) return null;

  const runPlan = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;
    setPrompt(trimmed);
    setLoading(true);
    setError(null);
    try {
      const res = await api.planBudget(trimmed);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate a budget plan.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    runPlan(prompt);
  };

  const usedPct = result ? Math.min(100, Math.round((result.total_inr / result.budget_inr) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#181A17]/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Plan My Budget Assistant"
    >
      <div className="w-full max-w-lg bg-[#FAF8F3] h-full flex flex-col border-l border-[#E5DEC9] shadow-xl">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#E5DEC9] flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#1B4332]">
              <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
              <span>AI Budget Planner</span>
            </div>
            <h2 className="mt-1 font-serif text-2xl font-medium text-[#181A17]">
              Plan My Budget
            </h2>
            <p className="mt-0.5 text-xs text-[#575D54]">
              Describe your goal and INR cap—we curate high-trust items that stay strictly within budget.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close budget planner"
            className="p-1.5 text-[#575D54] hover:text-[#181A17] rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <form onSubmit={handleSubmit} className="space-y-3">
            <label htmlFor="budget-prompt" className="block text-xs font-medium text-[#181A17]">
              What are you shopping for?
            </label>
            <textarea
              id="budget-prompt"
              rows={2}
              required
              minLength={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Set up my hostel room under Rs 8000"
              className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm text-[#181A17] focus:border-[#1B4332] focus:outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => runPlan(sample)}
                  className="text-left px-2.5 py-1.5 text-[11px] text-[#575D54] hover:text-[#181A17] bg-[#F3EFE6] hover:bg-[#E5DEC9] rounded-md transition-colors cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {loading ? 'Building Audited Bundle...' : 'Generate Budget Cart'}
            </button>
          </form>

          {error && <p className="text-xs font-medium text-[#9E2A2B]">{error}</p>}

          {result && (
            <div className="space-y-5 pt-2 border-t border-[#E5DEC9]">
              {/* Budget Utilization Summary */}
              <div className="p-4 bg-white border border-[#E5DEC9] rounded-xl space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-serif text-base font-medium text-[#181A17]">
                      {result.goal_summary}
                    </p>
                    <p className="text-[11px] font-mono text-[#575D54] mt-0.5">
                      Planner engine: {result.source}
                    </p>
                  </div>
                  <p className="font-mono tabular-nums text-sm font-semibold text-[#1B4332] whitespace-nowrap">
                    {formatINR(result.total_inr)} / {formatINR(result.budget_inr)}
                  </p>
                </div>

                <div className="h-1.5 w-full bg-[#E5DEC9] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1B4332] rounded-full transition-all duration-300"
                    style={{ width: `${usedPct}%` }}
                  />
                </div>
                <p className="text-xs text-[#575D54] tabular-nums">
                  {result.items.length} audited items selected ·{' '}
                  <span className="text-[#1B4332] font-medium">
                    {formatINR(result.remaining_inr)} under budget
                  </span>
                </p>
              </div>

              {/* Curated Items with One-Line Reasons */}
              {result.items.length === 0 ? (
                <p className="text-sm text-[#575D54]">
                  Budget is too low to fit in-stock items. Try increasing your INR target slightly.
                </p>
              ) : (
                <ul className="space-y-3">
                  {result.items.map(({ product, reason }) => (
                    <li
                      key={product.id}
                      className="bg-white border border-[#E5DEC9] rounded-xl p-4 flex gap-3.5 items-start"
                    >
                      <img
                        src={product.image_url}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        className="w-16 h-14 object-cover rounded-lg border border-[#E5DEC9] bg-[#F3EFE6] shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onInspectProduct(product.id);
                            }}
                            className="text-left text-sm font-medium text-[#181A17] hover:text-[#1B4332] line-clamp-1 cursor-pointer"
                          >
                            {product.name}
                          </button>
                          <span className="font-mono tabular-nums text-xs font-semibold text-[#181A17] shrink-0">
                            {formatINR(product.price_inr)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#575D54]">{reason}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Sticky Add All Footer */}
        {result && result.items.length > 0 && (
          <div className="px-6 py-4 border-t border-[#E5DEC9] bg-white">
            <button
              type="button"
              onClick={() => {
                onAddAllToCart(result.items.map((i) => i.product));
                onClose();
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              <span>
                Add All {result.items.length} Items to Bag · {formatINR(result.total_inr)}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
