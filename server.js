const express = require('express');
const cors = require('cors');
const path = require('path');
const { db, initDb } = require('./src/config/db');
const { initScheduler } = require('./src/services/scheduler');

// Routes
const crudRouter = require('./src/routes/crud');
const calendarRouter = require('./src/routes/calendar');
const voiceRouter = require('./src/routes/voice');
const notifyRouter = require('./src/routes/notify');
const shortcutRouter = require('./src/routes/shortcut');
const financeRouter = require('./src/routes/finance');
const plannerRouter = require('./src/routes/planner');

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Mount API Routes
app.use('/api', financeRouter);
app.use('/api', plannerRouter);
app.use('/api', crudRouter);
app.use('/api', calendarRouter);
app.use('/api', voiceRouter);
app.use('/api', notifyRouter);
app.use('/api/shortcut', shortcutRouter);

// Initialize DB schema & background cron jobs
initDb();
initScheduler(db);

// Start HTTP server
app.listen(port, () => {
    console.log(`Atom Workbench API running at http://localhost:${port}`);
});
