const { rawDb, dbContext } = require('../config/db');
const { createPlannerService } = require('./planner');

const defaultPlanner = createPlannerService(rawDb);

const plannerProxy = new Proxy(defaultPlanner, {
    get(target, prop) {
        const store = dbContext.getStore();
        const activePlanner = (store && store.planner) ? store.planner : target;
        const val = activePlanner[prop];
        return typeof val === 'function' ? val.bind(activePlanner) : val;
    }
});

module.exports = plannerProxy;
module.exports.defaultPlanner = defaultPlanner;
