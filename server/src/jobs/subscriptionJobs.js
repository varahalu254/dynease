const { runScheduled } = require('./runScheduled');
const cron = require('node-cron');
const { db, schema } = require('../db/client');
const { eq, and, sql } = require('drizzle-orm');
const { restaurants } = schema;
const whatsapp = require('../utils/whatsapp');

// Run every day at midnight (UTC)
const initSubscriptionJobs = () => {
  cron.schedule('0 0 * * *', ({ date }) => runScheduled('subscription', date, checkExpiry), { timezone: 'UTC' });
};

async function checkExpiry() {
  const deadline = sql`coalesce(${restaurants.subscription_end_date}, ${restaurants.createdat} + interval '30 days')`;
  const due = and(eq(restaurants.restaurant_status, 'ACTIVE'), eq(restaurants.is_deleted, false),
    sql`${deadline} <= now() and ${restaurants.expiry_notified_for} is distinct from ${deadline}`);
  const list = await db.select().from(restaurants).where(due);
  const failures = [];
  for (const restaurant of list) {
    if (!restaurant.phone_number) continue;
    try {
      const sent = await whatsapp.sendTextMessage(restaurant.phone_number,
        `Your Dynease subscription for ${restaurant.restaurant_name} has expired. Sign in to renew and resume ordering.`);
      if (!sent) continue;
      await db.update(restaurants).set({ expiry_notified_for: deadline })
        .where(and(eq(restaurants.id, restaurant.id), due));
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Subscription reminder delivery failed');
}

module.exports = { initSubscriptionJobs, checkExpiry };
