const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcrypt');
const { eq } = require('drizzle-orm');
const { db, pool, schema: { users } } = require('../src/db/client');
const whatsapp = require('../src/utils/whatsapp');
const { sendSetupLink, redeem } = require('../src/services/PasswordSetupService');

test('owner setup links are single-use and rotate the session version', {
  skip: process.env.RUN_DB_TESTS !== 'true' && 'Requires a disposable database'
}, async t => {
  const email = randomUUID() + '@example.test';
  const [user] = await db.insert(users).values({
    name: 'Setup test', email, password_hash: 'unused', user_type: 'ADMIN'
  }).returning();
  t.after(async () => {
    await db.delete(users).where(eq(users.id, user.id));
    await pool.end();
  });

  let token;
  const delivery = t.mock.method(whatsapp, 'sendTextMessage', async (_, message) => {
    token = message.match(/#setup=([a-f0-9]{64})/)[1];
    return { success: true };
  });
  const options = { user, phone: '0000000000', domain: 'example', message: 'Choose a password.' };
  assert.equal(await sendSetupLink(options), true);
  const password = 'New password for this test';
  const results = await Promise.all([redeem(token, password), redeem(token, password)]);
  assert.deepEqual(results.sort(), [false, true]);
  const [updated] = await db.select().from(users).where(eq(users.id, user.id));
  assert.equal(updated.sessionVersion, user.sessionVersion + 1);
  assert.ok(await bcrypt.compare(password, updated.password_hash));

  delivery.mock.mockImplementation(async (_, message) => {
    token = message.match(/#setup=([a-f0-9]{64})/)[1];
    return null;
  });
  assert.equal(await sendSetupLink({ ...options, user: updated }), false);
  assert.equal(await redeem(token, password), false);
});
