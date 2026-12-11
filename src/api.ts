import type {
  AdminInsightsResponse,
  AdminProduct,
  AuthUser,
  OrderRecord,
  Product,
  ProductDetailResponse,
} from './types';

async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof payload?.detail === 'string'
        ? payload.detail
        : 'Something went wrong while contacting TrustKart. Please try again.';
    throw new Error(message);
  }
  return payload as T;
}

export const api = {
  getAdminStatus: () =>
    apiRequest<{ has_admin: boolean; can_claim_first_admin: boolean }>('/api/auth/admin-status'),

  claimAdmin: (body: { name: string; email: string; password: string }) =>
    apiRequest<{ token: string; user: AuthUser }>('/api/auth/claim-admin', {
      method: 'POST',
      body,
    }),

  signup: (body: { name: string; email: string; password: string }) =>
    apiRequest<{ token: string; user: AuthUser }>('/api/auth/signup', {
      method: 'POST',
      body,
    }),

  login: (body: { email: string; password: string }) =>
    apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body,
    }),

  listProducts: (params: {
    search?: string;
    category?: string;
    min_price?: number | null;
    max_price?: number | null;
    sort?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.min_price != null) qs.set('min_price', String(params.min_price));
    if (params.max_price != null) qs.set('max_price', String(params.max_price));
    if (params.sort) qs.set('sort', params.sort);
    return apiRequest<{
      products: Product[];
      total: number;
      fuzzy_applied: boolean;
      translated_query?: string | null;
      category_counts?: Record<string, number>;
    }>(`/api/products?${qs.toString()}`);
  },

  getProductDetail: (productId: number) =>
    apiRequest<ProductDetailResponse>(`/api/products/${productId}`),

  submitReview: (productId: number, token: string, body: { rating: number; review_text: string }) =>
    apiRequest<{ ok: boolean }>(`/api/products/${productId}/reviews`, {
      method: 'POST',
      token,
      body,
    }),

  createOrder: (
    token: string,
    body: {
      items: Array<{ product_id: number; quantity: number; bargain_lock_code?: string }>;
      payment_method: 'UPI' | 'CARD' | 'COD';
      shipping_name: string;
      shipping_phone: string;
      shipping_address: string;
      shipping_pincode: string;
    },
  ) =>
    apiRequest<{ order: OrderRecord; items: OrderRecord['items'] }>('/api/orders', {
      method: 'POST',
      token,
      body,
    }),

  negotiateBargain: (
    body: { product_id: number; message: string; session_token?: string | null },
    token?: string | null,
  ) =>
    apiRequest<import('./types').BargainNegotiateResponse>('/api/bargain/negotiate', {
      method: 'POST',
      token,
      body,
    }),

  acceptBargain: (session_token: string, token?: string | null) =>
    apiRequest<{ status: string; lock: import('./types').BargainLock }>('/api/bargain/accept', {
      method: 'POST',
      token,
      body: { session_token },
    }),

  planBudget: (prompt: string) =>
    apiRequest<import('./types').BudgetPlanResponse>('/api/budget/plan', {
      method: 'POST',
      body: { prompt },
    }),

  recordView: (product_id: number, token?: string | null) =>
    apiRequest<{ recorded: boolean }>('/api/interactions/view', {
      method: 'POST',
      token,
      body: { product_id },
    }),

  getRecommendations: (
    params: { product_id?: number; recent_ids?: number[]; limit?: number },
    token?: string | null,
  ) => {
    const qs = new URLSearchParams();
    if (params.product_id != null) qs.set('product_id', String(params.product_id));
    if (params.recent_ids && params.recent_ids.length > 0) {
      qs.set('recent_ids', params.recent_ids.join(','));
    }
    if (params.limit != null) qs.set('limit', String(params.limit));
    return apiRequest<{ recommendations: import('./types').RecommendationItem[] }>(
      `/api/recommendations?${qs.toString()}`,
      { token },
    );
  },

  getMyOrders: (token: string) =>
    apiRequest<{ orders: OrderRecord[] }>('/api/orders/mine', { token }),

  adminListProducts: (token: string) =>
    apiRequest<{ products: AdminProduct[] }>('/api/admin/products', { token }),

  adminCreateProduct: (
    token: string,
    body: {
      name: string;
      category: string;
      brand: string;
      description: string;
      price_inr: number;
      min_price_inr: number;
      stock: number;
      image_url: string;
    },
  ) =>
    apiRequest<{ product: AdminProduct }>('/api/admin/products', {
      method: 'POST',
      token,
      body,
    }),

  adminUpdateProduct: (
    token: string,
    productId: number,
    body: {
      name: string;
      category: string;
      brand: string;
      description: string;
      price_inr: number;
      min_price_inr: number;
      stock: number;
      image_url: string;
    },
  ) =>
    apiRequest<{ product: AdminProduct }>(`/api/admin/products/${productId}`, {
      method: 'PUT',
      token,
      body,
    }),

  adminListOrders: (token: string) =>
    apiRequest<{ orders: OrderRecord[] }>('/api/admin/orders', { token }),

  adminUpdateOrderStatus: (
    token: string,
    orderId: number,
    order_status: 'CONFIRMED' | 'SHIPPED' | 'DELIVERED',
  ) =>
    apiRequest<{ order: OrderRecord }>(`/api/admin/orders/${orderId}`, {
      method: 'PATCH',
      token,
      body: { order_status },
    }),

  adminGetInsights: (token: string) =>
    apiRequest<AdminInsightsResponse>('/api/admin/insights', { token }),

  adminRestockProduct: (token: string, productId: number, delta = 20) =>
    apiRequest<{ product: AdminProduct }>(`/api/admin/products/${productId}/restock`, {
      method: 'PATCH',
      token,
      body: { delta },
    }),
};
