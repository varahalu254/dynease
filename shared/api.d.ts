export type StaffRole = 'SUPER_ADMIN' | 'RESTAURANT_OWNER' | 'RESTAURANT_STAFF' | 'KITCHEN_STAFF';

export interface LoginResponse {
  token: string;
  data: { user: {
    role: StaffRole;
    access?: 'full' | 'billing';
    restaurantId?: { id: string; slug: string; name: string; restaurant_name: string };
  } };
}

export interface DiningTable {
  id: string;
  _id: string;
  tableNumber: string;
}

export interface NewOrder {
  tableId: string;
  customerName?: string;
  items: { menuItemId: string; quantity: number; size?: string }[];
  idempotencyKey?: string;
}
