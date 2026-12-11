import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, Minus, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { formatINR, type AuthUser, type CartItem, type OrderRecord } from '../types';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  items: CartItem[];
  onUpdateQty: (productId: number, quantity: number) => void;
  onRemove: (productId: number) => void;
  onClearCart: () => void;
  user: AuthUser | null;
  token: string | null;
  onRequireAuth: () => void;
  onOrderPlaced: () => void;
  onViewOrders: () => void;
}

function getLockRemainingMs(expiresAt?: string, nowMs = Date.now()): number {
  if (!expiresAt) return 0;
  return Math.max(0, new Date(expiresAt).getTime() - nowMs);
}

function formatCountdown(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function CartDrawer({
  open,
  onClose,
  items,
  onUpdateQty,
  onRemove,
  onClearCart,
  user,
  token,
  onRequireAuth,
  onOrderPlaced,
  onViewOrders,
}: CartDrawerProps) {
  const [step, setStep] = useState<'bag' | 'checkout' | 'confirmed'>('bag');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD' | 'COD'>('UPI');
  const [shippingName, setShippingName] = useState(user?.name || '');
  const [shippingPhone, setShippingPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingPincode, setShippingPincode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [confirmedOrder, setConfirmedOrder] = useState<{
    order: OrderRecord;
    items: OrderRecord['items'];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  if (!open) return null;

  const getEffectiveUnitPrice = (item: CartItem) => {
    if (item.bargainLock && getLockRemainingMs(item.bargainLock.expires_at, nowMs) > 0) {
      return item.bargainLock.locked_price_inr;
    }
    return item.product.price_inr;
  };

  const subtotal = items.reduce(
    (sum, item) => sum + getEffectiveUnitPrice(item) * item.quantity,
    0,
  );
  const deliveryFee = subtotal >= 999 || subtotal === 0 ? 0 : 49;
  const grandTotal = subtotal + deliveryFee;

  const handleClose = () => {
    setStep('bag');
    setError(null);
    onClose();
  };

  const startCheckout = () => {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    if (!shippingName && user.name) setShippingName(user.name);
    setError(null);
    setStep('checkout');
  };

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) {
      onRequireAuth();
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.createOrder(token, {
        items: items.map((i) => ({
          product_id: i.product.id,
          quantity: i.quantity,
          bargain_lock_code:
            i.bargainLock && getLockRemainingMs(i.bargainLock.expires_at, nowMs) > 0
              ? i.bargainLock.lock_code
              : undefined,
        })),
        payment_method: paymentMethod,
        shipping_name: shippingName,
        shipping_phone: shippingPhone,
        shipping_address: shippingAddress,
        shipping_pincode: shippingPincode,
      });
      setConfirmedOrder(res);
      onClearCart();
      onOrderPlaced();
      setStep('confirmed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#181A17]/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Bag and Checkout"
    >
      <div className="w-full max-w-md bg-[#FAF8F3] h-full flex flex-col border-l border-[#E5DEC9] shadow-xl">
        {/* Drawer Header */}
        <div className="px-6 py-5 border-b border-[#E5DEC9] flex items-center justify-between">
          <h2 className="font-serif text-xl font-medium text-[#181A17]">
            {step === 'bag'
              ? `Your Bag (${items.reduce((s, i) => s + i.quantity, 0)})`
              : step === 'checkout'
              ? 'Checkout & Delivery'
              : 'Order Confirmed'}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close shopping bag"
            className="p-1.5 text-[#575D54] hover:text-[#181A17] rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          {step === 'bag' && (
            <>
              {items.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <p className="font-serif text-lg text-[#181A17]">Your bag is empty</p>
                  <p className="text-sm text-[#575D54]">
                    Explore our ML-audited catalog and add items you trust.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#E5DEC9]">
                  {items.map((cartItem) => {
                    const { product, quantity, bargainLock } = cartItem;
                    const remMs = getLockRemainingMs(bargainLock?.expires_at, nowMs);
                    const hasActiveLock = Boolean(bargainLock && remMs > 0);
                    const unitPrice = hasActiveLock
                      ? bargainLock!.locked_price_inr
                      : product.price_inr;

                    return (
                      <li key={product.id} className="py-4 flex gap-4">
                        <img
                          src={product.image_url}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="w-20 h-16 object-cover rounded-lg border border-[#E5DEC9] bg-[#F3EFE6] shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[#181A17] truncate">
                            {product.name}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
                            <span className="font-mono font-semibold text-[#181A17]">
                              {formatINR(unitPrice)}
                            </span>
                            {hasActiveLock && (
                              <span className="font-mono text-[#575D54] line-through">
                                {formatINR(product.price_inr)}
                              </span>
                            )}
                            <span className="text-[#575D54]">· Trust {product.trust_score}/100</span>
                          </div>
                          {hasActiveLock && (
                            <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono text-[#8C6826]">
                              <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>
                                Negotiated deal locked · {formatCountdown(remMs)} left
                              </span>
                            </p>
                          )}
                          <div className="mt-2.5 flex items-center justify-between">
                            <div className="inline-flex items-center border border-[#E5DEC9] bg-white rounded-md">
                              <button
                                type="button"
                                aria-label={`Decrease quantity for ${product.name}`}
                                onClick={() => onUpdateQty(product.id, quantity - 1)}
                                className="p-1.5 text-[#181A17] hover:bg-[#F3EFE6] cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-8 text-center font-mono text-xs tabular-nums">
                                {quantity}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase quantity for ${product.name}`}
                                onClick={() =>
                                  onUpdateQty(product.id, Math.min(product.stock, quantity + 1))
                                }
                                className="p-1.5 text-[#181A17] hover:bg-[#F3EFE6] cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRemove(product.id)}
                              aria-label={`Remove ${product.name}`}
                              className="p-1.5 text-[#575D54] hover:text-[#9E2A2B] cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {step === 'checkout' && (
            <form id="checkout-form" onSubmit={handlePlaceOrder} className="space-y-5">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#181A17]">Delivery Details (India)</p>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={shippingName}
                  onChange={(e) => setShippingName(e.target.value)}
                  placeholder="Recipient Full Name"
                  className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm text-[#181A17] focus:border-[#1B4332] focus:outline-none"
                />
                <input
                  type="tel"
                  required
                  minLength={10}
                  maxLength={15}
                  value={shippingPhone}
                  onChange={(e) => setShippingPhone(e.target.value)}
                  placeholder="10-digit Mobile Number (e.g. 9876543210)"
                  className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm text-[#181A17] focus:border-[#1B4332] focus:outline-none"
                />
                <textarea
                  rows={3}
                  required
                  minLength={8}
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="Hostel Room / House No., Street, City, State"
                  className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm text-[#181A17] focus:border-[#1B4332] focus:outline-none"
                />
                <input
                  type="text"
                  required
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={shippingPincode}
                  onChange={(e) => setShippingPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit PIN Code (e.g. 248007)"
                  className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm font-mono text-[#181A17] focus:border-[#1B4332] focus:outline-none"
                />
              </div>

              <div className="space-y-2.5 pt-2 border-t border-[#E5DEC9]">
                <p className="text-xs font-semibold text-[#181A17]">Payment Method</p>
                {(
                  [
                    {
                      id: 'UPI',
                      title: 'UPI Instant Pay (Mock)',
                      sub: 'Simulated GPay / PhonePe / BHIM confirmation',
                    },
                    {
                      id: 'CARD',
                      title: 'Debit / Credit Card (Mock)',
                      sub: 'Simulated RuPay / Visa instant settlement',
                    },
                    {
                      id: 'COD',
                      title: 'Cash on Delivery (COD)',
                      sub: `Pay ${formatINR(grandTotal)} in cash or UPI at your doorstep`,
                    },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                      paymentMethod === opt.id
                        ? 'border-[#1B4332] bg-[#F3EFE6]/70'
                        : 'border-[#E5DEC9] bg-white hover:border-[#1B4332]/40'
                    }`}
                  >
                    <input
                      type="radio"
                      name="payment_method"
                      checked={paymentMethod === opt.id}
                      onChange={() => setPaymentMethod(opt.id)}
                      className="mt-1 accent-[#1B4332]"
                    />
                    <div>
                      <p className="text-sm font-medium text-[#181A17]">{opt.title}</p>
                      <p className="text-xs text-[#575D54]">{opt.sub}</p>
                    </div>
                  </label>
                ))}
              </div>

              {error && <p className="text-xs font-medium text-[#9E2A2B]">{error}</p>}
            </form>
          )}

          {step === 'confirmed' && confirmedOrder && (
            <div className="py-4 space-y-6">
              <div className="p-5 bg-white border border-[#E5DEC9] rounded-xl space-y-2">
                <div className="flex items-center gap-2 text-[#1B4332]">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <p className="font-serif text-lg font-medium">
                    Order #{confirmedOrder.order.id} Confirmed
                  </p>
                </div>
                <p className="text-xs text-[#575D54]">
                  Preparing shipment to {confirmedOrder.order.shipping_name} (PIN{' '}
                  {confirmedOrder.order.shipping_pincode}).
                </p>
                <p className="text-xs font-mono text-[#181A17] pt-1">
                  Payment: {confirmedOrder.order.payment_method} ·{' '}
                  {confirmedOrder.order.payment_status === 'COD_PENDING'
                    ? 'Pay on Delivery'
                    : 'Paid (Demo)'}
                </p>
              </div>

              <div className="space-y-2 text-sm">
                <p className="text-xs font-semibold text-[#575D54]">Receipt Summary</p>
                {confirmedOrder.items.map((line) => (
                  <div
                    key={line.product_id}
                    className="flex items-center justify-between py-2 border-b border-[#E5DEC9]/70"
                  >
                    <span className="text-[#181A17] truncate pr-3">
                      {line.name} × {line.quantity}
                    </span>
                    <span className="font-mono tabular-nums text-[#181A17]">
                      {formatINR(line.unit_price_inr * line.quantity)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-2 font-semibold">
                  <span>Order Total</span>
                  <span className="font-mono tabular-nums">
                    {formatINR(confirmedOrder.order.total_inr)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onViewOrders();
                }}
                className="w-full py-2.5 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
              >
                View Order History
              </button>
            </div>
          )}
        </div>

        {/* Drawer Footer */}
        {step !== 'confirmed' && items.length > 0 && (
          <div className="px-6 py-5 border-t border-[#E5DEC9] bg-white space-y-4">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#575D54]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(subtotal)}</span>
              </div>
              <div className="flex justify-between text-[#575D54]">
                <span>Delivery {subtotal >= 999 ? '(Free above ₹999)' : ''}</span>
                <span className="font-mono tabular-nums">
                  {deliveryFee === 0 ? 'Free' : formatINR(deliveryFee)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E5DEC9] font-semibold text-[#181A17]">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatINR(grandTotal)}</span>
              </div>
            </div>

            {step === 'bag' ? (
              <button
                type="button"
                onClick={startCheckout}
                className="w-full py-3 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
              >
                {user ? 'Proceed to Checkout' : 'Sign In & Checkout'}
              </button>
            ) : (
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setStep('bag')}
                  className="px-4 py-3 text-sm font-medium text-[#181A17] border border-[#E5DEC9] rounded-lg hover:bg-[#F3EFE6] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={submitting}
                  className="flex-1 py-3 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting
                    ? 'Confirming Order...'
                    : paymentMethod === 'COD'
                    ? `Place COD Order · ${formatINR(grandTotal)}`
                    : `Pay ${formatINR(grandTotal)} (Demo)`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
