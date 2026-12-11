import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { api } from '../api';
import type { AuthUser } from '../types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (token: string, user: AuthUser) => void;
}

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'signup'
          ? await api.signup({ name, email, password })
          : await api.login({ email, password });
      onSuccess(res.token, res.user);
      setName('');
      setEmail('');
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181A17]/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-[#FAF8F3] border border-[#E5DEC9] rounded-xl p-6 sm:p-8 shadow-lg">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="font-serif text-2xl font-medium text-[#181A17]">
              {mode === 'signup' ? 'Create Your Account' : 'Sign In to TrustKart'}
            </h2>
            <p className="mt-1 text-xs text-[#575D54]">
              JWT-secured session for checkout, order history, and verified reviews.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 text-[#575D54] hover:text-[#181A17] rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-1 p-1 bg-[#F3EFE6] border border-[#E5DEC9] rounded-lg">
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'signup' ? 'bg-white text-[#181A17] shadow-xs' : 'text-[#575D54]'
            }`}
          >
            New Shopper
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'login' ? 'bg-white text-[#181A17] shadow-xs' : 'text-[#575D54]'
            }`}
          >
            Sign In
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-[#181A17] mb-1.5">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm text-[#181A17] focus:border-[#1B4332] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#181A17] mb-1.5">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@university.edu.in"
              className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm text-[#181A17] focus:border-[#1B4332] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#181A17] mb-1.5">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm text-[#181A17] focus:border-[#1B4332] focus:outline-none"
            />
          </div>

          {error && <p className="text-xs font-medium text-[#9E2A2B]">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
          >
            {loading ? 'Please wait...' : mode === 'signup' ? 'Create Account' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
