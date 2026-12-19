export type Role = 'admin' | 'staff';

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  role: Role;
  can_manage_products: boolean;
  is_active: boolean;
  /** brand-new Google user who has not finished sign-up yet */
  setup_pending?: boolean;
  /** colour theme id from src/lib/theme.ts (null = default) */
  theme?: string | null;
  /** a store owner set a temporary password: choose a new one at sign-in */
  must_change_password?: boolean;
  created_at: string;
}

export interface Product {
  id: string;
  store_id: string;
  name: string;
  description: string | null;
  category: string | null;
  barcode: string | null;
  word_code: string | null;
  is_custom: boolean;
  image_url: string | null;
  price: number;
  cost: number;
  /** item = sold with own stock · menu = made from a recipe · ingredient = used in recipes */
  kind?: ProductKind;
  /** pieces in one wholesale pack (null = bought per piece) */
  pack_size?: number | null;
  stock: number;
  low_stock_threshold: number;
  unit: string;
  is_active: boolean;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export type ProductInput = Omit<
  Product,
  'id' | 'store_id' | 'created_by' | 'updated_by' | 'created_at' | 'updated_at'
>;

export interface Sale {
  id: string;
  store_id: string;
  receipt_no: string;
  cashier_id: string | null;
  subtotal: number;
  discount: number;
  total: number;
  amount_paid: number;
  change_due: number;
  payment_method: string;
  payment_account: string | null;
  payment_ref: string | null;
  created_at: string;
  /** name/role of whoever took the order, saved on the sale */
  cashier_name?: string | null;
  cashier_role?: string | null;
  cashier?: { full_name: string; role?: string } | null;
  sale_items?: SaleItem[];
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string | null;
  name: string;
  unit_price: number;
  unit_cost: number;
  quantity: number;
  line_total: number;
}

export type NotificationType =
  | 'product_added'
  | 'price_updated'
  | 'product_updated'
  | 'stock_adjusted'
  | 'staff_signup'
  | 'ingredient_short'
  | 'low_stock'
  | 'out_of_stock';

export interface AppNotification {
  id: string;
  store_id: string | null;
  recipient_id: string;
  actor_id: string | null;
  actor_name: string | null;
  type: NotificationType;
  title: string;
  message: string;
  product_id: string | null;
  data: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

export interface CartOption {
  id: string;
  name: string;
  price_delta: number;
}

export interface CartLine {
  product: Product;
  quantity: number;
  /** chosen add-ons / options (menu items) */
  options?: CartOption[];
  /** product id + option ids — one line per different combination */
  key?: string;
}

export interface SaleResult {
  sale_id: string;
  receipt_no: string;
  subtotal: number;
  discount: number;
  total: number;
  amount_paid: number;
  change: number;
  /** ingredients that ran short (sale still went through) */
  short?: { menu: string; ingredient: string; unit: string; need: number; had: number }[];
}

export type PaymentKind = 'ewallet' | 'bank';

export interface PaymentAccount {
  id: string;
  store_id: string;
  kind: PaymentKind;
  provider: string;
  account_name: string;
  account_number: string | null;
  qr_url: string | null;
  is_active: boolean;
  created_at: string;
}

export interface StaffInvite {
  id: string;
  code: string;
  invited_name: string | null;
  email: string | null;
  created_by: string | null;
  expires_at: string;
  used_by: string | null;
  used_at: string | null;
  revoked: boolean;
  /** stores the new staff member is assigned to when they sign up */
  store_ids?: string[];
  created_at: string;
  used_profile?: { full_name: string; email: string | null } | null;
}

export interface Attendance {
  id: string;
  store_id: string | null;
  user_id: string;
  work_date: string;
  time_in: string;
  time_out: string | null;
  method_in: 'manual' | 'face';
  method_out: 'manual' | 'face' | 'owner' | null;
  distance_in: number | null;
  distance_out: number | null;
  note: string | null;
  edited_by: string | null;
  created_at: string;
  person?: { full_name: string; email: string | null } | null;
}

export interface DtrStatus {
  face_in: boolean;
  face_out: boolean;
  face_required: boolean;
  threshold: number;
  timezone: string;
  enrolled: boolean;
  server_now: string;
  open: Attendance | null;
}

export type ActivityAction = 'added' | 'price' | 'edited' | 'restock' | 'stock_in' | 'stock_out' | 'waste' | 'deleted';

export interface ProductActivity {
  id: string;
  store_id: string | null;
  product_id: string | null;
  product_name: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string | null;
  action: ActivityAction;
  stock_change: number | null;
  changes: Record<string, unknown>;
  note: string | null;
  created_at: string;
}

export interface Message {
  id: string;
  sender_id: string | null;
  sender_name: string;
  sender_role: string | null;
  kind: 'message' | 'reminder';
  title: string | null;
  body: string;
  due_at: string | null;
  important: boolean;
  to_all: boolean;
  parent_id: string | null;
  created_at: string;
}

export interface MessageRecipient {
  message_id: string;
  recipient_id: string;
  read_at: string | null;
  done_at: string | null;
  created_at: string;
  recipient?: { full_name: string } | null;
  message?: Message | null;
}

export type ProductKind = 'item' | 'menu' | 'ingredient' | 'combo';

export interface RecipeLine {
  menu_id: string;
  ingredient_id: string;
  qty: number;
}

export interface MenuOption {
  id: string;
  menu_id: string;
  name: string;
  price_delta: number;
  sort: number;
}

export interface MenuOptionItem {
  option_id: string;
  ingredient_id: string;
  qty: number;
}

export interface ComboItem {
  combo_id: string;
  component_id: string;
  qty: number;
}

export interface Store {
  id: string;
  name: string;
  created_by: string | null;
  created_at: string;
}

export interface StoreMember {
  store_id: string;
  user_id: string;
}
