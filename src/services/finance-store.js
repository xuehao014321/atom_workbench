const { rawDb, dbContext } = require('../config/db');
const { createFinanceService } = require('./finance');

const defaultFinance = createFinanceService(rawDb);
defaultFinance.ready.catch(error => console.error('Finance migration failed:', error.message));

const financeProxy = new Proxy(defaultFinance, {
    get(target, prop) {
        const store = dbContext.getStore();
        const activeFinance = (store && store.finance) ? store.finance : target;
        const val = activeFinance[prop];
        return typeof val === 'function' ? val.bind(activeFinance) : val;
    }
});

module.exports = financeProxy;
module.exports.defaultFinance = defaultFinance;
