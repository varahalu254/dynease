const crypto = require('node:crypto');
const { eq, and, gt, lt, sql } = require('drizzle-orm');
const { db, schema: { login_handoffs } } = require('../db/client');
const digest = code => crypto.createHash('sha256').update(code).digest('hex');

async function issue(user, destination) {
  const code = crypto.randomBytes(32).toString('hex');
  await db.transaction(async tx => {
    await tx.delete(login_handoffs).where(lt(login_handoffs.expires_at, sql`now()`));
    await tx.insert(login_handoffs).values({
      digest: digest(code), user_id: user.id, session_version: user.sessionVersion,
      destination, expires_at: new Date(Date.now() + 60000)
    });
  });
  return code;
}

async function consume(code, origin) {
  if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code) || !origin) return null;
  const [row] = await db.delete(login_handoffs).where(and(eq(login_handoffs.digest, digest(code)),
    eq(login_handoffs.destination, origin), gt(login_handoffs.expires_at, sql`now()`))).returning();
  if (!row) return null;
  const user = await require('./PostgresAdapter').findUserById(row.user_id);
  return user?.isActive && user.access !== 'blocked' && user.sessionVersion === row.session_version ? user : null;
}

module.exports = { issue, consume };
