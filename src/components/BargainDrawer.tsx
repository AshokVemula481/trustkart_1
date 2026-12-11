import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, Send, Tag, X } from 'lucide-react';
import { api } from '../api';
import { formatINR, type BargainLock, type Product } from '../types';

interface ChatTurn {
  id: string;
  sender: 'assistant' | 'user';
  text: string;
  counterPrice?: number;
  canAcceptCounter?: boolean;
  source?: string;
}

interface BargainDrawerProps {
  open: boolean;
  onClose: () => void;
  product: Product;
  token: string | null;
  onLockDeal: (product: Product, lock: BargainLock) => void;
}

export function BargainDrawer({
  open,
  onClose,
  product,
  token,
  onLockDeal,
}: BargainDrawerProps) {
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [maxRounds, setMaxRounds] = useState(5);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [lockedDeal, setLockedDeal] = useState<BargainLock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  // Reset conversation whenever product changes
  useEffect(() => {
    setSessionToken(null);
    setRound(0);
    setLockedDeal(null);
    setError(null);
    setInput('');
    setMessages([
      {
        id: 'welcome',
        sender: 'assistant',
        text: `Welcome! ${product.name} is listed at ${formatINR(product.price_inr)}. Make a fair INR offer and we'll see how close we can meet — up to 5 rounds.`,
      },
    ]);
  }, [product.id, product.name, product.price_inr]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, lockedDeal]);

  if (!open) return null;

  const quickOffers = [
    Math.round((product.price_inr * 0.92) / 10) * 10,
    Math.round((product.price_inr * 0.82) / 10) * 10,
    Math.round((product.price_inr * 0.65) / 10) * 10,
  ];

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || sending || lockedDeal) return;
    setError(null);
    setSending(true);
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: 'user', text: trimmed },
    ]);
    setInput('');

    try {
      const res = await api.negotiateBargain(
        { product_id: product.id, message: trimmed, session_token: sessionToken },
        token,
      );
      setSessionToken(res.session_token);
      setRound(res.round);
      setMaxRounds(res.max_rounds);

      const canAccept = res.status === 'COUNTER' || res.status === 'FINAL_OFFER';
      setMessages((prev) => [
        ...prev.map((m) => ({ ...m, canAcceptCounter: false })),
        {
          id: `a-${Date.now()}`,
          sender: 'assistant',
          text: res.reply,
          counterPrice: res.counter_price_inr,
          canAcceptCounter: canAccept,
          source: res.source,
        },
      ]);

      if (res.status === 'ACCEPTED' && res.lock) {
        setLockedDeal(res.lock);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process offer.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleAcceptCounter = async () => {
    if (!sessionToken || accepting || lockedDeal) return;
    setError(null);
    setAccepting(true);
    try {
      const res = await api.acceptBargain(sessionToken, token);
      setLockedDeal(res.lock);
      setMessages((prev) => [
        ...prev.map((m) => ({ ...m, canAcceptCounter: false })),
        {
          id: `acc-${Date.now()}`,
          sender: 'assistant',
          text: `Deal locked at ${formatINR(res.lock.locked_price_inr)}! Your exclusive price is reserved for 15 minutes.`,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not lock counter-offer.');
    } finally {
      setAccepting(false);
    }
  };

  const isExhausted = round >= maxRounds && !lockedDeal;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#181A17]/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="AI Price Bargaining Assistant"
    >
      <div className="w-full max-w-md bg-[#FAF8F3] h-full flex flex-col border-l border-[#E5DEC9] shadow-xl">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#E5DEC9] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#8C6826] font-medium">
              <Tag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>AI Bargaining Assistant</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Round {round}/{maxRounds}
              </span>
            </div>
            <h2 className="mt-1 font-serif text-xl font-medium text-[#181A17] truncate">
              {product.name}
            </h2>
            <p className="mt-0.5 text-xs text-[#575D54] font-mono tabular-nums">
              Listed MRP: {formatINR(product.price_inr)} · Backend price floor protected
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bargaining drawer"
            className="p-1.5 text-[#575D54] hover:text-[#181A17] rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  msg.sender === 'user'
                    ? 'bg-[#1B4332] text-[#FAF8F3]'
                    : 'bg-white border border-[#E5DEC9] text-[#181A17]'
                }`}
              >
                <p>{msg.text}</p>
                {msg.source && (
                  <p className="mt-1.5 text-[10px] font-mono text-[#575D54]">
                    Copy engine: {msg.source}
                  </p>
                )}
              </div>

              {msg.canAcceptCounter && msg.counterPrice && !lockedDeal && (
                <button
                  type="button"
                  disabled={accepting}
                  onClick={handleAcceptCounter}
                  className="mt-2 inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#181A17] bg-[#F3EFE6] hover:bg-[#E5DEC9] border border-[#B0893E]/50 rounded-lg transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#1B4332]" aria-hidden="true" />
                  <span>
                    {accepting
                      ? 'Locking Deal...'
                      : `Accept Counter ${formatINR(msg.counterPrice)} (Save ${formatINR(
                          product.price_inr - msg.counterPrice,
                        )})`}
                  </span>
                </button>
              )}
            </div>
          ))}

          {lockedDeal && (
            <div className="p-5 bg-white border border-[#B0893E] rounded-xl space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold text-[#1B4332]">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Price Locked in Cart
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[#8C6826]">
                  <Clock className="w-3.5 h-3.5" />
                  15 min lock
                </span>
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono tabular-nums text-2xl font-semibold text-[#181A17]">
                  {formatINR(lockedDeal.locked_price_inr)}
                </span>
                <span className="font-mono tabular-nums text-xs text-[#575D54] line-through">
                  {formatINR(product.price_inr)}
                </span>
                <span className="text-xs font-medium text-[#1B4332]">
                  You save {formatINR(product.price_inr - lockedDeal.locked_price_inr)}
                </span>
              </div>
              <p className="text-[11px] font-mono text-[#575D54]">
                Verified Lock Code: {lockedDeal.lock_code}
              </p>
              <button
                type="button"
                onClick={() => {
                  onLockDeal(product, lockedDeal);
                  onClose();
                }}
                className="w-full py-2.5 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
              >
                Add Locked Deal to Bag
              </button>
            </div>
          )}

          {error && <p className="text-xs font-medium text-[#9E2A2B]">{error}</p>}
          <div ref={endRef} />
        </div>

        {/* Footer Input */}
        {!lockedDeal && (
          <div className="px-6 py-4 border-t border-[#E5DEC9] bg-white space-y-3">
            {!isExhausted && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#575D54] mr-1">Quick offers:</span>
                {quickOffers.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={sending}
                    onClick={() => sendMessage(`Can you do Rs ${amt}?`)}
                    className="px-2.5 py-1 text-xs font-mono tabular-nums text-[#181A17] bg-[#F3EFE6] hover:bg-[#E5DEC9] rounded-md transition-colors cursor-pointer"
                  >
                    {formatINR(amt)}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <input
                type="text"
                disabled={sending || isExhausted}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  isExhausted
                    ? 'Round limit reached — accept final offer above'
                    : `e.g. Can you do Rs ${quickOffers[1]}?`
                }
                className="flex-1 rounded-lg border border-[#E5DEC9] bg-[#FAF8F3] px-3.5 py-2.5 text-sm text-[#181A17] disabled:opacity-60 focus:border-[#1B4332] focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || isExhausted || !input.trim()}
                aria-label="Send offer"
                className="p-2.5 text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
