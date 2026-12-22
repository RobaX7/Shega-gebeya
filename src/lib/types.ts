export type Role = 'user' | 'admin';
export type OrderStatus =
  | 'pending' | 'payment_pending' | 'paid' | 'processing'
  | 'completed' | 'cancelled' | 'refunded';

export interface Profile {
  id: string;
  email: string;
  username?: string | null;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  balance: number;
  withdrawable_balance?: number;
  role: Role;
  is_disabled: boolean;
  /** Six digits, permanent. */
  member_id?: string | null;
  bio?: string | null;
  username_changed_at?: string | null;
  /** Settings → "Show my online status and last seen" (default on). */
  show_online_status?: boolean | null;
  /** Set by the server when the account is verified (see profile_is_verified). */
  verified_at?: string | null;
  is_verified?: boolean | null;
  created_at: string;
}

export interface Category {
  parent_id?: string | null;
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
  video_url?: string | null;
  display_mode?: 'grid' | 'carousel' | null;
  cover_mode?: 'image' | 'video' | null;
  position: number;
  is_active: boolean;
  created_at: string;
}

export interface Product {
  id: string;
  name: string;
  slug?: string | null;
  description: string;
  price: number;
  compare_at_price: number | null;
  category_id: string | null;
  stock: number;
  images: string[];
  thumbnail: string | null;
  brand: string | null;
  seller_id?: string | null;
  /** Set when a seller uploaded the listing (kept apart from MelaSeek's own catalogue). */
  is_seller_product?: boolean | null;
  is_banned?: boolean | null;
  approval_status?: 'pending' | 'approved' | 'rejected' | null;
  sku: string | null;
  is_active: boolean;
  is_featured: boolean;
  validity_days: number | null;
  requires_email: boolean;
  requires_phone: boolean;
  requires_telegram: boolean;
  requires_account_id: boolean;
  account_id_label: string | null;
  smm_service_id: number | null;
  smm_provider: string | null;
  smm_cost: number | null;
  smm_type: string | null;
  smm_min: number | null;
  smm_max: number | null;
  toolverio_id: string | null;
  toolverio_cost: number | null;
  toolverio_delivery: string | null;
  toolverio_required_fields: string[] | null;
  created_at: string;
  updated_at: string;

  nexus_id?: string | null;
  nexus_required_fields?: any[] | null;
  vendoria_product_id?: string | null;
  vendoria_required_fields?: any[] | null;
}

export interface DigitalProduct {
  id: string;
  product_id: string;
  content_type: 'file' | 'license_key' | 'activation_code' | 'text' | 'link' | 'credentials';
  storage_path: string | null;
  content: string | null;
  created_at: string;
}

export interface Order {
  id: string;
  user_id: string;
  status: OrderStatus;
  subtotal: number;
  total: number;
  payment_reference: string | null;
  paid_at: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  contact_telegram: string | null;
  contact_account_id: string | null;
  contact_password: string | null;
  contact_target_link: string | null;
  payment_txn_id: string | null;
  payment_note: string | null;
  payment_method_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentMethod {
  id: string;
  name: string;
  account_number: string;
  account_holder: string;
  instructions: string | null;
  is_active: boolean;
  kind?: 'telebirr' | 'cbe';
  position: number;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  unit_price: number;
  quantity: number;
  target_link: string | null;
  status: 'pending' | 'activated' | 'refunded';
  activated_at: string | null;
  refunded_at: string | null;
  refund_note: string | null;
  toolverio_order_code: string | null;
  toolverio_status: string | null;
  toolverio_items: any[] | null;
  toolverio_note: string | null;
  toolverio_fulfilled_at: string | null;
}

export interface Favorite {
  id: string;
  user_id: string;
  product_id: string;
  created_at: string;
}

export interface WalletTransaction {
  id: string;
  user_id: string;
  amount: number;
  type: 'credit' | 'debit' | 'refund' | 'purchase';
  reason: string | null;
  order_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  body: string;
  image_url: string | null;
  popup: boolean;
  read: boolean;
  created_at: string;
}
