'use strict';

const { rawDb, dbContext } = require('../config/db');
const { createLiveCardsService } = require('./live-cards');

const defaultLiveCards = createLiveCardsService(rawDb);

const liveCardsProxy = new Proxy(defaultLiveCards, {
  get(target, prop) {
    const store = dbContext.getStore();
    const active = (store && store.liveCards) ? store.liveCards : target;
    const val = active[prop];
    return typeof val === 'function' ? val.bind(active) : val;
  }
});

module.exports = liveCardsProxy;
module.exports.defaultLiveCards = defaultLiveCards;
