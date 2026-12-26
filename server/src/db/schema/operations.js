const { pgTable, varchar, uuid, timestamp, integer } = require('drizzle-orm/pg-core');
const { users } = require('./users');

const login_handoffs = pgTable('login_handoffs', {
  digest: varchar('digest', { length: 64 }).primaryKey(),
  user_id: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  session_version: integer('session_version').notNull(),
  destination: varchar('destination', { length: 255 }).notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull()
}).enableRLS();

const job_runs = pgTable('job_runs', {
  name: varchar('name', { length: 64 }).primaryKey(),
  slot: timestamp('slot', { withTimezone: true }).notNull(),
  succeeded_at: timestamp('succeeded_at', { withTimezone: true }).notNull()
}).enableRLS();

module.exports = { login_handoffs, job_runs };
