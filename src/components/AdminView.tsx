import { useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, ShieldCheck, X } from 'lucide-react';
import { api } from '../api';
import {
  formatINR,
  PRODUCT_CATEGORIES,
  type AdminInsightsResponse,
  type AdminProduct,
  type AuthUser,
  type OrderRecord,
} from '../types';
import { AdminInsightsPanel } from './AdminInsightsPanel';

interface AdminViewProps {
  user: AuthUser | null;
  token: string | null;
  onAuthSuccess: (token: string, user: AuthUser) => void;
  onOpenAuth: () => void;
  onCatalogMutated: () => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_IMAGES: Record<string, string> = {
  electronics: '/src/assets/images/flagship_headphones_1796759251232.jpg',
  fashion: '/src/assets/images/flagship_kurta_1796759250743.jpg',
  home: '/src/assets/images/flagship_brass_lamp_1796759252344.jpg',
  'hostel essentials': '/src/assets/images/flagship_electric_kettle_1796759251793.jpg',
  gifts: '/src/assets/images/flagship_tea_giftbox_1796759256356.jpg',
  accessories: '/src/assets/images/flagship_gold_watch_1796759256347.jpg',
};

export function AdminView({
  user,
  token,
  onAuthSuccess,
  onOpenAuth,
  onCatalogMutated,
  onNotify,
}: AdminViewProps) {
  const [adminStatus, setAdminStatus] = useState<{
    has_admin: boolean;
    can_claim_first_admin: boolean;
  } | null>(null);
  const [claimName, setClaimName] = useState('Store Admin');
  const [claimEmail, setClaimEmail] = useState('admin@trustkart.in');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  const [tab, setTab] = useState<'insights' | 'products' | 'orders'>('insights');
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [insights, setInsights] = useState<AdminInsightsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add / Edit product drawer
  const [editing, setEditing] = useState<AdminProduct | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formBrand, setFormBrand] = useState('');
  const [formCategory, setFormCategory] = useState('electronics');
  const [formDescription, setFormDescription] = useState('');
  const [formPrice, setFormPrice] = useState('1999');
  const [formMinPrice, setFormMinPrice] = useState('1600');
  const [formStock, setFormStock] = useState('25');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .getAdminStatus()
      .then(setAdminStatus)
      .catch(() => setAdminStatus({ has_admin: false, can_claim_first_admin: true }));
  }, [user]);

  const loadAdminData = async () => {
    if (!token || user?.role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const [prodRes, ordRes, insRes] = await Promise.all([
        api.adminListProducts(token),
        api.adminListOrders(token),
        api.adminGetInsights(token),
      ]);
      setProducts(prodRes.products);
      setOrders(ordRes.orders);
      setInsights(insRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminData();
  }, [token, user?.role]);

  const handleClaimAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setClaimError(null);
    setClaiming(true);
    try {
      const res = await api.claimAdmin({
        name: claimName,
        email: claimEmail,
        password: claimPassword,
      });
      onAuthSuccess(res.token, res.user);
      onNotify('Admin account created and signed in.');
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : 'Unable to claim admin account.');
    } finally {
      setClaiming(false);
    }
  };

  const openCreateDrawer = () => {
    setEditing(null);
    setFormName('');
    setFormBrand('');
    setFormCategory('electronics');
    setFormDescription('');
    setFormPrice('1999');
    setFormMinPrice('1600');
    setFormStock('25');
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (prod: AdminProduct) => {
    setEditing(prod);
    setFormName(prod.name);
    setFormBrand(prod.brand);
    setFormCategory(prod.category);
    setFormDescription(prod.description);
    setFormPrice(String(prod.price_inr));
    setFormMinPrice(String(prod.min_price_inr));
    setFormStock(String(prod.stock));
    setFormError(null);
    setDrawerOpen(true);
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        name: formName,
        brand: formBrand,
        category: formCategory,
        description: formDescription,
        price_inr: Number(formPrice),
        min_price_inr: Number(formMinPrice),
        stock: Number(formStock),
        image_url: editing?.image_url || DEFAULT_IMAGES[formCategory] || DEFAULT_IMAGES.electronics,
      };
      if (editing) {
        await api.adminUpdateProduct(token, editing.id, payload);
        onNotify(`Updated "${formName}" in catalog.`);
      } else {
        await api.adminCreateProduct(token, payload);
        onNotify(`Added "${formName}" to catalog.`);
      }
      setDrawerOpen(false);
      await loadAdminData();
      onCatalogMutated();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleOrderStatusChange = async (
    orderId: number,
    nextStatus: 'CONFIRMED' | 'SHIPPED' | 'DELIVERED',
  ) => {
    if (!token) return;
    try {
      await api.adminUpdateOrderStatus(token, orderId, nextStatus);
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, order_status: nextStatus } : o)),
      );
      onNotify(`Order #${orderId} marked as ${nextStatus}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleRestock = async (productId: number, productName: string) => {
    if (!token) return;
    try {
      await api.adminRestockProduct(token, productId, 20);
      await loadAdminData();
      onCatalogMutated();
      onNotify(`Restocked "${productName}" (+20 units).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not restock product.');
    }
  };

  // Gate: Non-admin view (shows one-time first-run admin setup or sign-in prompt)
  if (user?.role !== 'admin') {
    return (
      <div className="max-w-lg mx-auto px-6 py-16">
        <div className="bg-white border border-[#E5DEC9] rounded-xl p-8 space-y-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1B4332]">
              <ShieldCheck className="w-4 h-4" />
              <span>Role-Protected Admin Console</span>
            </div>
            <h1 className="font-serif text-2xl font-medium text-[#181A17]">
              {adminStatus?.can_claim_first_admin
                ? 'First-Time Admin Setup'
                : 'Admin Sign In Required'}
            </h1>
            <p className="text-sm text-[#575D54] leading-relaxed">
              {adminStatus?.can_claim_first_admin
                ? 'No admin credentials are hardcoded. Create the store admin account below to manage products, hidden min_price floors, and customer orders.'
                : 'Sign in with your store administrator account to add or edit products and manage orders.'}
            </p>
          </div>

          {adminStatus?.can_claim_first_admin ? (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#181A17] mb-1">Admin Name</label>
                <input
                  type="text"
                  required
                  value={claimName}
                  onChange={(e) => setClaimName(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DEC9] bg-[#FAF8F3] px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#181A17] mb-1">Admin Email</label>
                <input
                  type="email"
                  required
                  value={claimEmail}
                  onChange={(e) => setClaimEmail(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DEC9] bg-[#FAF8F3] px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#181A17] mb-1">
                  Choose Admin Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full rounded-lg border border-[#E5DEC9] bg-[#FAF8F3] px-3.5 py-2.5 text-sm"
                />
              </div>
              {claimError && <p className="text-xs text-[#9E2A2B] font-medium">{claimError}</p>}
              <button
                type="submit"
                disabled={claiming}
                className="w-full py-2.5 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
              >
                {claiming ? 'Creating Admin...' : 'Claim Store Admin Account'}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full py-2.5 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
            >
              Sign In as Admin
            </button>
          )}
        </div>
      </div>
    );
  }

  const avgTrust = products.length
    ? Math.round(products.reduce((s, p) => s + p.trust_score, 0) / products.length)
    : 0;
  const totalFlagged = products.reduce((s, p) => s + p.flagged_review_count, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {/* Header & Summary Strip */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-8 border-b border-[#E5DEC9]">
        <div>
          <h1 className="font-serif text-3xl font-medium text-[#181A17]">Admin Console</h1>
          <p className="mt-1 text-sm text-[#575D54]">
            Manage catalog inventory, confidential seller min_price floors, and customer orders.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateDrawer}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Product
        </button>
      </div>

      {/* 4-column Quiet Metric Strip */}
      <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5DEC9] rounded-xl p-5">
          <p className="text-xs text-[#575D54]">Catalog Products</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#181A17]">
            {products.length}
          </p>
        </div>
        <div className="bg-white border border-[#E5DEC9] rounded-xl p-5">
          <p className="text-xs text-[#575D54]">Customer Orders</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#181A17]">
            {orders.length}
          </p>
        </div>
        <div className="bg-white border border-[#E5DEC9] rounded-xl p-5">
          <p className="text-xs text-[#575D54]">Average Trust Score</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#1B4332]">
            {avgTrust}/100
          </p>
        </div>
        <div className="bg-white border border-[#E5DEC9] rounded-xl p-5">
          <p className="text-xs text-[#575D54]">Fake Reviews Filtered</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#9E2A2B]">
            {totalFlagged}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-8 inline-flex flex-wrap items-center gap-1 p-1 bg-[#F3EFE6] border border-[#E5DEC9] rounded-lg">
        <button
          type="button"
          onClick={() => setTab('insights')}
          className={`px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            tab === 'insights' ? 'bg-white text-[#181A17] shadow-xs' : 'text-[#575D54]'
          }`}
        >
          Insights &amp; Forecast
        </button>
        <button
          type="button"
          onClick={() => setTab('products')}
          className={`px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            tab === 'products' ? 'bg-white text-[#181A17] shadow-xs' : 'text-[#575D54]'
          }`}
        >
          Products &amp; Secret Floors ({products.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            tab === 'orders' ? 'bg-white text-[#181A17] shadow-xs' : 'text-[#575D54]'
          }`}
        >
          Customer Orders ({orders.length})
        </button>
      </div>

      {error && <p className="mt-4 text-sm text-[#9E2A2B]">{error}</p>}

      {loading ? (
        <div className="mt-6 h-64 bg-[#F3EFE6] rounded-xl animate-pulse" />
      ) : tab === 'insights' ? (
        <AdminInsightsPanel insights={insights} onRestock={handleRestock} />
      ) : tab === 'products' ? (
        <div className="mt-6 bg-white border border-[#E5DEC9] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#E5DEC9] bg-[#F3EFE6]/50 text-xs text-[#575D54]">
                <th className="py-3.5 px-5 font-medium">Product</th>
                <th className="py-3.5 px-4 font-medium">Category</th>
                <th className="py-3.5 px-4 font-medium text-right">MRP (INR)</th>
                <th className="py-3.5 px-4 font-medium text-right">Secret min_price</th>
                <th className="py-3.5 px-4 font-medium text-right">Stock</th>
                <th className="py-3.5 px-4 font-medium text-right">Trust</th>
                <th className="py-3.5 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5DEC9]/70">
              {products.map((prod) => (
                <tr key={prod.id} className="hover:bg-[#FAF8F3]">
                  <td className="py-3.5 px-5">
                    <p className="font-medium text-[#181A17]">{prod.name}</p>
                    <p className="text-xs text-[#575D54]">{prod.brand}</p>
                  </td>
                  <td className="py-3.5 px-4 capitalize text-[#575D54]">{prod.category}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {formatINR(prod.price_inr)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#8C6826] font-medium">
                    {formatINR(prod.min_price_inr)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">{prod.stock}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#1B4332]">
                    {prod.trust_score}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => openEditDrawer(prod)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4332] hover:underline cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-6 bg-white border border-[#E5DEC9] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#E5DEC9] bg-[#F3EFE6]/50 text-xs text-[#575D54]">
                <th className="py-3.5 px-5 font-medium">Order</th>
                <th className="py-3.5 px-4 font-medium">Customer</th>
                <th className="py-3.5 px-4 font-medium">Items</th>
                <th className="py-3.5 px-4 font-medium">Payment</th>
                <th className="py-3.5 px-4 font-medium text-right">Total</th>
                <th className="py-3.5 px-5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5DEC9]/70">
              {orders.map((order) => (
                <tr key={order.id} className="hover:bg-[#FAF8F3]">
                  <td className="py-3.5 px-5 font-mono tabular-nums">
                    <p className="font-semibold text-[#181A17]">#{order.id}</p>
                    <p className="text-xs text-[#575D54]">{order.created_at.slice(0, 10)}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-[#181A17]">{order.shipping_name}</p>
                    <p className="text-xs text-[#575D54]">
                      PIN {order.shipping_pincode} · {order.shipping_phone}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#575D54] max-w-xs">
                    {order.items.map((i) => `${i.name} (×${i.quantity})`).join(', ')}
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <span className="font-medium text-[#181A17]">{order.payment_method}</span>
                    <span className="block text-[#575D54]">
                      {order.payment_status === 'COD_PENDING' ? 'COD Pending' : 'Paid'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium">
                    {formatINR(order.total_inr)}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <select
                      aria-label={`Order ${order.id} status`}
                      value={order.order_status}
                      onChange={(e) =>
                        handleOrderStatusChange(
                          order.id,
                          e.target.value as 'CONFIRMED' | 'SHIPPED' | 'DELIVERED',
                        )
                      }
                      className="rounded-md border border-[#E5DEC9] bg-[#FAF8F3] px-2.5 py-1.5 text-xs font-medium text-[#181A17]"
                    >
                      <option value="CONFIRMED">Confirmed</option>
                      <option value="SHIPPED">Shipped</option>
                      <option value="DELIVERED">Delivered</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Slide-Over Add/Edit Product Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#181A17]/40 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[#FAF8F3] h-full flex flex-col border-l border-[#E5DEC9] shadow-xl">
            <div className="px-6 py-5 border-b border-[#E5DEC9] flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-[#181A17]">
                {editing ? 'Edit Product' : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 text-[#575D54] hover:text-[#181A17] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="flex-1 overflow-y-auto px-6 py-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#181A17] mb-1">Product Name</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#181A17] mb-1">Brand</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={formBrand}
                    onChange={(e) => setFormBrand(e.target.value)}
                    className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#181A17] mb-1">Category</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3 py-2.5 text-sm"
                  >
                    {PRODUCT_CATEGORIES.filter((c) => c.key !== 'all').map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#181A17] mb-1">Price (₹)</label>
                  <input
                    type="number"
                    required
                    min={50}
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3 py-2.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#8C6826] mb-1">
                    min_price (₹)
                  </label>
                  <input
                    type="number"
                    required
                    min={50}
                    value={formMinPrice}
                    onChange={(e) => setFormMinPrice(e.target.value)}
                    className="w-full rounded-lg border border-[#B0893E]/50 bg-white px-3 py-2.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#181A17] mb-1">Stock</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={formStock}
                    onChange={(e) => setFormStock(e.target.value)}
                    className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3 py-2.5 text-sm font-mono"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#575D54]">
                The confidential <span className="font-mono">min_price</span> is stored strictly on the backend and never exposed to customers.
              </p>

              <div>
                <label className="block text-xs font-medium text-[#181A17] mb-1">Description</label>
                <textarea
                  rows={4}
                  required
                  minLength={10}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3.5 py-2.5 text-sm"
                />
              </div>

              {formError && <p className="text-xs font-medium text-[#9E2A2B]">{formError}</p>}

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 px-4 text-sm font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
              >
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Product'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
