const { db } = require('../config/db');
module.exports = require('./planner').createPlannerService(db);
