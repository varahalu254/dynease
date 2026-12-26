const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const { and, eq, gt, sql } = require('drizzle-orm');
const { db, schema: { users, password_setup } } = require('../db/client');
const whatsapp = require('../utils/whatsapp');

const digest = token => crypto.createHash('sha256').update(token).digest('hex');

async function sendSetupLink({ user, domain, phone, message }) {
  if (!phone || !user) return false;
  const token = crypto.randomBytes(32).toString('hex');
  const values = {
    token_hash: digest(token),
    session_version: user.sessionVersion,
    expires_at: new Date(Date.now() + 30 * 60 * 1000)
  };
  await db.insert(password_setup).values({ user_id: user.id, ...values })
    .onConflictDoUpdate({ target: password_setup.user_id, set: values });
  const url = 'https://' + domain + '.dynease.in/login#setup=' + token;
  try {
    const delivered = await whatsapp.sendTextMessage(phone,
      message + '\n\nSet your password within 30 minutes:\n' + url);
    if (delivered) return true;
  } catch {
    console.error('[Password setup] Message delivery failed.');
  }
  await db.delete(password_setup).where(eq(password_setup.token_hash, values.token_hash));
  return false;
}

async function redeem(token, password) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return false;
  return db.transaction(async tx => {
    const [link] = await tx.delete(password_setup).where(and(
      eq(password_setup.token_hash, digest(token)), gt(password_setup.expires_at, sql`now()`)
    )).returning();
    if (!link) return false;
    const passwordHash = await bcrypt.hash(password, 12);
    const changed = await tx.update(users).set({
      password_hash: passwordHash, sessionVersion: sql`${users.sessionVersion} + 1`, updatedat: new Date()
    }).where(and(eq(users.id, link.user_id), eq(users.sessionVersion, link.session_version),
      eq(users.is_deleted, false), eq(users.user_status, 'ACTIVE'))).returning({ id: users.id });
    return changed.length === 1;
  });
}

module.exports = { sendSetupLink, redeem };
