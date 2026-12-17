const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

// Load environment variables from .env file if it exists
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  try {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    envContent.split(/\r?\n/).forEach(line => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
        const idx = trimmed.indexOf('=');
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^['"](.*)['"]$/, '$1');
        if (!process.env[key] || key === 'FINANCE_INGEST_TOKEN' || key.startsWith('DEEPSEEK_')) {
          process.env[key] = val;
        }
      }
    });
  } catch (e) {
    console.warn('[server] Failed to parse .env file:', e.message);
  }
}
const { db, initDb } = require('./src/config/db');
const { initScheduler } = require('./src/services/scheduler');
const {
  createStaticPerfMiddleware,
  createCompressionMiddleware,
  apiCacheInvalidationMiddleware
} = require('./src/middleware/perf');

// Routes
const { router: authRouter, authMiddleware } = require('./src/routes/auth');
const crudRouter = require('./src/routes/crud');
const calendarRouter = require('./src/routes/calendar');
const voiceRouter = require('./src/routes/voice');
const notifyRouter = require('./src/routes/notify');
const shortcutRouter = require('./src/routes/shortcut');
const financeRouter = require('./src/routes/finance');
const liveCardsRouter = require('./src/routes/live-cards');
const plannerRouter = require('./src/routes/planner');
const calorieRouter = require('./src/routes/calorie');
const reviewRouter = require('./src/routes/review');

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({
  limit: '25mb',
  verify: (req, _res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/shortcut')) {
      req.rawBodyText = buf.toString('utf8');
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed' && req.originalUrl && req.originalUrl.startsWith('/api/shortcut')) {
    try {
      const parsed = JSON.parse(shortcutRouter.repairBrokenJson(req.rawBodyText || ''));
      if (parsed && typeof parsed === 'object') {
        req.body = parsed;
        req.jsonRepaired = true;
        return next();
      }
    } catch (_) {}
    req.body = {};
    req.jsonParseError = err.message || 'Invalid JSON';
    return next();
  }
  return next(err);
});
app.use(createCompressionMiddleware());
const publicDir = path.join(__dirname, 'public');
app.use(createStaticPerfMiddleware(publicDir));
app.use(express.static(publicDir, { etag: true, lastModified: true, maxAge: '1h' }));

// Global request logger for scan / calorie endpoints
app.use((req, res, next) => {
  if (req.url.includes('calorie') || req.url.includes('scan')) {
    console.log(`[Express Incoming Request] ${new Date().toLocaleTimeString()} -> ${req.method} ${req.originalUrl}`);
  }
  next();
});

// Health check / API status endpoint
app.get(['/api', '/api/'], (req, res) => {
  res.json({
    status: 'ok',
    message: 'Atom Workbench API is running',
    version: '2.0.0',
    timestamp: new Date().toISOString()
  });
});

// Mount Auth & Multi-Tenant Isolation Gate
app.use('/api/auth', authRouter);
app.use('/api/shortcut', apiCacheInvalidationMiddleware, shortcutRouter);
app.use('/api', authMiddleware);
app.use('/api', apiCacheInvalidationMiddleware);

// Mount Protected API Routes
app.use('/api', calorieRouter);
app.use('/api', reviewRouter);
app.use('/api', financeRouter);
app.use('/api', liveCardsRouter);
app.use('/api', plannerRouter);
app.use('/api', crudRouter);
app.use('/api', calendarRouter);
app.use('/api', voiceRouter);
app.use('/api', notifyRouter);

// Initialize DB schema & background cron jobs
initDb();
initScheduler(db);

// Start HTTP server
app.listen(port, () => {
    console.log(`Atom Workbench API running at http://localhost:${port}`);
});
