function roleFor(user) {
  if (user.user_type === 'SYSTEM_ADMIN') return 'SUPER_ADMIN';
  if (user.user_type === 'ADMIN') return 'RESTAURANT_OWNER';
  return user.kitchen_staff ? 'KITCHEN_STAFF' : 'RESTAURANT_STAFF';
}

function restaurantAccess(restaurant, role) {
  if (!restaurant || restaurant.is_deleted) return 'blocked';
  const end = restaurant.subscription_end_date || new Date(new Date(restaurant.createdat).getTime() + 30 * 86400000);
  const expired = new Date(end).getTime() <= Date.now();
  if (expired && ['ACTIVE', 'INACTIVE'].includes(restaurant.restaurant_status)) {
    return role === 'RESTAURANT_OWNER' ? 'billing' : 'blocked';
  }
  return restaurant.restaurant_status === 'ACTIVE' ? 'full' : 'blocked';
}

module.exports = { roleFor, restaurantAccess };
