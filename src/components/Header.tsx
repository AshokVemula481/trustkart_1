import { ShoppingBag } from 'lucide-react';
import type { AuthUser } from '../types';

export type ActiveView = 'shop' | 'product' | 'orders' | 'admin';

interface HeaderProps {
  activeView: ActiveView;
  onNavigate: (view: ActiveView) => void;
  onOpenBudgetPlanner: () => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onSignOut: () => void;
  cartCount: number;
  onOpenCart: () => void;
}

export function Header({
  activeView,
  onNavigate,
  onOpenBudgetPlanner,
  user,
  onOpenAuth,
  onSignOut,
  cartCount,
  onOpenCart,
}: HeaderProps) {
  const navLinkClass = (isActive: boolean) =>
    `text-sm transition-colors whitespace-nowrap shrink-0 py-1 border-b ${
      isActive
        ? 'text-[#1B4332] font-semibold border-[#1B4332]'
        : 'text-[#575D54] font-medium border-transparent hover:text-[#181A17]'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-[#FAF8F3]/95 backdrop-blur-sm border-b border-[#E5DEC9]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element serif wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('shop')}
          className="font-serif text-2xl font-semibold tracking-tight text-[#181A17] hover:text-[#1B4332] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          TrustKart
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav aria-label="Primary navigation" className="flex items-center gap-5 sm:gap-7 overflow-x-auto">
          <button
            type="button"
            onClick={() => onNavigate('shop')}
            className={`${navLinkClass(activeView === 'shop' || activeView === 'product')} cursor-pointer`}
          >
            Shop
          </button>
          <button
            type="button"
            onClick={onOpenBudgetPlanner}
            className={`${navLinkClass(false)} cursor-pointer`}
          >
            Budget Planner
          </button>
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className={`${navLinkClass(activeView === 'orders')} cursor-pointer`}
          >
            Orders
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`${navLinkClass(activeView === 'admin')} cursor-pointer`}
          >
            Admin
          </button>
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Signed in as ${user.email} (${user.role})`}
              className="text-sm font-medium text-[#575D54] hover:text-[#181A17] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out ({user.name.split(' ')[0]})
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="text-sm font-medium text-[#575D54] hover:text-[#181A17] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}
        </nav>

        {/* Zone 3: Single primary action button */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">Bag ({cartCount})</span>
          </button>
        </div>
      </div>
    </header>
  );
}
