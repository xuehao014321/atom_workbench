const { db } = require('../config/db');
const { createFinanceService } = require('./finance');
const finance = createFinanceService(db);
finance.ready.catch(error => console.error('Finance migration failed:', error.message));
module.exports = finance;
