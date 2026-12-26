const { pgTable, uuid, varchar, timestamp, integer } = require('drizzle-orm/pg-core');
const { users } = require('./users');

const password_setup = pgTable('password_setup', {
  user_id: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  token_hash: varchar('token_hash', { length: 64 }).unique().notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  session_version: integer('session_version').notNull()
}).enableRLS();

module.exports = { password_setup };
