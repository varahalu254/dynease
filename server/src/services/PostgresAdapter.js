/**
 * Dynease Database Adapter backed by Drizzle ORM and Supabase PostgreSQL
 */

const { db, schema, pool } = require('../db/client');
const { eq, and, sql, or, isNull } = require('drizzle-orm');
const { normalizeSubdomain, baseDomain, isUuid } = require('../utils/tenant');
const {
  restaurants,
  users,
  tables,
  tables_assignment,
  menu_categories,
  menu_categories_items,
  order_details,
  order_items
} = schema;

const { roleFor, restaurantAccess } = require('../utils/accountAccess');

class PostgresAdapter {
  constructor() {
    this.db = db;
    this.schema = schema;
    this.pool = pool;
  }

  // 1. Registries & Profiles (using the central shared `restaurants` table)
  //    The subdomain is only an identifier; it is never a database name.
  async getRegistryBySubdomain(subdomain) {
    const slug = normalizeSubdomain(subdomain);
    if (!slug) return null;

    const base = baseDomain();
    const [row] = await db.select().from(restaurants).where(
      and(
        or(
          // Stored as the bare slug (canonical, what provisioning writes)
          eq(sql`LOWER(${restaurants.domain})`, slug),
          // Tolerate legacy rows that stored the full host
          eq(sql`LOWER(${restaurants.domain})`, `${slug}.${base}`)
        ),
        eq(restaurants.is_deleted, false)
      )
    ).limit(1);

    return row ? this.formatRestaurant(row) : null;
  }

  async getRegistryById(restaurantId) {
    // Slug values are not UUIDs; guard so a slug passed here cannot raise a
    // PostgreSQL "invalid input syntax for type uuid" error.
    if (!isUuid(restaurantId)) return null;

    const [row] = await db.select().from(restaurants).where(
      and(
        eq(restaurants.id, restaurantId),
        eq(restaurants.is_deleted, false)
      )
    ).limit(1);

    return row ? this.formatRestaurant(row) : null;
  }

  async getProfile(restaurantId) {
    return this.getRegistryById(restaurantId);
  }

  formatRestaurant(row) {
    const subscriptionStartDate = row.subscription_start_date || row.createdat;
    const subscriptionEndDate = row.subscription_end_date
      ? new Date(row.subscription_end_date)
      : (row.createdat ? new Date(new Date(row.createdat).getTime() + 30 * 24 * 60 * 60 * 1000) : null);
    const isExpired = subscriptionEndDate ? subscriptionEndDate.getTime() <= Date.now() : false;

    return {
      _id: row.id,
      id: row.id,
      restaurantId: row.id,
      restaurantName: row.name,
      name: row.name,
      slug: row.domain,
      subdomain: row.domain,
      domain: row.domain,
      ownerPhone: row.phone_number,
      phone: row.phone_number,
      address: row.address || {},
      status: row.restaurant_status,
      selectedPlan: row.plan_id || 'STARTER',
      subscriptionStartDate,
      subscriptionEndDate,
      subscriptionStatus: isExpired
        ? 'EXPIRED'
        : (row.restaurant_status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE'),
      isActive: row.restaurant_status === 'ACTIVE' && !row.is_deleted && !isExpired,
      tableAllocationMode: row.table_allocation_mode,
      assignmentSettings: { mode: row.table_allocation_mode, defaultCapacity: 5 },
      currency: 'INR',
      createdAt: row.createdat,
      updatedAt: row.updatedat
    };
  }

  // 2. Menu Items & Categories
  async getCategories(restaurantId) {
    const rows = await db.select().from(menu_categories).where(
      and(
        eq(menu_categories.restaurant_id, restaurantId),
        eq(menu_categories.menu_category_status, 'ACTIVE'),
        isNull(menu_categories.deletedat)
      )
    ).orderBy(menu_categories.display_order, menu_categories.category);

    return rows.map(r => ({
      _id: r.id,
      id: r.id,
      restaurantId: r.restaurant_id,
      name: r.category,
      displayOrder: r.display_order,
      isActive: r.menu_category_status === 'ACTIVE' && !r.deletedat,
      description: r.description
    }));
  }

  async getMenuItems(restaurantId, filter = {}) {
    const conditions = [
      eq(menu_categories_items.restaurant_id, restaurantId),
      isNull(menu_categories_items.deletedat)
    ];

    if (filter.isAvailable !== undefined) {
      conditions.push(eq(menu_categories_items.menu_item_status, filter.isAvailable ? 'AVAILABLE' : 'UNAVAILABLE'));
    }

    const rows = await db.select().from(menu_categories_items).where(
      and(...conditions)
    ).orderBy(menu_categories_items.name);

    return rows.map(r => ({
      _id: r.id,
      id: r.id,
      restaurantId: r.restaurant_id,
      categoryId: r.category_id,
      category: '',
      name: r.name,
      description: r.description,
      price: parseFloat(r.price),
      isAvailable: r.menu_item_status === 'AVAILABLE',
      dietaryPreference: r.menu_item_type,
      preparationTime: r.preparation_time,
      itemSize: r.item_size
    }));
  }

  // 3. Tables
  async getTables(restaurantId) {
    const rows = await db.select().from(tables).where(
      and(
        eq(tables.restaurant_id, restaurantId),
        eq(tables.is_deleted, false)
      )
    ).orderBy(tables.table_code);

    return rows.map(r => this.formatTable(r));
  }

  async getTableByToken(token) {
    const [row] = await db.select().from(tables).where(
      and(
        eq(tables.qr_token, token),
        eq(tables.is_deleted, false)
      )
    ).limit(1);

    return row ? this.formatTable(row) : null;
  }

  formatTable(r) {
    return {
      _id: r.id,
      id: r.id,
      restaurantId: r.restaurant_id,
      tableNumber: r.table_code,
      capacity: r.capacity,
      section: r.section,
      status: r.table_status,
      qrCodeToken: r.qr_token,
      createdAt: r.createdat,
      updatedAt: r.updatedat
    };
  }

  // 4. Orders
  async getOrders(restaurantId, filter = {}) {
    const conditions = [
      eq(order_details.restaurant_id, restaurantId)
    ];

    if (filter.status) {
      if (Array.isArray(filter.status)) {
        conditions.push(sql`${order_details.app_status} = ANY(${filter.status})`);
      } else {
        conditions.push(eq(order_details.app_status, filter.status));
      }
    }

    const rows = await db.select().from(order_details).where(
      and(...conditions)
    ).orderBy(sql`${order_details.date} DESC`);

    return rows.map(r => this.formatOrder(r));
  }

  formatOrder(r) {
    return {
      _id: r.id,
      id: r.id,
      restaurantId: r.restaurant_id,
      tableId: r.table_id,
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      totalAmount: parseFloat(r.total_amount),
      taxAmount: parseFloat(r.tax_amount || 0),
      discountAmount: parseFloat(r.discount_amount || 0),
      finalAmount: parseFloat(r.final_amount),
      status: r.app_status,
      orderNumber: r.order_number,
      paymentStatus: r.payment_status,
      paymentMethod: r.payment_method,
      assignedWaiterId: r.assigned_waiter_id,
      createdAt: r.date,
      updatedAt: r.updatedat
    };
  }

  // 5. Users
  async findUser(restaurantId, emailOrPhone) {
    const queryTerm = emailOrPhone.toLowerCase().trim();
    const [row] = await db.select().from(users).where(
      and(
        eq(users.restaurant_id, restaurantId),
        eq(users.is_deleted, false),
        or(
          eq(sql`LOWER(${users.email})`, queryTerm),
          eq(users.phone_number, queryTerm)
        )
      )
    ).limit(1);

    return row ? this.formatUser(row) : null;
  }

  async findUserById(userId) {
    const [record] = await db.select({ user: users, restaurant: restaurants }).from(users)
      .leftJoin(restaurants, eq(users.restaurant_id, restaurants.id))
      .where(and(eq(users.id, userId), eq(users.is_deleted, false))).limit(1);
    if (!record) return null;
    const user = this.formatUser(record.user);
    user.access = user.role === 'SUPER_ADMIN' ? 'full' : restaurantAccess(record.restaurant, user.role);
    return user;
  }

  formatUser(r) {
    const bcrypt = require('bcrypt');
    return {
      _id: r.id,
      id: r.id,
      restaurantId: r.restaurant_id,
      name: r.name,
      email: r.email,
      password: r.password_hash,
      password_hash: r.password_hash,
      role: roleFor(r),
      userType: r.user_type,
      phone: r.phone_number,
      isActive: r.user_status === 'ACTIVE' && !r.is_deleted,
      userStatus: r.user_status,
      sessionVersion: r.sessionVersion,
      createdAt: r.createdat,
      updatedAt: r.updatedat,
      comparePassword: async function(candidatePassword) {
        return await bcrypt.compare(candidatePassword, r.password_hash);
      }
    };
  }
}

module.exports = new PostgresAdapter();
