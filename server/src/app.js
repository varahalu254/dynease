const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const { corsOptions } = require('./config/cors');

const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const restaurantRoutes = require('./routes/restaurantRoutes');
const shiftRoutes = require('./routes/shiftRoutes');
const rosterRoutes = require('./routes/rosterRoutes');
const tableRoutes = require('./routes/tableRoutes');
const publicRoutes = require('./routes/publicRoutes');
const staffRoutes = require('./routes/staffRoutes');

const app = express();

// Configure the actual reverse proxy addresses/CIDRs when deployed behind a proxy.
app.set('trust proxy', process.env.TRUSTED_PROXY_CIDRS || false);

// Middleware
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
  crossOriginOpenerPolicy: false
}));

const corsMw = cors(corsOptions());

// CORS MUST run before auth, the rate limiter and all routes so that preflight
// requests are answered here and never reach tenant/auth/subscription middleware.
app.use(corsMw);

// Explicitly terminate OPTIONS preflight requests (204, no auth required).
// NOTE: Express 5 uses path-to-regexp v8 where app.options('*') throws; a RegExp
// path is the supported equivalent.
app.options(/.*/, corsMw);

const cookieParser = require('cookie-parser');
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15000, // accommodate restaurant staff & guest shared Wi-Fi and polling
  standardHeaders: true,
  legacyHeaders: true,
  skip: (req) => {
    // Never rate-limit CORS preflight requests
    if (req.method === 'OPTIONS') return true;
    // Exempt public read-only endpoints (menus, plans, banners, health checks)
    if (req.method === 'GET') {
      const url = req.originalUrl || req.path || '';
      if (
        url.includes('/public/restaurant/') ||
        url.includes('/public/menu') ||
        url.includes('/public/plans') ||
        url.includes('/public/banners') ||
        url.includes('/health')
      ) {
        return true;
      }
    }
    return false;
  }
});
app.use('/api', limiter);

const path = require('path');

const tenantResolver = require('./middlewares/tenantResolver');

// Serve static files from public directory
app.use(express.static(path.join(__dirname, '../public')));

// Health check route
app.get('/ready', async (req, res) => {
  try {
    const result = await require('./db/client').pool.query('SELECT name, succeeded_at FROM job_runs');
    return res.status(app.locals.jobsReady ? 200 : 503).json({ ready: Boolean(app.locals.jobsReady), jobs: result.rows });
  } catch { return res.status(503).json({ ready: false }); }
});

app.get('/health', (req, res) => {
  res.status(200).json({ success: true, message: 'API is running smoothly.' });
});

// Mount Routes
app.use('/api/admin', adminRoutes);

// Apply tenantResolver to APIs that need tenant context
app.use('/api/auth', tenantResolver, authRoutes);

// Apply tenantResolver to APIs that need tenant context
app.use('/api/restaurant', tenantResolver, restaurantRoutes);
app.use('/api/restaurant/tables', tenantResolver, tableRoutes);
app.use('/api/restaurant/staff', tenantResolver, staffRoutes);
app.use('/api/restaurant/shifts', tenantResolver, shiftRoutes);
app.use('/api/restaurant/rosters', tenantResolver, rosterRoutes);
app.use('/api/public', tenantResolver, publicRoutes);

// Serve React App for any unknown non-api routes (SPA fallback)
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Global error handler
app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ success: false, message: 'Image exceeds the 1 MB limit.' });
  }
  const { logError } = require('./utils/logError');
  logError('GlobalErrorHandler', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
    error: process.env.NODE_ENV === 'development' ? err : {}
  });
});

module.exports = app;
