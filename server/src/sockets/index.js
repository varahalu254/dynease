const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../utils/jwt');
const CustomerSessionService = require('../services/CustomerSessionService');
const PostgresAdapter = require('../services/PostgresAdapter');

/**
 * Socket.IO room routing.
 *
 * The JWT only stores `{ id, sessionVersion }`, so the client cannot reliably
 * tell us which restaurant it belongs to. We therefore authenticate the socket
 * here and derive every privileged room from the *server side* user record.
 * Anonymous connections (customers) are still allowed and may only join the
 * `order:<id>` / `table:<id>` rooms after proving ownership of the dining visit.
 *
 * Rooms:
 *   restaurant:<restaurantId>   restaurant admin dashboards
 *   kitchen:<restaurantId>      kitchen display
 *   waiter:<restaurantId>       all waiters of a restaurant
 *   waiter_user:<userId>        a single waiter
 *   menu:<restaurantId>         public/customer menu viewers
 *   order:<orderId>             a customer tracking one order
 *   table:<tableId>             a customer session at a table
 *   admin:system                all system admins
 */
module.exports = (io) => {
  // Staff authenticate with a JWT. Diners prove their visit when joining a room.
  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.query?.token ||
        (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');

      if (token) {
        const decoded = jwt.verify(
          token,
          jwtSecret
        );
        if (decoded?.id) {
          const user = await PostgresAdapter.findUserById(decoded.id);
          if (!user?.isActive || user.access !== 'full' || user.sessionVersion !== decoded.sessionVersion) {
            return next(new Error('Session expired'));
          }
          socket.data.user = user;
          socket.data.expiresAt = decoded.exp * 1000;
        }
      }
    } catch (err) {
      return next(new Error('Session expired'));
    }
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const isSystemAdmin = user && (user.role === 'SUPER_ADMIN' || user.userType === 'SYSTEM_ADMIN');

    // Auto-join privileged rooms based on the authenticated identity.
    if (isSystemAdmin) {
      socket.join('admin:system');
    } else if (user?.restaurantId) {
      if (user.role === 'KITCHEN_STAFF') socket.join(`kitchen:${user.restaurantId}`);
      else socket.join(`restaurant:${user.restaurantId}`);
      socket.join(`menu:${user.restaurantId}`);

      // Waiters / kitchen staff are restaurant staff.
      if (user.role === 'RESTAURANT_STAFF') {
        socket.join(`waiter:${user.restaurantId}`);
        socket.join(`waiter_user:${user.id}`);
      }
    }

    console.log('A user connected:', socket.id, user ? `(${user.userType})` : '(anonymous)');

    // --- Privileged joins ---------------------------------------------------
    // Restaurant/kitchen/waiter rooms require an authenticated user of that
    // restaurant (system admins may target any restaurant). Anonymous clients
    // may only join the public menu room (and their own order/table rooms).
    const authedRestaurant = user?.restaurantId || null;
    const resolveRestaurant = (claimed, { allowAnonymous = false } = {}) => {
      if (isSystemAdmin) return claimed || null;
      if (authedRestaurant) return authedRestaurant;
      return allowAnonymous ? claimed : null;
    };

    socket.on('restaurant:join', (restaurantId) => {
      const rid = resolveRestaurant(restaurantId);
      if (rid && user?.role !== 'KITCHEN_STAFF') socket.join(`restaurant:${rid}`);
    });

    socket.on('kitchen:join', (restaurantId) => {
      const rid = resolveRestaurant(restaurantId);
      if (rid) socket.join(`kitchen:${rid}`);
    });

    socket.on('waiter:join', (payload = {}) => {
      const { restaurantId, waiterId } = payload || {};
      const rid = resolveRestaurant(restaurantId);
      if (user?.role === 'KITCHEN_STAFF') return;
      const wid = user?.id || (rid ? waiterId : null);
      if (rid) socket.join(`waiter:${rid}`);
      if (wid) socket.join(`waiter_user:${wid}`);
    });

    socket.on('menu:join', (restaurantId) => {
      // Public menu data — anonymous customers may subscribe by restaurant id.
      const rid = resolveRestaurant(restaurantId, { allowAnonymous: true });
      if (rid) socket.join(`menu:${rid}`);
    });

    socket.on('admin:join', () => {
      if (isSystemAdmin) socket.join('admin:system');
    });

    const cookie = socket.handshake.headers.cookie || '';
    const sessionToken = cookie.match(/(?:^|;\s*)dynease_table_session=([0-9a-f]{64})(?:;|$)/)?.[1];
    const joinCustomerRoom = kind => async id => {
      if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return;
      try {
        const active = await CustomerSessionService.findActiveSession(sessionToken);
        if (!active) return;
        if (kind === 'table' && active.tableId !== id) return;
        if (kind === 'order' && !await CustomerSessionService.ownsOrder(active.visit.id, id)) return;
        socket.data.visitId = active.visit.id;
        socket.data.sessionToken = sessionToken;
        await socket.join(kind + ':' + id);
      } catch { socket.disconnect(true); }
    };
    socket.on('customer:join', joinCustomerRoom('order'));
    socket.on('customer:join_table', joinCustomerRoom('table'));

    socket.on('disconnect', () => {
      // no-op
    });
  });
};
