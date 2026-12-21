'use strict';

// A button, a policy or a list tab alone is not evidence of an order transition.
function disposition(input) {
  const text = String(input || '').trim();
  const personal = /(?:我的排队号|我的排号|排队号|等位号|取号成功)[：:\s]*[a-z]?\d/i.test(text);
  if ((!personal && /确认取号|当前等位\s*\d+\s*桌/.test(text)) ||
      /适用条件占位文案|抖音来客.{0,15}后台|服务应用授权界面/.test(text) ||
      (/铁路e卡通/.test(text) && /扫码进.?出站|每分钟刷新/.test(text) && !/检票口/.test(text)) ||
      (/出库码/.test(text) && /寄包裹/.test(text) && !/取件码[：:\s]*[A-Z0-9]|已入站/i.test(text))) return 'ignore';
  const state = text.replace(/(?:若|如|如果|一旦|请勿|未|规则[：:])[^\n。；]{0,24}(?:已使用|已过号|已取消|已取餐|已取件)/g,'');
  // Mixed lists and partial refunds must never complete the entire order.
  if (/部分退款|部分退票|部分已使用|部分核销/.test(state)) return 'ignore';
  if (/待取件|待取餐|待使用|待核销|剩余\s*[1-9]\d*\s*张/.test(state) &&
      /已成功退款|退款成功|已退票|已取消|已取件|已取餐|已使用|已核销/.test(state)) return 'ignore';
  if (/已成功退款|退款成功|已退票|退票成功/.test(state)) return 'refunded';
  if (/已取消排号|排队已取消|已取消排队|已过号|航班已取消|订单已取消/.test(state)) return 'cancelled';
  if (/飞机已落地|航班已到达|已取餐|已取件|包裹已签收|已完成取餐/.test(state) ||
      (/订单已完成/.test(state) && /取餐|取茶|取件/.test(state)) ||
      (/(?:^|[\s:：])(?:已核销|已使用|已入场|已检票)(?=$|\s|[，。])/m.test(state) &&
       /票夹|票信息|影城|演唱会|电影票|券码|团购券|核销码|电子票|演出票/.test(state) &&
       !/待使用|待核销|剩余\s*[1-9]\d*张|[1-9]\d*张可用/.test(state))) return 'completed';
  return null;
}

function credible(key, value) {
  if (value == null || value === '') return false;
  if (typeof value !== 'string') return true;
  if (/^(?:[<＜]\s*)?(?:订单详情|本人票信息|已使用|自提门店|取餐门店|待到店|数量\s*\d+|驿站电话[:：]?)$/.test(value.trim())) return false;
  if (/^(?:from|to)_(?:station|airport)$/.test(key))
    return !/^(?:已|变更到|改签|退票|截止登机|登机口|起飞时间|实际起飞|实际到达|预计到达|订单|检票口)/.test(value)
      && !/(?:您可|可以|尝试|提前|航司|官网|在线|值机|柜台|选座|退订|详情|查看|问题|办理|获取|保证|区别|需自行|开放|截止|列表|暂未|错过|如何|网上)/.test(value);
  return true;
}

function rejectInvalid(details) {
  for (const [key,value] of Object.entries(details)) {
    if (typeof value === 'string' && !credible(key,value)) details[key] = '';
  }
  return details;
}

function orderRef(text) {
  if (/[*＊•]{2,}/.test(String(text).match(/(?:自提订单|订单编号|订单号|取票号|预订号|运单号)[：:\s#]*\S+/)?.[0] || '')) return '';
  const matches = [...String(text || '').matchAll(/(?:自提订单|订单编号|订单号|取票号|预订号|运单号)(?!后)[：:\s#]*([A-Za-z0-9-]{6,32})(?![A-Za-z0-9*-])/gi)];
  const refs = new Set(matches.map(m=>m[1].toUpperCase()));
  return refs.size === 1 ? matches[0][1].toUpperCase() : '';
}

// Do not split ordinary product quantities or the same locker code repeated in a notification.
function parcelRows(text) {
  if (!/菜鸟|驿站|快递|取件码/.test(text)) return [];
  const rows = [];
  let station = '';
  for (const line of text.split(/\r?\n/)) {
    const site = line.match(/(?:菜鸟驿站|妈妈驿站|快递驿站)[（(]?[^，,。|\s]{1,25}?店[）)]?/);
    if (site) station = site[0];
    const codes = [...line.matchAll(/(?<![\d-])(\d{1,3}-\d{1,3}-\d{3,6})(?![\d-])/g)];
    for (const [,code] of codes) {
      if (/^20\d{2}-/.test(code) || /已取件|已签收/.test(line)) continue;
      const courier = line.match(/圆通|中通|顺丰|韵达|申通|极兔|京东|邮政/)?.[0] || '';
      if (!rows.some(x=>x.code===code && x.station===station)) rows.push({station,code,courier});
    }
  }
  return rows.length>1 ? rows : [];
}
module.exports = {disposition, credible, rejectInvalid, orderRef, parcelRows};

