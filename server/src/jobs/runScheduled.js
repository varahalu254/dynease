const { pool } = require('../db/client');

// The transaction pins the advisory lock to a single PostgreSQL backend even
// when the deployment uses a transaction pooler.
async function runScheduled(name, slot, run) {
  const connection = await pool.connect();
  try {
    await connection.query('BEGIN');
    const lock = await connection.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS acquired', [name]);
    if (lock.rows[0].acquired) {
      const previous = await connection.query('SELECT slot FROM job_runs WHERE name=$1', [name]);
      if (!previous.rows.length || previous.rows[0].slot < slot) {
        await run();
        await connection.query('INSERT INTO job_runs(name,slot,succeeded_at) VALUES ($1,$2,now()) ON CONFLICT (name) DO UPDATE SET slot=EXCLUDED.slot,succeeded_at=now()', [name, slot]);
      }
    }
    await connection.query('COMMIT');
  } catch (error) {
    await connection.query('ROLLBACK');
    console.error('[Scheduled job]', name, error.message);
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { runScheduled };
