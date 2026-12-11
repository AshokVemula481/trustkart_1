import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { api } from '../api';
import { formatINR, type AuthUser, type OrderRecord } from '../types';

interface OrdersViewProps {
  user: AuthUser | null;
  token: string | null;
  onOpenAuth: () => void;
  onBrowseShop: () => void;
}

export function OrdersView({ user, token, onOpenAuth, onBrowseShop }: OrdersViewProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    setError(null);
    api
      .getMyOrders(token)
      .then((res) => setOrders(res.orders))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to fetch orders.'))
      .finally(() => setLoading(false));
  }, [token]);

  if (!user || !token) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-20 text-center space-y-4">
        <h1 className="font-serif text-3xl font-medium text-[#181A17]">Order History</h1>
        <p className="text-sm text-[#575D54]">
          Sign in to view your past TrustKart orders, receipts, and Cash on Delivery statuses.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="px-5 py-2.5 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
        >
          Sign In / Create Account
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="pb-6 border-b border-[#E5DEC9] flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-medium text-[#181A17]">Your Orders</h1>
          <p className="mt-1 text-sm text-[#575D54]">
            Signed in as {user.name} ({user.email})
          </p>
        </div>
        <button
          type="button"
          onClick={onBrowseShop}
          className="text-sm font-medium text-[#1B4332] hover:underline cursor-pointer"
        >
          Continue Shopping →
        </button>
      </div>

      {loading && (
        <div className="mt-8 space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-36 bg-[#F3EFE6] rounded-xl animate-pulse" />
          ))}
        </div>
      )}

      {error && <p className="mt-6 text-sm text-[#9E2A2B] font-medium">{error}</p>}

      {!loading && !error && orders.length === 0 && (
        <div className="mt-12 p-12 bg-white border border-[#E5DEC9] rounded-xl text-center space-y-3">
          <Package className="w-8 h-8 text-[#575D54] mx-auto" aria-hidden="true" />
          <p className="font-serif text-xl text-[#181A17]">No orders placed yet</p>
          <p className="text-sm text-[#575D54]">
            Items you check out with UPI, Card, or COD will appear here with itemized receipts.
          </p>
          <button
            type="button"
            onClick={onBrowseShop}
            className="mt-2 px-5 py-2.5 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg cursor-pointer"
          >
            Browse Audited Catalog
          </button>
        </div>
      )}

      {!loading && orders.length > 0 && (
        <div className="mt-8 space-y-6">
          {orders.map((order) => (
            <article
              key={order.id}
              className="bg-white border border-[#E5DEC9] rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 bg-[#F3EFE6]/60 border-b border-[#E5DEC9] flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#575D54]">
                  <span className="font-mono font-semibold text-[#181A17]">Order #{order.id}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{order.created_at.slice(0, 10)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {order.payment_method} ({order.payment_status === 'COD_PENDING' ? 'COD Pending' : 'Paid'})
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-medium text-[#1B4332]">{order.order_status}</span>
                  <span className="font-mono tabular-nums text-sm font-semibold text-[#181A17]">
                    {formatINR(order.total_inr)}
                  </span>
                </div>
              </div>

              <div className="px-6 py-5 space-y-4">
                <ul className="divide-y divide-[#E5DEC9]/70">
                  {order.items.map((item) => (
                    <li
                      key={`${order.id}-${item.product_id}`}
                      className="py-2.5 flex items-center justify-between text-sm"
                    >
                      <span className="text-[#181A17]">
                        {item.name} <span className="text-[#575D54]">× {item.quantity}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#181A17]">
                        {formatINR(item.unit_price_inr * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-[#575D54] pt-2 border-t border-[#E5DEC9]/60">
                  Shipping to: {order.shipping_name}, {order.shipping_address} — PIN{' '}
                  <span className="font-mono">{order.shipping_pincode}</span> ({order.shipping_phone})
                </p>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
