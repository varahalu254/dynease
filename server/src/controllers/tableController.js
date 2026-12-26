const RealtimeService = require('../services/RealtimeService');
const crypto = require('crypto');
const { db, schema } = require('../db/client');
const { eq, and, sql, desc } = require('drizzle-orm');
const { tables, tables_assignment, users, restaurants, table_session, order_details } = schema;
const TableAssignmentService = require('../services/TableAssignmentService');
const WaiterAssignmentService = require('../services/waiterAssignmentService');
const SubscriptionService = require('../services/SubscriptionService');

function tableSettings(body) {
  const settings = {};
  if (body.capacity !== undefined) {
    const capacity = Number(body.capacity);
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 2147483647) {
      throw Object.assign(new Error('Capacity must be a positive integer.'), { status: 400 });
    }
    settings.capacity = capacity;
  }
  for (const [input, column, limit] of [['section', 'section', 100], ['assignmentMode', 'assignment_mode', 30]]) {
    if (body[input] === undefined) continue;
    if (typeof body[input] !== 'string' || !body[input].trim() || body[input].trim().length > limit) {
      throw Object.assign(new Error('Invalid table ' + input), { status: 400 });
    }
    settings[column] = body[input].trim();
  }
  return settings;
}

function formatSettings(table) {
  return { capacity: table.capacity, section: table.section, assignmentMode: table.assignment_mode };
}

exports.getTables = async (req, res, next) => {
  try {
    const restaurantId = req.user.restaurantId;

    const tableRows = await db.select().from(tables).where(
      and(
        eq(tables.restaurant_id, restaurantId),
        eq(tables.is_deleted, false)
      )
    ).orderBy(desc(tables.createdat));

    // Fetch active assignments for these tables
    const assignments = await db.select().from(tables_assignment).where(
      and(
        eq(tables_assignment.restaurant_id, restaurantId),
        eq(tables_assignment.assignment_status, 'ASSIGNED')
      )
    ).orderBy(desc(tables_assignment.assigned_at));

    // Fetch occupied tables: active table_session OR active order_details
    const activeSessions = await db.select({ table_id: table_session.table_id }).from(table_session).where(
      and(
        eq(table_session.restaurant_id, restaurantId),
        eq(table_session.session_status, 'ACTIVE')
      )
    );
    const occupiedTableIds = new Set(activeSessions.map(s => s.table_id));

    const activeVisits = await db.select({ table_id: order_details.table_id }).from(order_details).where(
      and(
        eq(order_details.restaurant_id, restaurantId),
        sql`${order_details.order_status} NOT IN ('COMPLETED', 'CANCELLED', 'PAID')`
      )
    );
    activeVisits.forEach(v => {
      if (v.table_id) occupiedTableIds.add(v.table_id);
    });

    // Fetch staff
    const staffRows = await db.select().from(users).where(
      and(
        eq(users.restaurant_id, restaurantId),
        eq(users.is_deleted, false)
      )
    );
    const staffMap = new Map();
    for (const s of staffRows) {
      const presence = await WaiterAssignmentService.getOrRestoreWaiterPresence(s.id, restaurantId);
      staffMap.set(s.id, {
        _id: s.id,
        id: s.id,
        name: s.name,
        email: s.email,
        phone: s.phone_number,
        shiftStatus: presence.shiftStatus,
        availabilityStatus: presence.availabilityStatus,
        acceptingOrders: presence.acceptingOrders,
        workloadCapacity: presence.workloadCapacity || 5
      });
    }

    const assignmentMap = new Map();
    for (const a of assignments) {
      if (!assignmentMap.has(a.table_id)) {
        assignmentMap.set(a.table_id, staffMap.get(a.staff_id) || null);
      }
    }

    const domain = req.tenantRegistry?.subdomain || 'app';
    const baseUrl = process.env.NODE_ENV === 'production'
      ? `https://${domain}.dynease.in`
      : `http://${domain}.localhost:5173`;

    const mappedTables = tableRows.map(t => {
      const primaryWaiter = assignmentMap.get(t.id) || null;
      return {
        _id: t.id,
        id: t.id,
        restaurantId: t.restaurant_id,
        tableNumber: t.table_code,
        tableName: `Table ${t.table_code}`,
        ...formatSettings(t),
        status: t.table_status,
        table_status: t.table_status,
        isOccupied: occupiedTableIds.has(t.id),
        qrToken: t.qr_token,
        qrCodeUrl: `${baseUrl}/menu/${t.qr_token}`,
        primaryWaiterId: primaryWaiter,
        assignmentStatus: primaryWaiter ? 'ASSIGNED' : 'UNASSIGNED',
        createdAt: t.createdat,
        updatedAt: t.updatedat
      };
    });

    const usageAndLimits = await SubscriptionService.getUsageAndLimits(null, { restaurantId }).catch(() => null);

    res.status(200).json({ 
      success: true, 
      data: { 
        tables: mappedTables,
        limits: usageAndLimits?.limits || null
      } 
    });
  } catch (error) {
    next(error);
  }
};

exports.getTable = async (req, res, next) => {
  try {
    const restaurantId = req.user.restaurantId;
    const tableId = req.params.id;

    const [tableRow] = await db.select().from(tables).where(
      and(
        eq(tables.id, tableId),
        eq(tables.restaurant_id, restaurantId),
        eq(tables.is_deleted, false)
      )
    ).limit(1);

    if (!tableRow) {
      return res.status(404).json({ success: false, message: 'Table not found' });
    }

    // Active assignment
    const [assignment] = await db.select().from(tables_assignment).where(
      and(
        eq(tables_assignment.table_id, tableId),
        eq(tables_assignment.assignment_status, 'ASSIGNED')
      )
    ).limit(1);

    let primaryWaiter = null;
    if (assignment) {
      const [staff] = await db.select().from(users).where(eq(users.id, assignment.staff_id)).limit(1);
      if (staff) {
        primaryWaiter = {
          _id: staff.id,
          id: staff.id,
          name: staff.name,
          email: staff.email,
          phone: staff.phone_number
        };
      }
    }

    const domain = req.tenantRegistry?.subdomain || 'app';
    const baseUrl = process.env.NODE_ENV === 'production'
      ? `https://${domain}.dynease.in`
      : `http://${domain}.localhost:5173`;

    // Check if table currently has an active session or visit
    const [activeSession] = await db.select({ id: table_session.id }).from(table_session).where(
      and(
        eq(table_session.table_id, tableId),
        eq(table_session.session_status, 'ACTIVE')
      )
    ).limit(1);

    const [activeVisit] = await db.select({ id: order_details.id }).from(order_details).where(
      and(
        eq(order_details.table_id, tableId),
        sql`${order_details.order_status} NOT IN ('COMPLETED', 'CANCELLED', 'PAID')`
      )
    ).limit(1);

    const isOccupied = Boolean(activeSession || activeVisit);

    const formattedTable = {
      _id: tableRow.id,
      id: tableRow.id,
      restaurantId: tableRow.restaurant_id,
      tableNumber: tableRow.table_code,
      tableName: `Table ${tableRow.table_code}`,
      ...formatSettings(tableRow),
      status: tableRow.table_status,
      table_status: tableRow.table_status,
      isOccupied,
      qrToken: tableRow.qr_token,
      qrCodeUrl: `${baseUrl}/menu/${tableRow.qr_token}`,
      primaryWaiterId: primaryWaiter,
      createdAt: tableRow.createdat,
      updatedAt: tableRow.updatedat
    };

    res.status(200).json({ success: true, data: { table: formattedTable } });
  } catch (error) {
    next(error);
  }
};

exports.createTable = async (req, res, next) => {
  try {
    const restaurantId = req.user.restaurantId;
    const { tableNumber, primaryWaiterId } = req.body;

    if (!tableNumber) {
      return res.status(400).json({ success: false, message: 'Table number is required' });
    }

    // Check duplicate
    const [existingTable] = await db.select().from(tables).where(
      and(
        eq(tables.restaurant_id, restaurantId),
        eq(tables.table_code, String(tableNumber).trim()),
        eq(tables.is_deleted, false)
      )
    ).limit(1);

    if (existingTable) {
      return res.status(409).json({ success: false, message: 'Table number already exists in your restaurant' });
    }

    // Check subscription plan table limit


    const qrToken = 'qr_' + crypto.randomBytes(16).toString('hex');
    const domain = req.tenantRegistry?.subdomain || 'app';
    const baseUrl = process.env.NODE_ENV === 'production'
      ? `https://${domain}.dynease.in`
      : `http://${domain}.localhost:5173`;

    const afterCommit = [];
    const newTable = await SubscriptionService.withCapacity({ restaurantId }, 'tables', 1, async tx => {
      const [newTable] = await tx.insert(tables).values({
        restaurant_id: restaurantId,
        table_code: String(tableNumber).trim(),
        ...tableSettings(req.body),
        qr_token: qrToken,
        table_status: 'ACTIVE',
        is_deleted: false
      }).returning();

      if (primaryWaiterId) {
        await TableAssignmentService.assignWaiterManually({
          restaurantId,
          tableId: newTable.id,
          staffId: primaryWaiterId,
          actorId: req.user.id,
          options: { allowOffDutyOverride: true, tx, afterCommit }
        });

      }
      return newTable;
    });
    for (const notify of afterCommit) notify();

    let primaryWaiterObj = null;
    if (primaryWaiterId) {
      const [staff] = await db.select().from(users).where(
        and(eq(users.id, primaryWaiterId), eq(users.restaurant_id, restaurantId))
      ).limit(1);
      if (staff) {
        const presence = await WaiterAssignmentService.getOrRestoreWaiterPresence(staff.id, restaurantId);
        primaryWaiterObj = {
          _id: staff.id,
          id: staff.id,
          name: staff.name,
          email: staff.email,
          phone: staff.phone_number,
          shiftStatus: presence.shiftStatus,
          availabilityStatus: presence.availabilityStatus,
          acceptingOrders: presence.acceptingOrders,
          workloadCapacity: presence.workloadCapacity || 5
        };
      }
    }

    const formattedTable = {
      _id: newTable.id,
      id: newTable.id,
      restaurantId: newTable.restaurant_id,
      tableNumber: newTable.table_code,
      tableName: `Table ${newTable.table_code}`,
      ...formatSettings(newTable),
      primaryWaiterId: primaryWaiterObj,
      assignmentStatus: primaryWaiterObj ? 'ASSIGNED' : 'UNASSIGNED',
      status: newTable.table_status,
      qrToken: newTable.qr_token,
      qrCodeUrl: `${baseUrl}/menu/${newTable.qr_token}`
    };

    res.status(201).json({ success: true, data: { table: formattedTable } });
  } catch (error) {
    next(error);
  }
};

exports.updateTable = async (req, res, next) => {
  try {
    const restaurantId = req.user.restaurantId;
    const tableId = req.params.id;
    const { tableNumber, status, primaryWaiterId } = req.body;

    const [existing] = await db.select().from(tables).where(
      and(
        eq(tables.id, tableId),
        eq(tables.restaurant_id, restaurantId),
        eq(tables.is_deleted, false)
      )
    ).limit(1);

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Table not found' });
    }

    const updateData = { ...tableSettings(req.body), updatedat: new Date() };
    if (tableNumber) updateData.table_code = String(tableNumber).trim();
    if (status && (status === 'ACTIVE' || status === 'INACTIVE')) updateData.table_status = status;

    const [updatedTable] = await db.update(tables).set(updateData).where(eq(tables.id, tableId)).returning();

    let primaryWaiterObj = null;
    if (primaryWaiterId !== undefined) {
      if (primaryWaiterId) {
        await TableAssignmentService.assignWaiterManually({
          restaurantId,
          tableId,
          staffId: primaryWaiterId,
          actorId: req.user.id,
          options: { allowOffDutyOverride: true }
        });

        const [staff] = await db.select().from(users).where(
          and(eq(users.id, primaryWaiterId), eq(users.restaurant_id, restaurantId))
        ).limit(1);
        if (staff) {
          const presence = await WaiterAssignmentService.getOrRestoreWaiterPresence(staff.id, restaurantId);
          primaryWaiterObj = {
            _id: staff.id,
            id: staff.id,
            name: staff.name,
            email: staff.email,
            phone: staff.phone_number,
            shiftStatus: presence.shiftStatus,
            availabilityStatus: presence.availabilityStatus,
            acceptingOrders: presence.acceptingOrders,
            workloadCapacity: presence.workloadCapacity || 5
          };
        }
      } else {
        await TableAssignmentService.releaseAssignment({
          restaurantId,
          tableId,
          actorId: req.user.id
        });
      }
    } else {
      const [currAsgn] = await db.select().from(tables_assignment).where(
        and(eq(tables_assignment.table_id, tableId), eq(tables_assignment.assignment_status, 'ASSIGNED'))
      ).orderBy(desc(tables_assignment.assigned_at)).limit(1);
      if (currAsgn) {
        const [staff] = await db.select().from(users).where(eq(users.id, currAsgn.staff_id)).limit(1);
        if (staff) {
          const presence = await WaiterAssignmentService.getOrRestoreWaiterPresence(staff.id, restaurantId);
          primaryWaiterObj = {
            _id: staff.id,
            id: staff.id,
            name: staff.name,
            email: staff.email,
            phone: staff.phone_number,
            shiftStatus: presence.shiftStatus,
            availabilityStatus: presence.availabilityStatus,
            acceptingOrders: presence.acceptingOrders,
            workloadCapacity: presence.workloadCapacity || 5
          };
        }
      }
    }

    const domain = req.tenantRegistry?.subdomain || 'app';
    const baseUrl = process.env.NODE_ENV === 'production'
      ? `https://${domain}.dynease.in`
      : `http://${domain}.localhost:5173`;

    const formattedTable = {
      _id: updatedTable.id,
      id: updatedTable.id,
      restaurantId: updatedTable.restaurant_id,
      tableNumber: updatedTable.table_code,
      tableName: `Table ${updatedTable.table_code}`,
      ...formatSettings(updatedTable),
      status: updatedTable.table_status,
      qrToken: updatedTable.qr_token,
      qrCodeUrl: `${baseUrl}/menu/${updatedTable.qr_token}`,
      primaryWaiterId: primaryWaiterObj
    };

    RealtimeService.tableUpdated(restaurantId, formattedTable);

    res.status(200).json({ success: true, data: { table: formattedTable } });
  } catch (error) {
    next(error);
  }
};

exports.deleteTable = async (req, res, next) => {
  try {
    const restaurantId = req.user.restaurantId;
    const tableId = req.params.id;

    const [deleted] = await db.update(tables).set({
      is_deleted: true,
      deletedat: new Date(),
      table_status: 'INACTIVE',
      updatedat: new Date()
    }).where(
      and(
        eq(tables.id, tableId),
        eq(tables.restaurant_id, restaurantId)
      )
    ).returning();

    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Table not found' });
    }

    res.status(200).json({ success: true, message: 'Table deleted successfully' });
  } catch (error) {
    next(error);
  }
};

exports.regenerateQR = async (req, res, next) => {
  try {
    const restaurantId = req.user.restaurantId;
    const tableId = req.params.id;

    const newToken = 'qr_' + crypto.randomBytes(16).toString('hex');
    const [updated] = await db.update(tables).set({
      qr_token: newToken,
      updatedat: new Date()
    }).where(
      and(
        eq(tables.id, tableId),
        eq(tables.restaurant_id, restaurantId),
        eq(tables.is_deleted, false)
      )
    ).returning();

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Table not found' });
    }

    const domain = req.tenantRegistry?.subdomain || 'app';
    const baseUrl = process.env.NODE_ENV === 'production'
      ? `https://${domain}.dynease.in`
      : `http://${domain}.localhost:5173`;

    const formattedTable = {
      _id: updated.id,
      id: updated.id,
      restaurantId: updated.restaurant_id,
      tableNumber: updated.table_code,
      qrToken: updated.qr_token,
      qrCodeUrl: `${baseUrl}/menu/${updated.qr_token}`
    };

    res.status(200).json({ success: true, data: { table: formattedTable } });
  } catch (error) {
    next(error);
  }
};
