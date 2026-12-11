export type UserRole = 'customer' | 'admin';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  created_at?: string;
}

export interface Product {
  id: number;
  name: string;
  category: string;
  brand: string;
  description: string;
  price_inr: number;
  stock: number;
  image_url: string;
  image_focus?: string;
  model_3d_url?: string | null;
  trust_score: number;
  genuine_review_count: number;
  flagged_review_count: number;
  created_at: string;
}

export interface AdminProduct extends Product {
  min_price_inr: number;
}

export interface ReviewItem {
  id: number;
  product_id: number;
  user_id: number;
  rating: number;
  review_text: string;
  created_at: string;
  is_flagged: number;
  fake_probability: number;
  flag_reasons: string[];
  reviewer_name: string;
  reviewer_joined_at: string;
}

export interface ReviewSummary {
  source: string;
  genuine_count: number;
  pros: string[];
  cons: string[];
  who_should_not_buy: string;
}

export interface ProductDetailResponse {
  product: Product;
  avg_genuine_rating: number;
  genuine_reviews: ReviewItem[];
  flagged_reviews: ReviewItem[];
  review_summary: ReviewSummary;
}

export interface BargainLock {
  lock_code: string;
  product_id: number;
  locked_price_inr: number;
  expires_at: string;
}

export interface BargainNegotiateResponse {
  session_token: string;
  round: number;
  max_rounds: number;
  status: 'PROMPT_OFFER' | 'COUNTER' | 'ACCEPTED' | 'FINAL_OFFER';
  counter_price_inr: number;
  reply: string;
  source: string;
  lock: BargainLock | null;
}

export interface BudgetPlanItem {
  product: Product;
  reason: string;
}

export interface BudgetPlanResponse {
  budget_inr: number;
  total_inr: number;
  remaining_inr: number;
  goal_summary: string;
  source: string;
  items: BudgetPlanItem[];
}

export interface RecommendationItem {
  product: Product;
  reason: string;
  signal: string;
  score: number;
}

export interface CartItem {
  product: Product;
  quantity: number;
  bargainLock?: BargainLock;
}

export interface OrderItemLine {
  product_id: number;
  name: string;
  quantity: number;
  unit_price_inr: number;
  image_url?: string;
}

export interface OrderRecord {
  id: number;
  user_id: number;
  customer_email?: string;
  payment_method: 'UPI' | 'CARD' | 'COD';
  payment_status: string;
  order_status: 'CONFIRMED' | 'SHIPPED' | 'DELIVERED';
  total_inr: number;
  shipping_name: string;
  shipping_phone: string;
  shipping_address: string;
  shipping_pincode: string;
  created_at: string;
  items: OrderItemLine[];
}

export interface DailySalesPoint {
  date: string;
  label: string;
  revenue_inr: number;
  units: number;
  moving_avg_3d: number;
}

export interface ForecastDayPoint {
  date: string;
  label: string;
  predicted_revenue_inr: number;
}

export interface TopSellerItem {
  product_id: number;
  name: string;
  brand: string;
  category: string;
  trust_score: number;
  stock: number;
  units_sold: number;
  revenue_inr: number;
}

export interface LowStockProduct {
  id: number;
  name: string;
  brand: string;
  category: string;
  price_inr: number;
  stock: number;
  trust_score: number;
}

export interface AdminInsightsResponse {
  total_30d_revenue_inr: number;
  total_30d_units: number;
  projected_7d_revenue_inr: number;
  slope_per_day_inr: number;
  daily_sales: DailySalesPoint[];
  forecast_days: ForecastDayPoint[];
  top_sellers: TopSellerItem[];
  low_stock_alerts: LowStockProduct[];
  low_stock_threshold: number;
}

export const PRODUCT_CATEGORIES = [
  { key: 'all', label: 'All Categories' },
  { key: 'electronics', label: 'Electronics' },
  { key: 'fashion', label: 'Fashion' },
  { key: 'home', label: 'Home' },
  { key: 'hostel essentials', label: 'Hostel Essentials' },
  { key: 'gifts', label: 'Gifts' },
  { key: 'accessories', label: 'Accessories' },
] as const;

export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}
