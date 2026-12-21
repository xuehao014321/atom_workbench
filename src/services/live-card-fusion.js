'use strict';

const { disposition } = require('./live-card-policy');

function cleanTextToken(v, maxLen = 80) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function stripStatusClockLine(text) {
  const lines = String(text || '').split(/\r?\n/);
  if (lines.length > 1 && /^\s*(?:[01]?\d|2[0-3]):[0-5]\d(?:\s+(?:4G|5G|Wi-?Fi|HD))*\s*$/i.test(lines[0])) {
    return lines.slice(1).join('\n');
  }
  return String(text || '');
}

function hasExplicitDateInText(text) {
  const body = stripStatusClockLine(text);
  if (/(?:20\d{2})\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*[日号]?/.test(body)) return true;
  if (/\d{1,2}\s*月\s*\d{1,2}\s*[日号]/.test(body)) return true;
  if (/(?<![¥￥$\d:.-])(?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12]\d|3[01])(?![\d:.-]|元|块|折|%|kg|g|ml|张|人|份|页|位|个|件|杯|桌)/.test(body)) return true;
  if (/(?<![\d:.-])(?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\d|3[01])(?=\s*[\(（]?\s*(?:周|星期)[日天一二三四五六])/.test(body)) return true;
  if (/(?:^|[\s，,(（])(?:今天|明天|后天|今日|明日)(?=$|[\s，,)）\d]|发|开|起|至|到)/.test(body)) return true;
  return false;
}

function normalizePassengerName(name) {
  return String(name || '')
    .toUpperCase()
    .replace(/[\s/·._-]+/g, '')
    .trim();
}

function normalizeTitleKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[（()）【】\[\]\s·.,，。:：_-]+/g, '')
    .trim();
}

function passengerListsEqual(a, b) {
  const na = normalizePassengerName(a);
  const nb = normalizePassengerName(b);
  return Boolean(na && nb && na === nb);
}

function cleanHmToken(v) {
  const s = cleanTextToken(v, 10);
  const m = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

function extractSeatListFlight(text) {
  const s = String(text || '');
  const trimmed = s.trim();
  if (/^\d{1,2}[A-HJ-K]$/i.test(trimmed)) return trimmed.toUpperCase();
  const m = s.match(/(?:已选座位|您的座位|座位号?|选座成功|选座|已选|Seat)(?:[：:\s为是]*|\s*\n+\s*(?:(?:经济舱|公务舱|商务舱|头等舱|超级经济舱|靠窗|过道|中间|已选)[\s\n]*){0,2})(\d{1,2}[A-HJ-K])\b/i)
    || s.match(/第?(\d{1,2})\s*排\s*([A-HJ-K])\s*座/i)
    || s.match(/(?<![A-Z0-9])(\d{1,2}[A-HJ-K])\s*[\(（]?\s*(?:靠窗|过道|中间|窗边|走廊)/i);
  if (m) {
    return (m[2] ? `${m[1]}${m[2]}` : m[1]).toUpperCase();
  }
  return '';
}

function parseSupplementalFragment(rawText, options = {}) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  if (disposition(text)) return null;
  if (/(?:支付验证码|登录验证码|动态验证码|短信验证码|安全校验|身份验证|验证密码|\bOTP\b|verification\s*code|one[\s-]?time\s*(?:code|password)|支付失败|付款失败|交易失败|扣款失败|余额不足)/i.test(text)) {
    return null;
  }

  const body = stripStatusClockLine(text).trim()
    .replace(/(登机口|值机柜台|检票口)(?:已)?(?:变更|调整|更改)(?:为|至|到)/g,'$1 ')
    .replace(/(值机柜台[：:\s]*[A-Z]?\d+)\s*[–—]\s*/gi,'$1-');
  if (!body) return null;
  const appHint = cleanTextToken(options.app || '', 40);
  const hasExplicitDate = hasExplicitDateInText(body);

  const medDose=body.match(/^(?:用药提醒|服药提醒)?\s*(?:剂量|每次)[：:\s]*(\d+(?:\.\d+)?\s*(?:片|粒|袋|滴|毫升|ml))(?:[，,\s]*(饭前|饭后|睡前|空腹))?$/i);
  if(medDose) return {kind:'medicine',is_fragment:true,summary:medDose[0]+'（仅本次提醒）',
    details:{dosage:medDose[1],timing_note:medDose[2] || ''}};
  // Extract common identifiers
  const flightNoM = body.match(/(?:航班号?|Flight)\s*[：:\s#]*((?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\d{2,4})\b/i)
    || body.match(/\b((?:CA|MU|CZ|HU|MF|SC|ZH|3U|FM|HO|9C|GS|KN|JR|GJ|QW|TV|EU|UQ|NS|PN|GX|8L|G5|DZ|AQ|DR|RY|JD|BK|GT|OQ|Y8|SQ|TR|AK|MH|CX|HX|UO|BR|CI|NH|JL|KE|OZ|TG|VN|VJ)\d{2,4})\b/i);
  const flightNo = flightNoM ? flightNoM[1].toUpperCase() : '';

  // Gate D68 and counter G12 are not railway service numbers.
  const railText = body.replace(/(?:登机口|检票口|登机门|值机柜台|行李转盘|Gate|Counter)[：:\s]*[A-Z]?\d{1,4}(?:[-–][A-Z]?\d{1,4})?/gi, ' ');
  const trainNoM = railText.match(/(?:车次|列车号?)[：:\s]*([GDZTKCYSL]\d{1,4})\b/i)
    || railText.match(/\b([GDZTKCY]\d{1,4})\b/i);
  const trainNo = trainNoM ? trainNoM[1].toUpperCase() : '';

  const bookingM = body.match(/(?:预订号|预定号|订座号|确认码|确认号|客票号|PNR|订单号|订单编号|自提订单|Booking\s*(?:Ref|Reference|Code|No\.?))[：:\s#]*([A-Z0-9-]{4,24})\b/i);
  const bookingRef = bookingM ? bookingM[1].toUpperCase() : '';
  const isFlightBookingRef = Boolean(bookingRef && /(?:预订号|预定号|订座号|确认码|确认号|客票号|PNR|Booking\s*(?:Ref|Reference|Code|No\.?))/i.test(body));

  const paxM = body.match(/(?:出行人|乘机人|乘车人|旅客|乘客|Passenger)[：:\s]*([A-Z][A-Z/\s-]{1,24}|[\u4e00-\u9fa5·]{2,8})/i);
  const passenger = paxM
    ? paxM[1].replace(/^WITA\s+(?=[A-Z-]+\/[A-Z])/i, '').replace(/\s*(?:预订号|预定号|订单|座位|值机|登机|检票|已出票|身份证|护照).*$/i, '').replace(/\s+/g, '').trim()
    : '';

  const hasTrainMarker = Boolean(trainNo) || /(?:检票口|站台|候车室|候车厅|车厢|\d{1,2}车\s*\d{1,3}[A-Z]?|高铁|12306|铁路)/i.test(body);
  const hasFlightMarker = Boolean(flightNo) || /(?:登机口|登机时间|值机柜台|航站楼|行李转盘|航班|机场|PNR|客票号|舱位|头等舱|公务舱|经济舱|Booking\s*Ref|Boarding\s*Gate|Seat\s+\d{1,2}[A-Z])/i.test(body);
  const hasParcelMarker = /(?:运单号|快递单号|物流单号|驿站|快递柜|丰巢|菜鸟|兔喜|近邻宝|妈妈驿站|格口|货架|取件码|顺丰|中通|圆通|韵达|申通|极兔|京东物流|EMS)/i.test(body);
  const hasFoodMarker = /(?:取餐码|取茶码|取餐号|自提订单|前方(?:还有)?\s*\d+\s*杯|预计\s*\d{1,2}:\d{2}\s*可取|预计等待\s*(?:时长)?\s*\d+\s*分钟|制作中|已出餐|请取餐|瑞幸|喜茶|霸王茶姬|星巴克|库迪|麦当劳|肯德基)/i.test(body);
  const hasQueueMarker = /(?:排号|排队|叫号|当前叫号|我的排号|前方(?:还有)?\s*\d+\s*桌|等位|小桌|中桌|大桌)/i.test(body);
  const hasShowMarker = /(?:影城|影院|剧场|剧院|演唱会|号厅|\d+排\d+[座列]|猫眼|淘票票|大麦|开场)/i.test(body);
  const hasVoucherMarker = /(?:团购|核销码|券号|券码|有效期至|到期|\d+\s*张可用|美团|抖音|大众点评|待到店使用|购买成功)/i.test(body);

  // 1) Train fragment (e.g. "检票口 12A 站台 4号站台 05车08F" or "D6263 05车08F")
  if (hasTrainMarker && !hasFlightMarker) {
    const floorGate = body.match(/检票口[：:\s]*([一二三四五六\d]层(?:候车室|候车厅|候车区)?)\s*([A-Z]?\d{1,3}[A-Z]?)号(?:检票)?口/i);
    const gateM = body.match(/检票口(?:[：:\s为是]*|\s*\n+\s*)([A-Za-z0-9-]+(?:\s*,\s*[A-Za-z0-9-]+)?)/)
      || body.match(/([A-Za-z]?\d{1,2}[A-Za-z]?)检票口/);
    let checkInGate = floorGate ? floorGate[2].toUpperCase() : (gateM ? gateM[1].replace(/\s+/g, '').toUpperCase() : '');
    if (checkInGate && (/^20\d{2}-/.test(checkInGate) || /^12306$/i.test(checkInGate) || (trainNo && checkInGate === trainNo.toUpperCase()))) {
      checkInGate = '';
    }
    const waitRoomM = body.match(/(?:候车室|候车厅|候车区)[：:\s为是]*([^\n，,。；;]{2,18})/);
    const waitingRoom = floorGate ? floorGate[1] : (waitRoomM ? cleanTextToken(waitRoomM[1], 24) : '');
    const platM = body.match(/(?:站台|上车点|乘车站台)[：:\s为是]*([A-Za-z0-9一二三四东西南北]{1,8}站台?|\d{1,2}号?站台)/)
      || body.match(/(\d{1,2}\s*号?\s*站台)/);
    const platformTrack = platM ? cleanTextToken(platM[1].replace(/\s+/g, ''), 20) : '';
    const carSeatM = body.match(/(\d{1,2})\s*车(?:厢)?[ \t]*(\d{1,3}(?![\d.])[ \t]*(?:[A-Za-z](?![A-Za-z])|上铺|中铺|下铺)?)[号座]?(?![元块折%年月日时分秒]|检票|站台)(?:\s*(商务座|特等座|优选一等座|一等座|二等座|动卧|高级软卧|软卧|软座|硬卧|硬座))?/)
      || body.match(/(\d{1,2})\s*车(?:厢)?[ \t]*\n+[ \t]*(\d{1,3}(?![\d.])[ \t]*(?:[A-Za-z](?![A-Za-z])|上铺|中铺|下铺)?)(?:[号座]|(?=\s*(?:商务座|特等座|优选一等座|一等座|二等座|动卧|高级软卧|软卧|软座|硬卧|硬座)))/)
      || body.match(/车厢[：:\s]*(\d{1,2})[\s\S]{0,16}?座位?[：:\s]*(\d{1,3}(?![\d.])[A-Za-z]?)(?![元块折%年月日时分秒]|检票|站台)/);
    const carOnlyM = !carSeatM ? body.match(/(\d{1,2})\s*车(?:厢)?(?![\dA-Za-z])/) : null;
    const carriage = carSeatM ? `${carSeatM[1].padStart(2, '0')}车` : (carOnlyM ? `${carOnlyM[1].padStart(2, '0')}车` : '');
    const seat = carSeatM ? carSeatM[2].replace(/\s+/g, '').toUpperCase() : '';
    const seatClass = carSeatM?.[3] || (body.match(/(商务座|特等座|优选一等座|一等座|二等座|动卧|高级软卧|软卧|软座|硬卧|硬座|无座)/)?.[1] || '');
    const statusM = body.match(/(已出票|待检票|正在检票|停止检票|正点|晚点)/);
    const ticketStatus = statusM ? statusM[1] : '';

    if (trainNo || bookingRef || checkInGate || waitingRoom || platformTrack || carriage || seat || ticketStatus) {
      const summaryParts = [
        trainNo,
        checkInGate ? `检票口 ${checkInGate}` : '',
        platformTrack,
        carriage && seat ? `${carriage}${seat}` : (carriage || seat),
        passenger
      ].filter(Boolean);
      return {
        is_fragment: true,
        kind: 'train',
        kind_candidates: ['train'],
        has_explicit_date: hasExplicitDate,
        source_app: appHint,
        summary: summaryParts.join(' · ') || '高铁行程补充信息',
        details: {
          train_no: trainNo,
          booking_ref: bookingRef,
          passenger,
          check_in_gate: checkInGate,
          waiting_room: waitingRoom,
          platform_track: platformTrack,
          carriage,
          seat,
          seat_class: seatClass,
          ticket_status: ticketStatus
        }
      };
    }
  }

  // 2) Flight fragment (booking_ref + seat, seat-only 36H, gate/counter/boarding_time)
  const flightSeat = extractSeatListFlight(body);
  const gateM = body.match(/(?:登机口|Boarding\s*Gate|Gate)[：:\s为是]*([A-Za-z0-9]{1,8})\b/i);
  const boardingGate = gateM ? gateM[1].toUpperCase() : '';
  const counterM = body.replace(/[–—]/g,'-').match(/(?:值机柜台|柜台|Counter)[：:\s为是]*([A-Za-z0-9-]{1,12})\b/i);
  const checkinCounter = counterM ? counterM[1].toUpperCase() : '';
  const boardTimeM = body.match(/(?:登机时间|预计登机|开始登机|Boarding(?:\s*Time)?)[：:\s]*([01]?\d|2[0-3]):([0-5]\d)/i);
  const boardingTime = boardTimeM ? cleanHmToken(`${boardTimeM[1]}:${boardTimeM[2]}`) : '';
  const bagM = body.match(/(?:行李转盘|行李提取|Baggage(?:\s*Claim)?)[：:\s为是]*([A-Za-z0-9-]{1,10})\b/i);
  const baggageCarousel = bagM ? bagM[1].toUpperCase() : '';
  const fStatusM = body.match(/(已出票|待值机|已值机|办理值机|正在登机|催促登机|即将登机|登机中|准点|延误|已起飞|已到达)/);
  let fStatus = fStatusM ? fStatusM[1] : '';
  if (!fStatus
    && /(?:电子登机牌|纸质登机牌|登机牌|BOARDING\s*PASS)/i.test(body)
    && !/办登机牌|未值机|待值机|暂未值机/.test(body)) {
    fStatus = '已值机';
  }

  if ((hasFlightMarker || flightSeat || isFlightBookingRef) && !hasTrainMarker && !hasShowMarker && !hasFoodMarker && !hasQueueMarker && !hasVoucherMarker && !hasParcelMarker) {
    if (flightNo || bookingRef || flightSeat || boardingGate || checkinCounter || boardingTime || baggageCarousel || fStatus) {
      const summaryParts = [
        flightNo,
        bookingRef ? `预订号 ${bookingRef}` : '',
        passenger,
        flightSeat ? `座位 ${flightSeat}` : '',
        boardingGate ? `登机口 ${boardingGate}` : '',
        checkinCounter ? `柜台 ${checkinCounter}` : '',
        boardingTime ? `登机 ${boardingTime}` : ''
      ].filter(Boolean);
      const candidates = ['flight'];
      if (!hasFlightMarker && !flightNo && !bookingRef && flightSeat) {
        candidates.push('train');
      }
      return {
        is_fragment: true,
        kind: 'flight',
        kind_candidates: candidates,
        has_explicit_date: hasExplicitDate,
        source_app: appHint,
        summary: summaryParts.join(' · ') || '航班补充信息',
        details: {
          flight_no: flightNo,
          booking_ref: bookingRef,
          passenger,
          seat: flightSeat,
          boarding_gate: boardingGate,
          checkin_counter: checkinCounter,
          boarding_time: boardingTime,
          baggage_carousel: baggageCarousel,
          ticket_status: fStatus
        }
      };
    }
  }

  // 3) Parcel fragment (e.g. waybill + courier + tail / in-transit / cabinet / location)
  if (hasParcelMarker) {
    const waybillM = body.match(/(?:运单号|快递单号|物流单号|单号)[：:\s#]*([A-Za-z0-9]{8,24})\b/i);
    const waybillNo = waybillM ? waybillM[1].toUpperCase() : '';
    const tailM = body.match(/尾号[：:\s]*(\d{4})/);
    const trackingTail = tailM ? tailM[1] : (waybillNo ? waybillNo.slice(-4) : '');
    const courierM = body.match(/(顺丰(?:速运)?|京东(?:物流|快递)?|中通|圆通|韵达|申通|极兔|邮政|EMS|德邦|菜鸟裹裹|丹鸟|丰网)/i);
    const courier = courierM ? courierM[1].replace(/快递|物流|速运/, '') : '';
    const codeM = body.match(/(?:取件码|提货码|取货码|取码)[：:\s为是【\[]*([A-Za-z0-9]{1,4}(?:-[A-Za-z0-9]{1,6}){1,3}|[A-Za-z]{1,4}\d{3,8}|\d{4,8})/);
    const pickupCode = codeM ? codeM[1].toUpperCase() : '';
    const cabM = body.match(/(\d+\s*号(?:快递|智能)?柜(?:\s*\d+\s*格口?)?|[A-Za-z0-9]+\s*号?货架(?:\s*\d+\s*层)?|[A-Za-z]\d{1,3}格口?)/i);
    const cabinetInfo = cabM ? cabM[1].replace(/\s+/g, '') : '';
    const locM = body.match(/(?:驿站地址|自提点|地址|地点)[：:\s]*([^，,。；;\n]{3,40})/);
    const location = locM ? cleanTextToken(locM[1], 64) : '';
    const pStatusM = body.match(/(已滞留|超期未取|待取件|待领取|已入柜|已放驿站|已到达|派送中|运输中|已揽收)/);
    const pickupStatus = pStatusM ? pStatusM[1] : '';
    const stM = body.match(/((?:菜鸟驿站|妈妈驿站|兔喜生活|丰巢(?:快递)?柜)(?:[（(][^）)\n]{1,24}[)）])?)/);
    const stationName = stM ? stM[1] : '';

    if (waybillNo || pickupCode || cabinetInfo || location || (courier && (trackingTail || pickupStatus))) {
      const summaryParts = [
        stationName || (courier ? `${courier}包裹` : '快递包裹'),
        pickupCode ? `取件码 ${pickupCode}` : '',
        waybillNo ? `运单 ${waybillNo}` : '',
        cabinetInfo,
        pickupStatus
      ].filter(Boolean);
      return {
        is_fragment: true,
        kind: 'parcel',
        kind_candidates: ['parcel'],
        has_explicit_date: hasExplicitDate,
        source_app: appHint,
        summary: summaryParts.join(' · '),
        details: {
          waybill_no: waybillNo,
          tracking_tail: trackingTail,
          courier,
          station_name: stationName,
          pickup_code: pickupCode,
          cabinet_info: cabinetInfo,
          location,
          pickup_status: pickupStatus
        }
      };
    }
  }

  // 4) Food pickup fragment (order_no / cups_ahead / wait_minutes / estimated_pickup_time)
  if (hasFoodMarker && !hasQueueMarker) {
    const orderNoM = body.match(/(?:自提订单|订单编号|订单号)[：:\s#]*([A-Za-z0-9-]{6,28})\b/i);
    const orderNo = orderNoM ? orderNoM[1].toUpperCase() : '';
    const codeM = body.match(/(?:取餐码|取茶码|取餐号)[：:\s为是#]*([A-Za-z]?\d{2,6})\b/i);
    const pickupCode = codeM ? codeM[1].toUpperCase() : '';
    const cupsM = body.match(/前方(?:还有|约)?\s*(\d{1,3})\s*杯/);
    const cupsAhead = cupsM ? Number(cupsM[1]) : null;
    const waitM = body.match(/预计等待(?:时长)?\s*(?:约)?\s*(\d{1,3})\s*分钟/);
    const waitMinutes = waitM ? Number(waitM[1]) : null;
    const estM = body.match(/预计\s*([01]?\d|2[0-3]):([0-5]\d)\s*(?:可取|出餐)/);
    const estTime = estM ? cleanHmToken(`${estM[1]}:${estM[2]}`) : '';
    const readyFlag = /(?:已出餐|制作完成|请取餐|请前往.*取餐)/.test(body);
    const brandM = body.match(/(霸王茶姬|CHAGEE|瑞幸咖啡|瑞幸|luckin|喜茶|星巴克|库迪咖啡|库迪|肯德基|KFC|麦当劳)/i);
    const brand = brandM ? brandM[1] : '';

    if (orderNo || pickupCode || cupsAhead !== null || waitMinutes !== null || estTime || readyFlag) {
      const summaryParts = [
        brand,
        pickupCode ? `取餐码 ${pickupCode}` : '',
        cupsAhead !== null ? `前方 ${cupsAhead} 杯` : '',
        waitMinutes !== null ? `约 ${waitMinutes} 分钟` : '',
        estTime ? `预计 ${estTime} 可取` : '',
        readyFlag ? '已出餐' : ''
      ].filter(Boolean);
      return {
        is_fragment: true,
        kind: 'food',
        kind_candidates: ['food'],
        has_explicit_date: hasExplicitDate,
        source_app: appHint,
        summary: summaryParts.join(' · ') || '取餐进度补充',
        details: {
          brand,
          order_no: orderNo,
          pickup_code: pickupCode,
          cups_ahead: cupsAhead,
          wait_minutes: waitMinutes,
          estimated_pickup_time: estTime,
          food_status: readyFlag ? 'ready' : (cupsAhead !== null && cupsAhead <= 2 ? 'near' : 'preparing'),
          status_text: readyFlag ? '已出餐' : (cupsAhead !== null || waitMinutes !== null ? '制作中' : '')
        }
      };
    }
  }

  // 5) Queue fragment (tables_ahead / current_calling_no / queue_no / wait_minutes)
  if (hasQueueMarker) {
    const myM = body.match(/(?:我的排队号|我的排号|排队号|排号|等位号)[：:\s为是]*([A-Za-z]?\d{1,5})\b/i);
    const queueNo = myM ? myM[1].toUpperCase() : '';
    const callM = body.match(/(?:当前叫号|正在叫号|叫号至|当前到号)[：:\s为是]*([A-Za-z]?\d{1,5})\b/i);
    const currentCallingNo = callM ? callM[1].toUpperCase() : '';
    const aheadM = body.match(/前方(?:还有|约)?\s*(\d{1,3})\s*桌/);
    const tablesAhead = aheadM ? Number(aheadM[1]) : null;
    const waitM = body.match(/(?:预计等待|约需|等待)\s*(\d{1,3})\s*分钟/);
    const waitMinutes = waitM ? Number(waitM[1]) : null;
    const tblM = body.match(/(小桌|中桌|大桌|包间|散台)/);
    const tableType = tblM ? tblM[1] : '';
    if (queueNo || currentCallingNo || tablesAhead !== null || waitMinutes !== null) {
      const qStatus = /请就餐|请立即前往/.test(body)
        ? 'calling'
        : (tablesAhead !== null && tablesAhead <= 3 ? 'near' : (tablesAhead !== null ? 'waiting' : 'unknown'));
      const summaryParts = [
        queueNo ? `排号 ${queueNo}` : '',
        tablesAhead !== null ? `前方 ${tablesAhead} 桌` : '',
        currentCallingNo ? `当前叫号 ${currentCallingNo}` : '',
        waitMinutes !== null ? `约 ${waitMinutes} 分钟` : ''
      ].filter(Boolean);
      return {
        is_fragment: true,
        kind: 'queue',
        kind_candidates: ['queue'],
        has_explicit_date: hasExplicitDate,
        source_app: appHint,
        summary: summaryParts.join(' · ') || '排队进度补充',
        details: {
          queue_no: queueNo,
          current_calling_no: currentCallingNo,
          tables_ahead: tablesAhead,
          wait_minutes: waitMinutes,
          table_type: tableType,
          queue_status: qStatus
        }
      };
    }
  }

  // 6) Show / Movie fragment (hall / seat / pickup_code)
  if (hasShowMarker && !hasVoucherMarker) {
    const hallM = body.match(/([^\n\s，,]{1,16}(?:激光|IMAX|杜比|全景声|巨幕|VIP|特效)?\d*号?厅|\d+号厅)/i);
    const hall = hallM ? cleanTextToken(hallM[1], 24) : '';
    const seatMatches = [...body.matchAll(/(\d{1,2}\s*排\s*\d{1,3}\s*[座列]|[一二三四五六七八九十\d]{1,3}层[^\n，,]{0,10}?\d{1,2}\s*排\s*\d{1,3}\s*号)/g)]
      .map(m => m[1].replace(/\s+/g, ''));
    const pickupM = body.match(/(?:取票码|兑票码|验证码|取票号|入场码)[：:\s]*([A-Za-z0-9\s-]{4,24})/);
    const pickupCode = pickupM ? pickupM[1].replace(/\s+/g, ' ').trim() : '';
    const statusM = body.match(/(待观影|待取票|待入场|待检票|已出票|入场中)/);
    const entryStatus = statusM ? statusM[1] : '';
    const quotedShowM = body.match(/[《「]([^》」\n]{1,32})[》」]/);
    let showName = quotedShowM ? quotedShowM[1].trim() : '';
    if (!showName && hall) {
      const preHall = body.split(hall)[0].replace(/^(?:猫眼|淘票票|大麦|电影票)[：:\s]*/, '').trim();
      if (preHall && preHall.length >= 2 && preHall.length <= 28 && !/\n/.test(preHall)) showName = preHall;
    }

    if (hall || seatMatches.length || pickupCode || entryStatus) {
      const summaryParts = [
        showName,
        hall,
        seatMatches.join(' '),
        pickupCode ? `取票码 ${pickupCode}` : '',
        entryStatus
      ].filter(Boolean);
      return {
        is_fragment: true,
        kind: 'ticket',
        kind_candidates: ['ticket'],
        has_explicit_date: hasExplicitDate,
        source_app: appHint,
        summary: summaryParts.join(' · ') || '影票/演出信息补充',
        details: {
          subtype: 'show',
          event_name: showName,
          hall,
          seat: seatMatches.join(' '),
          seats: seatMatches,
          pickup_code: pickupCode,
          order_no: bookingRef,
          entry_status: entryStatus
        }
      };
    }
  }

  // 7) Voucher fragment (code + valid_until + remaining_count)
  if (hasVoucherMarker) {
    const codeM = body.match(/(?:核销码|券号|券码|兑换码|消费码)[：:\s]*([A-Za-z0-9\s-]{4,24})/);
    const pickupCode = codeM ? codeM[1].replace(/\s+/g, ' ').trim() : '';
    const expM = body.match(/(?:有效期至|到期|前可用|前到店消费)[：:\s]*((?:20\d{2})[-/.年]\d{1,2}[-/.月]\d{1,2}日?)/);
    const validUntil = expM ? expM[1].replace(/[年月]/g, '-').replace(/[/.]/g, '-').replace(/日$/, '') : '';
    const remM = body.match(/(?:剩余|还剩|可用)?\s*(\d{1,2})\s*张可用|剩\s*(\d{1,2})\s*张/);
    const remainingCount = remM ? Number(remM[1] || remM[2]) : null;
    const vStatusM = body.match(/(待到店使用|待使用|待核销|未使用)/);
    const voucherStatus = vStatusM ? vStatusM[1] : '';

    if (pickupCode || validUntil || remainingCount !== null || voucherStatus) {
      const summaryParts = [
        pickupCode ? `券码 ${pickupCode}` : '',
        validUntil ? `有效期至 ${validUntil}` : '',
        remainingCount !== null ? `${remainingCount}张可用` : '',
        voucherStatus
      ].filter(Boolean);
      return {
        is_fragment: true,
        kind: 'ticket',
        kind_candidates: ['ticket'],
        has_explicit_date: hasExplicitDate,
        source_app: appHint,
        summary: summaryParts.join(' · ') || '团购券补充信息',
        details: {
          subtype: 'voucher',
          pickup_code: pickupCode,
          order_no: bookingRef,
          valid_until: validUntil,
          remaining_count: remainingCount,
          voucher_status: voucherStatus
        }
      };
    }
  }

  return null;
}

const STATUS_RANK = {
  flight: {
    '已出票': 10, '待值机': 15, '办理值机': 18, '已值机': 20,
    '准点': 22, '延误': 24, '即将登机': 30, '催促登机': 35,
    '正在登机': 35, '登机中': 35, '已起飞': 45, '已到达': 50
  },
  train: {
    '已出票': 10, '待检票': 20, '正点': 22, '晚点': 24,
    '正在检票': 35, '停止检票': 45
  },
  parcel: {
    '已揽收': 5, '运输中': 10, '派送中': 15,
    '已到达': 25, '已放驿站': 28, '已入柜': 28,
    '待取件': 30, '待领取': 30, '超期未取': 40, '已滞留': 40
  },
  food: { preparing: 10, near: 20, ready: 30 },
  queue: { unknown: 5, waiting: 10, near: 20, calling: 30, passed: 40 },
  show: { '已出票': 10, '待取票': 15, '待入场': 20, '待观影': 20, '待检票': 25, '入场中': 35, '已入场': 45, '已检票': 45 },
  voucher: { '购买成功': 10, '未使用': 15, '待使用': 20, '待核销': 20, '待到店使用': 20 }
};

function getCardStatusValue(kind, details = {}) {
  if (kind === 'flight') return details.ticket_status || '';
  if (kind === 'train') return details.ticket_status || '';
  if (kind === 'parcel') return details.pickup_status || '';
  if (kind === 'food') return details.food_status || '';
  if (kind === 'queue') return details.queue_status || '';
  if (kind === 'ticket') return details.subtype === 'voucher' ? (details.voucher_status || '') : (details.entry_status || '');
  return '';
}

function getStatusRank(kind, details = {}) {
  const bucket = (kind === 'ticket')
    ? (details.subtype === 'voucher' ? STATUS_RANK.voucher : STATUS_RANK.show)
    : STATUS_RANK[kind];
  if (!bucket) return 0;
  return bucket[getCardStatusValue(kind, details)] || 0;
}

function formatCandidateOption(card) {
  const d = (card.details && typeof card.details === 'object') ? card.details : {};
  const label = card.title || card.primary_code || '未命名卡片';
  const sub = [
    d.event_date_label || d.event_date || '',
    d.depart_time ? `${d.depart_time}出发` : '',
    d.from_station && d.to_station ? `${d.from_station}→${d.to_station}` : '',
    d.pickup_code || card.primary_code || '',
    d.passenger || ''
  ].filter(Boolean).slice(0, 3).join(' · ');
  return {
    card_id: card.id,
    kind: card.kind,
    title: label,
    subtitle: sub || card.subtitle || '',
    primary_code: card.primary_code || '',
    event_date: d.event_date || ''
  };
}

function getCardDate(card) {
  const d = (card.details && typeof card.details === 'object') ? card.details : {};
  if (d.event_date && /^\d{4}-\d{2}-\d{2}$/.test(d.event_date)) return d.event_date;
  if (card.event_time && /^\d{4}-\d{2}-\d{2}/.test(card.event_time)) return String(card.event_time).slice(0, 10);
  return '';
}

const AIRPORT_CITY_MAP = [
  [/^(?:上海|浦东|虹桥|PVG|SHA)$/i, '上海'],
  [/^(?:北京|首都|大兴|PEK|PKX)$/i, '北京'],
  [/^(?:广州|白云|CAN)$/i, '广州'],
  [/^(?:深圳|宝安|SZX)$/i, '深圳'],
  [/^(?:成都|双流|天府|CTU|TFU)$/i, '成都'],
  [/^(?:重庆|江北|CKG)$/i, '重庆'],
  [/^(?:杭州|萧山|HGH)$/i, '杭州'],
  [/^(?:南京|禄口|NKG)$/i, '南京'],
  [/^(?:西安|咸阳|XIY)$/i, '西安'],
  [/^(?:武汉|天河|WUH)$/i, '武汉'],
  [/^(?:长沙|黄花|CSX)$/i, '长沙'],
  [/^(?:昆明|长水|KMG)$/i, '昆明'],
  [/^(?:厦门|高崎|XMN)$/i, '厦门'],
  [/^(?:青岛|胶东|TAO)$/i, '青岛'],
  [/^(?:盐城|南洋|YNZ)$/i, '盐城'],
  [/^(?:新加坡|樟宜|SIN)$/i, '新加坡'],
  [/^(?:吉隆坡|KLIA|KUL)$/i, '吉隆坡'],
  [/^(?:香港|赤鱲角|HKG)$/i, '香港'],
  [/^(?:槟城|PEN)$/i, '槟城']
];

function canonicalAirportCity(raw) {
  let s = String(raw || '').trim()
    .replace(/\s*(?:T\d[A-Z]?|KLIA\d?|[1-4]号航站楼)\s*$/i, '')
    .replace(/(?:国际机场|机场|站)$/i, '')
    .trim();
  if (!s) return '';
  for (const [re, city] of AIRPORT_CITY_MAP) {
    if (re.test(s)) return city;
  }
  for (const [re, city] of AIRPORT_CITY_MAP) {
    const cityToken = city;
    if (s.includes(cityToken)) return city;
    if (re.source.includes('浦东') && /浦东|虹桥|PVG|SHA/i.test(s)) return '上海';
    if (re.source.includes('首都') && /首都|大兴|PEK|PKX/i.test(s)) return '北京';
    if (re.source.includes('白云') && /白云|CAN/i.test(s)) return '广州';
    if (re.source.includes('宝安') && /宝安|SZX/i.test(s)) return '深圳';
    if (re.source.includes('双流') && /双流|天府|CTU|TFU/i.test(s)) return '成都';
    if (re.source.includes('江北') && /江北|CKG/i.test(s)) return '重庆';
    if (re.source.includes('萧山') && /萧山|HGH/i.test(s)) return '杭州';
    if (re.source.includes('禄口') && /禄口|NKG/i.test(s)) return '南京';
    if (re.source.includes('咸阳') && /咸阳|XIY/i.test(s)) return '西安';
    if (re.source.includes('天河') && /天河|WUH/i.test(s)) return '武汉';
    if (re.source.includes('黄花') && /黄花|CSX/i.test(s)) return '长沙';
    if (re.source.includes('长水') && /长水|KMG/i.test(s)) return '昆明';
    if (re.source.includes('高崎') && /高崎|XMN/i.test(s)) return '厦门';
    if (re.source.includes('胶东') && /胶东|TAO/i.test(s)) return '青岛';
    if (re.source.includes('南洋') && /南洋|YNZ/i.test(s)) return '盐城';
    if (re.source.includes('樟宜') && /樟宜|SIN/i.test(s)) return '新加坡';
    if (re.source.includes('KLIA') && /KLIA|KUL/i.test(s)) return '吉隆坡';
    if (re.source.includes('赤鱲角') && /赤鱲角|HKG/i.test(s)) return '香港';
  }
  return normalizeTitleKey(s);
}

function normalizeCodeKey(raw) {
  return String(raw || '').toUpperCase().replace(/\s+/g, '');
}

const BRAND_ALIAS_RULES = [
  [/霸王茶姬|CHAGEE/i, '霸王茶姬'],
  [/瑞幸咖啡|瑞幸|LUCKIN/i, '瑞幸'],
  [/星巴克|STARBUCKS/i, '星巴克'],
  [/麦当劳|MCDONALD|MCD/i, '麦当劳'],
  [/肯德基|KFC/i, '肯德基'],
  [/喜茶|HEYTEA/i, '喜茶'],
  [/库迪咖啡|库迪|COTTI/i, '库迪'],
  [/奈雪的茶|奈雪|NAYUKI/i, '奈雪'],
  [/蜜雪冰城|MIXUE/i, '蜜雪冰城']
];

function canonicalBrandKey(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  for (const [re, canon] of BRAND_ALIAS_RULES) {
    if (re.test(s)) return canon;
  }
  return normalizeTitleKey(s);
}

function fuzzyTextCompatible(a, b) {
  if (!a || !b) return true;
  const na = normalizeTitleKey(a);
  const nb = normalizeTitleKey(b);
  if (!na || !nb) return true;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ca = canonicalBrandKey(a);
  const cb = canonicalBrandKey(b);
  return Boolean(ca && cb && ca === cb);
}

function isSpecificPickupCode(code) {
  const norm = normalizeCodeKey(code);
  return Boolean(norm && (norm.includes('-') || norm.length >= 5));
}

function endpointsMatch(a, b) {
  if (!a || !b) return true;
  const na = normalizeTitleKey(a);
  const nb = normalizeTitleKey(b);
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ca = canonicalAirportCity(a);
  const cb = canonicalAirportCity(b);
  return Boolean(ca && cb && (ca === cb || ca.includes(cb) || cb.includes(ca)));
}

function routeConflicts(aFrom, aTo, bFrom, bTo) {
  if (!endpointsMatch(aFrom, bFrom)) return true;
  if (!endpointsMatch(aTo, bTo)) return true;
  return false;
}

function isPartialTrip(incoming) {
  if (!incoming || typeof incoming !== 'object') return false;
  if (incoming.is_fragment) return true;
  const d = incoming.details || {};
  if (incoming.kind === 'flight') {
    return !(d.from_airport && d.to_airport) || !d.depart_time || !d.arrive_time;
  }
  if (incoming.kind === 'train') {
    return !(d.from_station && d.to_station) || !d.depart_time || !d.arrive_time;
  }
  return false;
}

function bookingRefsConflict(aRef, bRef) {
  const na = String(aRef || '').toUpperCase().replace(/\s/g, '');
  const nb = String(bRef || '').toUpperCase().replace(/\s/g, '');
  if (!na || !nb || na === nb) return false;
  const isPnr = s => /^(?=.*[A-Z])[A-Z0-9]{5,8}$/.test(s);
  const isOtaOrderNo = s => /^[A-Z]{0,2}\d{9,24}$/.test(s);
  if ((isPnr(na) && isOtaOrderNo(nb)) || (isPnr(nb) && isOtaOrderNo(na))) {
    return false;
  }
  return true;
}

function getTodayUtc8Str() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.ATOM_TIMEZONE || 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

// Apply explicit conflicts before any fallback, including a matching dedupe key.
function compatible(incoming, card) {
  const a = incoming.details || {}, b = card.details || {};
  const differs = (x,y) => Boolean(x && y && String(x).toUpperCase().replace(/\s/g,'')!==String(y).toUpperCase().replace(/\s/g,''));
  const kind = card.kind;
  if (kind === 'flight') {
    if (differs(a.flight_no, b.flight_no)) return false;
    if (bookingRefsConflict(a.booking_ref, b.booking_ref) && !(Array.isArray(b.passengers) && b.passengers.some(p => p?.booking_ref === a.booking_ref))) {
      return false;
    }
    const cardDate = getCardDate(card);
    const sameFlightNo = Boolean(a.flight_no && !differs(a.flight_no, b.flight_no));
    if (incoming.has_explicit_date !== false && differs(a.event_date, cardDate)) {
      if (!sameFlightNo) return false;
      const bothFullAndDifferentDay = Boolean(
        !isPartialTrip(incoming)
        && cardDate
        && a.event_date
        && a.event_date.slice(5) !== cardDate.slice(5)
      );
      if (bothFullAndDifferentDay) return false;
    }
    if (!sameFlightNo && routeConflicts(a.from_airport, a.to_airport, b.from_airport, b.to_airport)) {
      return false;
    }
    return true;
  }
  if (kind === 'train') {
    if (differs(a.train_no, b.train_no)) return false;
    if (bookingRefsConflict(a.booking_ref, b.booking_ref) && !(Array.isArray(b.passengers) && b.passengers.some(p => p?.booking_ref === a.booking_ref))) {
      return false;
    }
    const cardDate = getCardDate(card);
    const sameTrainNo = Boolean(a.train_no && !differs(a.train_no, b.train_no));
    if (incoming.has_explicit_date !== false && differs(a.event_date, cardDate)) {
      if (!sameTrainNo) return false;
      const bothFullAndDifferentDay = Boolean(
        !isPartialTrip(incoming)
        && cardDate
        && a.event_date
        && a.event_date.slice(5) !== cardDate.slice(5)
      );
      if (bothFullAndDifferentDay) return false;
    }
    if (!sameTrainNo && routeConflicts(a.from_station, a.to_station, b.from_station, b.to_station)) {
      return false;
    }
    return true;
  }
  if (kind === 'parcel') {
    if (differs(a.waybill_no, b.waybill_no)) return false;
    if (a.waybill_no && b.waybill_no && !differs(a.waybill_no, b.waybill_no)) return true;
    return !differs(a.pickup_code, b.pickup_code);
  }
  if (kind === 'food') {
    if (differs(a.order_no, b.order_no)) return false;
    if (differs(a.pickup_code, b.pickup_code)) return false;
    const sameOrderNo = Boolean(a.order_no && b.order_no && !differs(a.order_no, b.order_no));
    if (sameOrderNo) return true;
    const samePickupCode = Boolean(a.pickup_code && b.pickup_code && normalizeCodeKey(a.pickup_code) === normalizeCodeKey(b.pickup_code));
    if (!samePickupCode && !fuzzyTextCompatible(a.store_name, b.store_name)) return false;
    return true;
  }
  if (kind === 'queue') {
    if (differs(a.order_no, b.order_no) || differs(a.waybill_no, b.waybill_no)) return false;
    if (differs(a.queue_no, b.queue_no) || differs(a.table_type, b.table_type)) return false;
    return !differs(a.pickup_code, b.pickup_code);
  }
  if (kind === 'ticket') {
    if (differs(a.subtype, b.subtype)) return false;
    if (differs(a.order_no, b.order_no)) return false;
    const sameOrderNo = Boolean(a.order_no && b.order_no && !differs(a.order_no, b.order_no));
    const sameTicketCode = Boolean(a.pickup_code && b.pickup_code && normalizeCodeKey(a.pickup_code) === normalizeCodeKey(b.pickup_code));
    if (sameOrderNo || sameTicketCode) return true;
    if (differs(a.pickup_code, b.pickup_code)) return false;
    if (a.subtype !== 'voucher') {
      if (!fuzzyTextCompatible(a.venue, b.venue)) return false;
      const isPartialShow = Boolean(incoming.is_fragment || !a.start_time || !a.venue);
      const sameShowName = Boolean(a.event_name && b.event_name && fuzzyTextCompatible(a.event_name, b.event_name));
      if (!(isPartialShow && sameShowName)) {
        if (differs(a.start_time, b.start_time)) return false;
        if (incoming.has_explicit_date !== false && differs(a.event_date, b.event_date)) return false;
      }
    }
    return true;
  }
  if (differs(a.order_no,b.order_no) || differs(a.waybill_no,b.waybill_no)) return false;
  return !differs(a.pickup_code,b.pickup_code);
}

function matchActiveCard(incoming, activeCards = []) {
  const valid=activeCards.filter(c=>compatible(incoming,c));
  // A named traveller can disambiguate a list, but never override a route or date conflict.
  const trip=incoming.kind==='flight'||incoming.kind==='train';
  const info=incoming.details || {};
  const number=info.flight_no || info.train_no;
  const identified=trip && info.passenger && number && valid.filter(c=>{
    const d=c.details || {};
    return c.status==='active' && c.kind===incoming.kind && (d.flight_no||d.train_no)===number
      && (passengerListsEqual(info.passenger,d.passenger) ||
          (Array.isArray(d.passengers) && d.passengers.some(p=>passengerListsEqual(info.passenger,p.name))));
  });
  if(incoming.kind==='medicine') {
    const d=incoming.details || {};
    const meds=valid.filter(c=>c.kind==='medicine' && c.status==='active'
      && (!d.medicine_name || normalizeTitleKey(c.details?.medicine_name)===normalizeTitleKey(d.medicine_name))
      && (!d.schedule_time || d.schedule_time===c.details?.schedule_time)
      && (!d.event_date || d.event_date===getCardDate(c)));
    if(meds.length) return {decision:'needs_confirmation',target:null,multi_passenger:false,
      match_reason:'confirm_single_reminder',candidates:meds.map(c=>({...formatCandidateOption(c),
        subtitle:[getCardDate(c),c.details.schedule_time,c.details.dosage,c.details.timing_note].filter(Boolean).join(' · ')}))};
  }
  const result=rankCandidates(incoming,identified?.length===1 ? identified : valid);
  const d=incoming.details || {};
  if (!['flight','train'].includes(incoming.kind) || (!d.seat && !d.carriage)) return result;
  // An unnamed seat on a shared booking must be assigned to a traveller explicitly.
  const options=[];
  for(const choice of result.candidates) {
    const card=valid.find(c=>c.id===choice.card_id);
    const travellers=Array.isArray(card?.details?.passengers) ? card.details.passengers.filter(p=>p?.name) : [];
    if(!d.passenger && travellers.length>1){
      for(const p of travellers) options.push({...choice,passenger:p.name,
        subtitle:[p.name,p.seat,choice.event_date].filter(Boolean).join(' · ')});
    } else options.push(choice);
  }
  if (result.decision==='auto_merge' && !result.multi_passenger && d.seat && result.target.details?.seat &&
      d.seat!==result.target.details.seat && !d.ticket_status && !d.passenger &&
      !result.target.details?._manual_fields?.includes('seat')) {
    return {decision:'needs_confirmation',target:null,candidates:options,match_reason:'verify_changed_seat',multi_passenger:false};
  }
  if(options.some(c=>c.passenger)) return {decision:'needs_confirmation',target:null,candidates:options,
    match_reason:'choose_passenger',multi_passenger:false};
  return result;
}

function rankCandidates(incoming, activeCards = []) {
  const inDetails = (incoming.details && typeof incoming.details === 'object') ? incoming.details : {};
  const candidateKinds = Array.isArray(incoming.kind_candidates) && incoming.kind_candidates.length
    ? incoming.kind_candidates
    : [incoming.kind];
  const pool = activeCards.filter(c => c.status === 'active' && candidateKinds.includes(c.kind));
  const kind = incoming.kind;

  // 0. Exact dedupe_key match first only when incoming does NOT lack an explicit date on dated trips
  const inHasExplicitDate = incoming.has_explicit_date !== false && !incoming.is_fragment;
  if (incoming.dedupe_key && (inHasExplicitDate || !['flight', 'train', 'ticket'].includes(kind))) {
    const exactList = pool.filter(c => c.dedupe_key === incoming.dedupe_key);
    if (exactList.length === 1) {
      const target = exactList[0];
      const td = target.details || {};
      const paxDiff = (kind === 'flight' || kind === 'train') && inDetails.passenger && td.passenger && !passengerListsEqual(inDetails.passenger, td.passenger);
      return {
        decision: 'auto_merge',
        target,
        candidates: [formatCandidateOption(target)],
        match_reason: paxDiff ? 'same_trip_different_passenger' : 'exact_dedupe_key',
        multi_passenger: Boolean(paxDiff)
      };
    }
  }

  // 1. Flight matching
  if (kind === 'flight') {
    const flights = pool.filter(c => c.kind === 'flight');
    const inRef = cleanTextToken(inDetails.booking_ref, 24).toUpperCase();
    const inNo = cleanTextToken(inDetails.flight_no, 12).toUpperCase();
    const inPax = cleanTextToken(inDetails.passenger, 32);
    const inDate = inHasExplicitDate ? (inDetails.event_date || '') : '';

    if (inRef) {
      let refMatches = flights.filter(c => {
        const d = c.details || {};
        if (String(d.booking_ref || '').toUpperCase() === inRef) return true;
        return Array.isArray(d.passengers) && d.passengers.some(p => String(p.booking_ref || '').toUpperCase() === inRef);
      });
      if (inNo) {
        const byNo = refMatches.filter(c => String((c.details || {}).flight_no || '').toUpperCase() === inNo);
        if (byNo.length) refMatches = byNo;
      }
      if (inDate) {
        const byDate = refMatches.filter(c => getCardDate(c) === inDate);
        if (byDate.length) refMatches = byDate;
      }
      if (refMatches.length === 1) {
        const target = refMatches[0];
        const td = target.details || {};
        const paxDiff = Boolean(inPax && td.passenger && !passengerListsEqual(inPax, td.passenger));
        return {
          decision: 'auto_merge',
          target,
          candidates: [formatCandidateOption(target)],
          match_reason: paxDiff ? 'booking_ref_different_passenger' : 'booking_ref_match',
          multi_passenger: paxDiff
        };
      }
      if (refMatches.length > 1) {
        return {
          decision: 'needs_confirmation',
          target: null,
          candidates: refMatches.map(formatCandidateOption),
          match_reason: 'booking_ref_multiple_legs',
          multi_passenger: false
        };
      }
    }

    if (inNo) {
      let noMatches = flights.filter(c => {
        const d = c.details || {};
        return String(d.flight_no || '').toUpperCase() === inNo;
      });
      const noMatchesBeforeDate = noMatches;
      let usedPartialFallback = false;
      if (inDate) {
        noMatches = noMatches.filter(c => {
          const cd = getCardDate(c);
          return !cd || cd === inDate;
        });
        if (noMatches.length === 0 && isPartialTrip(incoming) && noMatchesBeforeDate.length >= 1) {
          noMatches = noMatchesBeforeDate;
          usedPartialFallback = true;
        } else if (noMatches.length === 0 && !isPartialTrip(incoming)) {
          const sameMonthDay = noMatchesBeforeDate.filter(c => {
            const cd = getCardDate(c);
            return Boolean(cd && cd.slice(5) === inDate.slice(5));
          });
          if (sameMonthDay.length === 1) {
            noMatches = sameMonthDay;
          }
        }
      }
      if (noMatches.length === 1) {
        const target = noMatches[0];
        const td = target.details || {};
        const paxDiff = Boolean(inPax && td.passenger && !passengerListsEqual(inPax, td.passenger));
        return {
          decision: 'auto_merge',
          target,
          candidates: [formatCandidateOption(target)],
          match_reason: usedPartialFallback
            ? 'partial_flight_no_unique'
            : (!inDate
                ? (paxDiff ? 'undated_flight_no_different_passenger' : 'undated_flight_no_unique')
                : (paxDiff ? 'same_flight_date_different_passenger' : 'flight_no_date_match')),
          multi_passenger: paxDiff
        };
      }
      if (noMatches.length > 1) {
        return {
          decision: 'needs_confirmation',
          target: null,
          candidates: noMatches.map(formatCandidateOption),
          match_reason: 'ambiguous_flight_no_candidates',
          multi_passenger: false
        };
      }
      if (!incoming.is_fragment) {
        return { decision: 'create_new', target: null, candidates: [], match_reason: 'new_flight', multi_passenger: false };
      }
    }

    // Fragment without flight_no and without matched booking_ref (e.g. seat-only "36H")
    if (incoming.is_fragment && pool.length > 0) {
      return {
        decision: 'needs_confirmation',
        target: null,
        candidates: pool.slice(0, 6).map(formatCandidateOption),
        match_reason: 'fragment_needs_trip_selection',
        multi_passenger: false
      };
    }
    return { decision: 'create_new', target: null, candidates: [], match_reason: 'no_match', multi_passenger: false };
  }

  // 2. Train matching (mirrors flight with train_no, booking_ref, passenger, carriage/seat)
  if (kind === 'train') {
    const trains = pool.filter(c => c.kind === 'train');
    const inRef = cleanTextToken(inDetails.booking_ref, 24).toUpperCase();
    const inNo = cleanTextToken(inDetails.train_no, 12).toUpperCase();
    const inPax = cleanTextToken(inDetails.passenger, 32);
    const inDate = inHasExplicitDate ? (inDetails.event_date || '') : '';

    if (inRef) {
      const refMatches = trains.filter(c => {
        const d = c.details || {};
        if (String(d.booking_ref || '').toUpperCase() === inRef) return true;
        return Array.isArray(d.passengers) && d.passengers.some(p => String(p.booking_ref || '').toUpperCase() === inRef);
      });
      if (refMatches.length === 1) {
        const target = refMatches[0];
        const td = target.details || {};
        const paxDiff = Boolean(inPax && td.passenger && !passengerListsEqual(inPax, td.passenger));
        return {
          decision: 'auto_merge',
          target,
          candidates: [formatCandidateOption(target)],
          match_reason: paxDiff ? 'train_booking_ref_different_passenger' : 'train_booking_ref_match',
          multi_passenger: paxDiff
        };
      }
      if (refMatches.length > 1) {
        return {
          decision: 'needs_confirmation',
          target: null,
          candidates: refMatches.map(formatCandidateOption),
          match_reason: 'train_booking_ref_multiple',
          multi_passenger: false
        };
      }
    }

    if (inNo) {
      let noMatches = trains.filter(c => {
        const d = c.details || {};
        return String(d.train_no || '').toUpperCase() === inNo;
      });
      const noMatchesBeforeDate = noMatches;
      let usedPartialFallback = false;
      if (inDate) {
        noMatches = noMatches.filter(c => {
          const cd = getCardDate(c);
          return !cd || cd === inDate;
        });
        if (noMatches.length === 0 && isPartialTrip(incoming) && noMatchesBeforeDate.length >= 1) {
          noMatches = noMatchesBeforeDate;
          usedPartialFallback = true;
        } else if (noMatches.length === 0 && !isPartialTrip(incoming)) {
          const sameMonthDay = noMatchesBeforeDate.filter(c => {
            const cd = getCardDate(c);
            return Boolean(cd && cd.slice(5) === inDate.slice(5));
          });
          if (sameMonthDay.length === 1) {
            noMatches = sameMonthDay;
          }
        }
      }
      if (noMatches.length === 1) {
        const target = noMatches[0];
        const td = target.details || {};
        const paxDiff = Boolean(inPax && td.passenger && !passengerListsEqual(inPax, td.passenger));
        return {
          decision: 'auto_merge',
          target,
          candidates: [formatCandidateOption(target)],
          match_reason: usedPartialFallback
            ? 'partial_train_no_unique'
            : (!inDate
                ? (paxDiff ? 'undated_train_no_different_passenger' : 'undated_train_no_unique')
                : (paxDiff ? 'same_train_date_different_passenger' : 'train_no_date_match')),
          multi_passenger: paxDiff
        };
      }
      if (noMatches.length > 1) {
        return {
          decision: 'needs_confirmation',
          target: null,
          candidates: noMatches.map(formatCandidateOption),
          match_reason: 'ambiguous_train_no_candidates',
          multi_passenger: false
        };
      }
      if (!incoming.is_fragment) {
        return { decision: 'create_new', target: null, candidates: [], match_reason: 'new_train', multi_passenger: false };
      }
    }

    if (incoming.is_fragment && trains.length > 0) {
      return {
        decision: 'needs_confirmation',
        target: null,
        candidates: trains.slice(0, 6).map(formatCandidateOption),
        match_reason: 'train_fragment_needs_selection',
        multi_passenger: false
      };
    }
    return { decision: 'create_new', target: null, candidates: [], match_reason: 'no_match', multi_passenger: false };
  }

  // 3. Parcel matching (waybill_no -> pickup_code + station -> courier + tail)
  if (kind === 'parcel') {
    const inWaybill = cleanTextToken(inDetails.waybill_no, 24).toUpperCase();
    const inCode = cleanTextToken(inDetails.pickup_code || (!incoming.is_fragment ? incoming.primary_code : ''), 32).toUpperCase();
    const inStation = cleanTextToken(inDetails.station_name, 64);
    const inCourier = cleanTextToken(inDetails.courier, 20);
    const inTail = cleanTextToken(inDetails.tracking_tail, 8);

    if (inWaybill) {
      const wbMatches = pool.filter(c => {
        const d = c.details || {};
        return String(d.waybill_no || '').toUpperCase() === inWaybill;
      });
      if (wbMatches.length === 1) {
        return {
          decision: 'auto_merge',
          target: wbMatches[0],
          candidates: [formatCandidateOption(wbMatches[0])],
          match_reason: 'parcel_waybill_match',
          multi_passenger: false
        };
      }
    }

    if (inCode && !/^[A-Z]?\d{1,2}[A-Z]?$/.test(inCode)) {
      const normInCode = normalizeCodeKey(inCode);
      const exactCodePool = pool.filter(c => normalizeCodeKey((c.details || {}).pickup_code) === normInCode);
      let codeMatches = exactCodePool.filter(c => {
        const d = c.details || {};
        if (inStation && inStation !== '快递驿站' && d.station_name && d.station_name !== '快递驿站') {
          return fuzzyTextCompatible(inStation, d.station_name);
        }
        return true;
      });
      if (codeMatches.length === 0 && isSpecificPickupCode(normInCode) && exactCodePool.length === 1) {
        codeMatches = exactCodePool;
      }
      if (codeMatches.length === 1) {
        return {
          decision: 'auto_merge',
          target: codeMatches[0],
          candidates: [formatCandidateOption(codeMatches[0])],
          match_reason: 'parcel_pickup_code_match',
          multi_passenger: false
        };
      }
    }

    if (inTail || inCourier) {
      const tailMatches = pool.filter(c => {
        const d = c.details || {};
        if (inCode && d.pickup_code && String(d.pickup_code).toUpperCase() !== inCode) return false;
        if (inWaybill && d.waybill_no && String(d.waybill_no).toUpperCase() !== inWaybill) return false;
        const sameTail = Boolean(inTail && d.tracking_tail && d.tracking_tail === inTail);
        const sameCourier = Boolean(inCourier && d.courier && normalizeTitleKey(d.courier) === normalizeTitleKey(inCourier));
        if (sameTail && (!inCourier || !d.courier || sameCourier)) return true;
        if (sameCourier && !inTail && !d.pickup_code && inCode) return true;
        return false;
      });
      if (tailMatches.length && (!inTail || inTail.length < 4 || tailMatches.length > 1)) {
        return {decision:'needs_confirmation',target:null,candidates:tailMatches.map(formatCandidateOption),match_reason:'weak_parcel_identity',multi_passenger:false};
      }
      if (tailMatches.length === 1) {
        return {
          decision: 'auto_merge',
          target: tailMatches[0],
          candidates: [formatCandidateOption(tailMatches[0])],
          match_reason: 'parcel_courier_tail_match',
          multi_passenger: false
        };
      }
      if (tailMatches.length > 1 && incoming.is_fragment) {
        return {
          decision: 'needs_confirmation',
          target: null,
          candidates: tailMatches.map(formatCandidateOption),
          match_reason: 'parcel_ambiguous_tail',
          multi_passenger: false
        };
      }
    }

    if (incoming.is_fragment && pool.length > 0 && !inCode && !inWaybill) {
      return {
        decision: 'needs_confirmation',
        target: null,
        candidates: pool.slice(0, 6).map(formatCandidateOption),
        match_reason: 'parcel_fragment_needs_selection',
        multi_passenger: false
      };
    }
    return { decision: 'create_new', target: null, candidates: [], match_reason: 'new_parcel', multi_passenger: false };
  }

  // 4. Food pickup matching (order_no -> pickup_code + brand/store -> unique brand missing code)
  if (kind === 'food') {
    const inOrder = cleanTextToken(inDetails.order_no, 32).toUpperCase();
    const inCode = cleanTextToken(inDetails.pickup_code, 24).toUpperCase();
    const inBrand = cleanTextToken(inDetails.brand || (!incoming.is_fragment ? incoming.title : ''), 40);

    if (inOrder) {
      const ordMatches = pool.filter(c => {
        const d = c.details || {};
        if (String(d.order_no || '').toUpperCase() !== inOrder) return false;
        if (inCode && d.pickup_code && normalizeCodeKey(d.pickup_code) !== normalizeCodeKey(inCode)) return false;
        return true;
      });
      if (ordMatches.length === 1) {
        return { decision: 'auto_merge', target: ordMatches[0], candidates: [formatCandidateOption(ordMatches[0])], match_reason: 'food_order_no_match', multi_passenger: false };
      }
    }
    if (inCode) {
      const normInCode = normalizeCodeKey(inCode);
      const codeMatches = pool.filter(c => {
        const d = c.details || {};
        if (normalizeCodeKey(d.pickup_code) !== normInCode) return false;
        if (inBrand && d.brand && !fuzzyTextCompatible(d.brand, inBrand)) {
          return false;
        }
        return true;
      });
      if (codeMatches.length === 1) {
        return { decision: 'auto_merge', target: codeMatches[0], candidates: [formatCandidateOption(codeMatches[0])], match_reason: 'food_pickup_code_match', multi_passenger: false };
      }
    }
    if (inBrand) {
      const brandMatches = pool.filter(c => {
        const d = c.details || {};
        const dBrand = d.brand || c.title || '';
        const sameBrand = fuzzyTextCompatible(dBrand, inBrand);
        if (!sameBrand) return false;
        if (inCode && d.pickup_code && normalizeCodeKey(d.pickup_code) !== normalizeCodeKey(inCode)) return false;
        if (inOrder && d.order_no && String(d.order_no).toUpperCase() !== inOrder) return false;
        return !d.pickup_code || !inCode || normalizeCodeKey(d.pickup_code) === normalizeCodeKey(inCode);
      });
      if (brandMatches.length === 1) {
        return { decision: 'auto_merge', target: brandMatches[0], candidates: [formatCandidateOption(brandMatches[0])], match_reason: 'food_brand_progress_match', multi_passenger: false };
      }
      if (brandMatches.length > 1 && incoming.is_fragment) {
        return { decision: 'needs_confirmation', target: null, candidates: brandMatches.map(formatCandidateOption), match_reason: 'food_ambiguous_brand', multi_passenger: false };
      }
    }
    if (incoming.is_fragment && pool.length > 0 && !inOrder && !inCode) {
      return { decision: 'needs_confirmation', target: null, candidates: pool.slice(0, 6).map(formatCandidateOption), match_reason: 'food_fragment_needs_selection', multi_passenger: false };
    }
    return { decision: 'create_new', target: null, candidates: [], match_reason: 'new_food', multi_passenger: false };
  }

  // 5. Queue matching (restaurant + queue_no -> queue_no + table_type -> unique restaurant)
  if (kind === 'queue') {
    const inRest = cleanTextToken(inDetails.restaurant, 64);
    const inQ = cleanTextToken(inDetails.queue_no, 24).toUpperCase();
    const inType = cleanTextToken(inDetails.table_type, 20);

    if (inQ) {
      const qMatches = pool.filter(c => {
        const d = c.details || {};
        if (String(d.queue_no || '').toUpperCase() !== inQ) return false;
        if (inRest && inRest !== '餐厅排队' && d.restaurant && d.restaurant !== '餐厅排队') {
          return normalizeTitleKey(d.restaurant).includes(normalizeTitleKey(inRest)) || normalizeTitleKey(inRest).includes(normalizeTitleKey(d.restaurant));
        }
        if (inType && d.table_type && d.table_type !== inType) return false;
        return true;
      });
      if (qMatches.length === 1) {
        return { decision: 'auto_merge', target: qMatches[0], candidates: [formatCandidateOption(qMatches[0])], match_reason: 'queue_no_match', multi_passenger: false };
      }
    }
    if (inRest && inRest !== '餐厅排队') {
      const restMatches = pool.filter(c => {
        const d = c.details || {};
        if (!d.restaurant) return false;
        const sameRest = normalizeTitleKey(d.restaurant).includes(normalizeTitleKey(inRest)) || normalizeTitleKey(inRest).includes(normalizeTitleKey(d.restaurant));
        if (!sameRest) return false;
        if (inQ && d.queue_no && String(d.queue_no).toUpperCase() !== inQ) return false;
        return true;
      });
      if (restMatches.length === 1) {
        return { decision: 'auto_merge', target: restMatches[0], candidates: [formatCandidateOption(restMatches[0])], match_reason: 'queue_restaurant_match', multi_passenger: false };
      }
    }
    if (incoming.is_fragment && pool.length > 0) {
      return { decision: 'needs_confirmation', target: null, candidates: pool.slice(0, 6).map(formatCandidateOption), match_reason: 'queue_fragment_needs_selection', multi_passenger: false };
    }
    return { decision: 'create_new', target: null, candidates: [], match_reason: 'new_queue', multi_passenger: false };
  }

  // 6 & 7. Ticket (show vs voucher)
  if (kind === 'ticket') {
    const isVoucher = inDetails.subtype === 'voucher';
    const subPool = pool.filter(c => ((c.details || {}).subtype === 'voucher') === isVoucher);
    const inOrder = cleanTextToken(inDetails.order_no, 32).toUpperCase();
    const inCode = cleanTextToken(inDetails.pickup_code, 32);
    const inName = cleanTextToken(inDetails.event_name, 64);
    const inDate = inHasExplicitDate ? (inDetails.event_date || '') : '';

    if (inOrder) {
      const ordMatches = subPool.filter(c => String((c.details || {}).order_no || '').toUpperCase() === inOrder);
      if (ordMatches.length === 1) {
        return { decision: 'auto_merge', target: ordMatches[0], candidates: [formatCandidateOption(ordMatches[0])], match_reason: 'ticket_order_no_match', multi_passenger: false };
      }
    }
    if (inCode) {
      const normInCode = normalizeCodeKey(inCode);
      const codeMatches = subPool.filter(c => normalizeCodeKey((c.details || {}).pickup_code) === normInCode);
      if (codeMatches.length === 1) {
        return { decision: 'auto_merge', target: codeMatches[0], candidates: [formatCandidateOption(codeMatches[0])], match_reason: 'ticket_pickup_code_match', multi_passenger: false };
      }
    }
    if (inName && !/^(?:电影演出|团购核销券)$/.test(inName)) {
      let nameMatches = subPool.filter(c => {
        const d = c.details || {};
        const existName = d.event_name || c.title || '';
        if (!fuzzyTextCompatible(existName, inName)) return false;
        if (inCode && d.pickup_code && normalizeCodeKey(d.pickup_code) !== normalizeCodeKey(inCode)) return false;
        return true;
      });
      const nameMatchesBeforeDate = nameMatches;
      if (!isVoucher && inDate) {
        nameMatches = nameMatches.filter(c => {
          const cd = getCardDate(c);
          return !cd || cd === inDate;
        });
        const isPartialShow = Boolean(incoming.is_fragment || !inDetails.start_time || !inDetails.venue);
        if (nameMatches.length === 0 && isPartialShow && nameMatchesBeforeDate.length === 1) {
          nameMatches = nameMatchesBeforeDate;
        }
      }
      if (nameMatches.length === 1) {
        return { decision: 'auto_merge', target: nameMatches[0], candidates: [formatCandidateOption(nameMatches[0])], match_reason: isVoucher ? 'voucher_title_match' : 'show_title_match', multi_passenger: false };
      }
      if (nameMatches.length > 1) {
        return { decision: 'needs_confirmation', target: null, candidates: nameMatches.map(formatCandidateOption), match_reason: 'ambiguous_ticket_name', multi_passenger: false };
      }
    }
    if (incoming.is_fragment && subPool.length > 0) {
      return { decision: 'needs_confirmation', target: null, candidates: subPool.slice(0, 6).map(formatCandidateOption), match_reason: 'ticket_fragment_needs_selection', multi_passenger: false };
    }
  }

  return { decision: 'create_new', target: null, candidates: [], match_reason: 'no_match', multi_passenger: false };
}

function mergePassengersArray(oldDetails, newDetails, { primaryPassenger, isMultiPassenger, primaryManualLocked }) {
  const list = [];
  const upsertEntry = (pax) => {
    if (!pax || (!pax.name && !pax.seat && !pax.carriage && !pax.booking_ref)) return;
    const key = normalizePassengerName(pax.name);
    if(!key && list.some(item=>!item.name && item.seat===pax.seat && item.carriage===pax.carriage)) return;
    const idx = list.findIndex(item => (key && normalizePassengerName(item.name) === key)
      || (!key && !item.name && pax.booking_ref && item.booking_ref === pax.booking_ref));
    if (idx >= 0) {
      list[idx] = {
        name: pax.name || list[idx].name || '',
        seat: pax.seat || list[idx].seat || '',
        carriage: pax.carriage || list[idx].carriage || '',
        seat_class: pax.seat_class || list[idx].seat_class || '',
        booking_ref: pax.booking_ref || list[idx].booking_ref || ''
      };
    } else {
      list.push({
        name: pax.name || '',
        seat: pax.seat || '',
        carriage: pax.carriage || '',
        seat_class: pax.seat_class || '',
        booking_ref: pax.booking_ref || ''
      });
    }
  };

  if (Array.isArray(oldDetails.passengers)) {
    for (const p of oldDetails.passengers) upsertEntry(p);
  }
  if (oldDetails.passenger || oldDetails.seat || oldDetails.carriage) {
    upsertEntry({
      name: oldDetails.passenger || '',
      seat: oldDetails.seat || '',
      carriage: oldDetails.carriage || '',
      seat_class: oldDetails.seat_class || '',
      booking_ref: oldDetails.booking_ref || ''
    });
  }
  if (newDetails.passenger || newDetails.seat || newDetails.carriage) {
    if (isMultiPassenger) {
      upsertEntry({
        name: newDetails.passenger || '',
        seat: newDetails.seat || '',
        carriage: newDetails.carriage || '',
        seat_class: newDetails.seat_class || '',
        booking_ref: newDetails.booking_ref || ''
      });
    } else {
      upsertEntry({
        name: newDetails.passenger || primaryPassenger || '',
        seat: (!primaryManualLocked && newDetails.seat) ? newDetails.seat : (oldDetails.seat || newDetails.seat || ''),
        carriage: newDetails.carriage || '',
        seat_class: newDetails.seat_class || '',
        booking_ref: newDetails.booking_ref || ''
      });
    }
  }
  return list;
}

function buildRebuiltFields(kind, d, existing, mergedMeta = {}) {
  if (kind === 'flight') {
    const fromDisp = d.from_airport ? (d.from_terminal && !d.from_airport.endsWith(d.from_terminal) ? `${d.from_airport} ${d.from_terminal}` : d.from_airport) : '';
    const toDisp = d.to_airport ? (d.to_terminal && !d.to_airport.endsWith(d.to_terminal) ? `${d.to_airport} ${d.to_terminal}` : d.to_airport) : '';
    const flightNo = d.flight_no || '';
    const airline = d.airline || '';
    const title = (fromDisp && toDisp && flightNo)
      ? `${airline ? airline + ' ' : ''}${flightNo} · ${fromDisp}→${toDisp}`
      : (existing.title || `${airline ? airline + ' ' : ''}${flightNo}`);
    const paxSummary = Array.isArray(d.passengers) && d.passengers.length > 1
      ? d.passengers.map(p => [p.name, p.seat].filter(Boolean).join(' ')).filter(Boolean).join(' / ')
      : '';
    const subParts = [
      d.event_date_label,
      (d.depart_time && d.arrive_time) ? `${d.depart_time}-${d.arrive_time}` : (d.depart_time ? `${d.depart_time}起飞` : ''),
      d.duration,
      d.boarding_gate ? `登机口 ${d.boarding_gate}` : '',
      d.boarding_time ? `登机 ${d.boarding_time}` : '',
      d.checkin_counter ? `柜台 ${d.checkin_counter}` : '',
      paxSummary ? `座位 ${paxSummary}` : (d.seat ? `座位 ${d.seat}` : ''),
      d.booking_ref ? `预订号 ${d.booking_ref}` : '',
      !paxSummary && d.passenger ? `出行人 ${d.passenger}` : ''
    ].filter(Boolean);
    const primaryCode = d.boarding_gate ? `Gate ${d.boarding_gate}` : (flightNo || existing.primary_code);
    const badgeText = d.boarding_gate ? `登机口 ${d.boarding_gate}` : (d.ticket_status || d.depart_time || existing.badge_text || '航班');
    const dedupeKey = (flightNo && d.event_date) ? `flight:${flightNo}:${d.event_date}` : existing.dedupe_key;
    return { title, subtitle: subParts.join(' · ') || existing.subtitle, primary_code: primaryCode, badge_text: badgeText, dedupe_key: dedupeKey };
  }

  if (kind === 'train') {
    const trainNo = d.train_no || '';
    const title = (d.from_station && d.to_station && trainNo)
      ? `${trainNo} · ${d.from_station}→${d.to_station}`
      : (existing.title || `${trainNo} 次列车`);
    const paxSummary = Array.isArray(d.passengers) && d.passengers.length > 1
      ? d.passengers.map(p => [p.name, `${p.carriage || ''}${p.seat || ''}`].filter(Boolean).join(' ')).filter(Boolean).join(' / ')
      : '';
    const subParts = [
      d.event_date_label,
      (d.depart_time && d.arrive_time) ? `${d.depart_time}-${d.arrive_time}` : (d.depart_time ? `${d.depart_time}发` : ''),
      d.duration,
      d.check_in_gate ? `检票口 ${d.check_in_gate}` : '',
      d.platform_track,
      d.waiting_room,
      paxSummary || (d.carriage && d.seat ? `${d.carriage} ${d.seat}` : (d.carriage || d.seat)),
      d.seat_class,
      !paxSummary && d.passenger ? `乘车人 ${d.passenger}` : ''
    ].filter(Boolean);
    const primaryCode = d.check_in_gate ? `检票 ${d.check_in_gate}` : (trainNo || existing.primary_code);
    const badgeText = d.check_in_gate ? `检票口 ${d.check_in_gate}` : (d.ticket_status || d.depart_time || existing.badge_text || '高铁');
    const dedupeKey = (trainNo && d.event_date) ? `train:${trainNo}:${d.event_date}` : existing.dedupe_key;
    return { title, subtitle: subParts.join(' · ') || existing.subtitle, primary_code: primaryCode, badge_text: badgeText, dedupe_key: dedupeKey };
  }

  if (kind === 'parcel') {
    const station = d.station_name && d.station_name !== '快递驿站' ? d.station_name : '';
    const title = station || (d.courier ? `${d.courier}包裹` : (existing.title || '快递驿站'));
    const subParts = [d.location, d.cabinet_info, d.courier ? `${d.courier}${d.tracking_tail ? `(${d.tracking_tail})` : ''}` : '', !d.pickup_code && d.waybill_no ? `运单 ${d.waybill_no}` : ''].filter(Boolean);
    const primaryCode = d.pickup_code || (d.tracking_tail ? `尾号${d.tracking_tail}` : existing.primary_code);
    const badgeText = d.cabinet_info || d.pickup_status || (d.courier ? `${d.courier}待取` : existing.badge_text);
    const dedupeKey = d.pickup_code ? `parcel:${String(d.pickup_code).toUpperCase()}:${station || d.courier || 'station'}` : existing.dedupe_key;
    return { title, subtitle: subParts.join(' · ') || existing.subtitle, primary_code: primaryCode, badge_text: badgeText, dedupe_key: dedupeKey };
  }

  if (kind === 'food') {
    const title = d.brand || existing.title;
    const isReady = d.food_status === 'ready';
    const subParts = [
      d.estimated_pickup_time ? `预计 ${d.estimated_pickup_time} 可取` : '',
      d.items,
      d.pickup_spot,
      d.cups_ahead !== null && d.cups_ahead !== undefined ? `前方 ${d.cups_ahead} 杯` : '',
      (!d.estimated_pickup_time && d.wait_minutes !== null && d.wait_minutes !== undefined) ? `约 ${d.wait_minutes} 分钟` : ''
    ].filter(Boolean);
    const badgeText = isReady
      ? (d.status_text || '请取餐')
      : (d.estimated_pickup_time ? `${d.estimated_pickup_time}可取` : (d.cups_ahead !== null && d.cups_ahead !== undefined ? `前方 ${d.cups_ahead} 杯` : (d.status_text || '制作中')));
    const primaryCode = d.pickup_code || existing.primary_code || badgeText;
    const urgent = isReady || (d.cups_ahead !== null && d.cups_ahead !== undefined && Number(d.cups_ahead) <= 2);
    const brandRoot = String(d.brand || title || '').replace(/\(.*\)/, '').trim();
    const dedupeKey = (brandRoot && (d.pickup_code || d.order_no)) ? `food:${brandRoot}:${d.pickup_code || d.order_no}` : existing.dedupe_key;
    return { title, subtitle: subParts.join(' · ') || existing.subtitle, primary_code: primaryCode, badge_text: badgeText, urgent, dedupe_key: dedupeKey };
  }

  if (kind === 'queue') {
    const title = (d.restaurant && d.restaurant !== '餐厅排队') ? d.restaurant : existing.title;
    const badgeText = d.queue_status === 'calling'
      ? '请就餐'
      : (d.queue_status === 'passed'
        ? '已过号'
        : (d.tables_ahead !== null && d.tables_ahead !== undefined ? `前方 ${d.tables_ahead} 桌` : (d.queue_status === 'unknown' ? '状态待核对' : '排队中')));
    const subParts = [
      d.table_type,
      d.tables_ahead !== null && d.tables_ahead !== undefined ? `前方 ${d.tables_ahead} 桌` : '',
      d.current_calling_no ? `当前叫号 ${d.current_calling_no}` : '',
      d.wait_minutes !== null && d.wait_minutes !== undefined ? `约 ${d.wait_minutes} 分钟` : '',
      d.location
    ].filter(Boolean);
    const primaryCode = d.queue_no || existing.primary_code || badgeText;
    const urgent = d.queue_status === 'calling' || (d.tables_ahead !== null && d.tables_ahead !== undefined && Number(d.tables_ahead) <= 3);
    const dedupeKey = (title && d.queue_no) ? `queue:${title}:${d.queue_no}` : existing.dedupe_key;
    return { title, subtitle: subParts.join(' · ') || existing.subtitle, primary_code: primaryCode, badge_text: badgeText, urgent, dedupe_key: dedupeKey };
  }

  if (kind === 'ticket') {
    if (d.subtype === 'voucher') {
      const title = d.event_name || existing.title;
      const subParts = [
        d.venue && d.venue !== title ? d.venue : '',
        d.valid_until ? `有效期至 ${d.valid_until}` : '有效期内可用',
        d.usage_rules,
        d.platform
      ].filter(Boolean);
      const primaryCode = d.pickup_code || (existing.primary_code !== '待核销' ? existing.primary_code : '待核销');
      const badgeText = d.voucher_status || (d.valid_until ? `至 ${d.valid_until.slice(5)}` : existing.badge_text || '待核销');
      const dedupeKey = (d.pickup_code || title) ? `voucher:${d.pickup_code || title}:${d.valid_until || 'open'}` : existing.dedupe_key;
      return { title, subtitle: subParts.join(' · ') || existing.subtitle, primary_code: primaryCode, badge_text: badgeText, dedupe_key: dedupeKey };
    }
    const title = d.event_name || d.venue || existing.title;
    const seatLabel = Array.isArray(d.seats) && d.seats.length ? d.seats.join(' ') : (d.seat || '');
    const subParts = [d.venue, d.hall, seatLabel, d.start_time ? `${d.start_time}开场` : '', d.entry_status].filter(Boolean);
    const primaryCode = d.pickup_code || seatLabel || d.start_time || existing.primary_code;
    const badgeText = d.entry_status || d.hall || seatLabel || existing.badge_text;
    const dedupeKey = (d.pickup_code || title) ? `ticket:${d.pickup_code || title}:${d.event_date || ''}:${d.start_time || ''}` : existing.dedupe_key;
    return { title, subtitle: subParts.join(' · ') || existing.subtitle, primary_code: primaryCode, badge_text: badgeText, dedupe_key: dedupeKey };
  }

  if(kind==='medicine') {
    return {title:existing.title,subtitle:[d.dosage,d.timing_note,d.schedule_time].filter(Boolean).join(' · '),
      primary_code:d.dosage || existing.primary_code,badge_text:d.timing_note || existing.badge_text,
      dedupe_key:existing.dedupe_key};
  }
  return {
    title: mergedMeta.title || existing.title,
    subtitle: mergedMeta.subtitle || existing.subtitle,
    primary_code: mergedMeta.primary_code || existing.primary_code,
    badge_text: mergedMeta.badge_text || existing.badge_text,
    dedupe_key: existing.dedupe_key
  };
}

function mergeCardState(existing, incoming, options = {}) {
  const kind = existing.kind;
  const oldDetails = (options.sanitize ? options.sanitize(kind, existing.details) : existing.details) || {};
  const inDetailsRaw = (incoming.details && typeof incoming.details === 'object') ? incoming.details : {};
  const newClean = (options.sanitize ? options.sanitize(kind, inDetailsRaw) : inDetailsRaw) || {};

  const manualFields = new Set(Array.isArray(oldDetails._manual_fields) ? oldDetails._manual_fields : []);
  const oldRank = getStatusRank(kind, oldDetails);
  const newRank = getStatusRank(kind, newClean);
  const isStale = Boolean(oldRank > 0 && newRank > 0 && newRank < oldRank);
  const isMultiPassenger = Boolean(options.multi_passenger);
  const existingHasFullItinerary = kind === 'flight'
    ? Boolean(oldDetails.from_airport && oldDetails.to_airport && oldDetails.depart_time)
    : (kind === 'train' ? Boolean(oldDetails.from_station && oldDetails.to_station && oldDetails.depart_time) : false);
  const incomingIsPartialTrip = (kind === 'flight' || kind === 'train') && isPartialTrip({ kind, is_fragment: incoming.is_fragment, details: newClean });
  const protectExistingItinerary = existingHasFullItinerary && incomingIsPartialTrip;
  const protectedCoreKeys = new Set([
    'from_airport', 'to_airport', 'from_terminal', 'to_terminal',
    'from_station', 'to_station', 'depart_time', 'arrive_time',
    'duration', 'event_date', 'event_date_label'
  ]);

  const merged = { ...oldDetails };
  const updatedFields = [];

  for (const [k, v] of Object.entries(newClean)) {
    if (k === '_manual_fields' || k === 'passengers' || k === 'has_explicit_date') continue;
    if (v === '' || v === null || v === undefined) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (manualFields.has(k)) continue;
    if (protectExistingItinerary && protectedCoreKeys.has(k) && merged[k] !== undefined && merged[k] !== null && merged[k] !== '') {
      continue;
    }
    // Preserve more specific non-empty strings (e.g. keep "上海浦东" over "上海", "菜鸟驿站(南门3号店)" over "菜鸟驿站", "国金中心B1店" over "国金中心店")
    if (['from_airport', 'to_airport', 'from_station', 'to_station', 'station_name', 'location', 'store_name', 'venue', 'event_name', 'items'].includes(k)
      && typeof merged[k] === 'string' && merged[k] && typeof v === 'string') {
      const curStr = merged[k].trim();
      const newStr = v.trim();
      const curRoot = normalizeTitleKey(curStr.replace(/(?:分?店|站|国际机场|机场)$/g, ''));
      const newRoot = normalizeTitleKey(newStr.replace(/(?:分?店|站|国际机场|机场)$/g, ''));
      if ((curStr.includes(newStr) || (newRoot && curRoot.includes(newRoot))) && curStr.length > newStr.length) {
        continue;
      }
      if (['from_airport', 'to_airport', 'from_station', 'to_station'].includes(k)
        && canonicalAirportCity(curStr) && canonicalAirportCity(curStr) === canonicalAirportCity(newStr) && curStr.length > newStr.length) {
        continue;
      }
    }
    if (kind==='ticket' && k==='seat' && oldDetails.seats?.length && newClean.seats?.length) continue;

    if (isMultiPassenger && (k === 'passenger' || k === 'seat' || k === 'carriage' || k === 'seat_class' || k === 'booking_ref')) {
      continue;
    }

    if (k === 'seats' && Array.isArray(v)) {
      if (isStale) continue;
      const prevSeats = Array.isArray(merged.seats) ? merged.seats : [];
      const union = [...new Set([...prevSeats, ...v])];
      if (union.length > prevSeats.length) updatedFields.push('seats');
      merged.seats = union;
      if (union.length > 0 && !manualFields.has('seat')) {
        merged.seat = union.join(' ');
      }
      continue;
    }

    const statusKeys = new Set(['ticket_status', 'pickup_status', 'food_status', 'status_text', 'queue_status', 'entry_status', 'voucher_status']);
    if (kind==='medicine' && k==='dosage' && v==='1次' && oldDetails.dosage) continue;
    if (isStale) {
      if (statusKeys.has(k)) continue;
      if (merged[k] !== undefined && merged[k] !== null && merged[k] !== '') continue;
    }

    // Do not downgrade flight/train explicit date from undated screenshots
    if ((kind === 'flight' || kind === 'train' || (kind === 'ticket' && merged.subtype !== 'voucher'))
      && (k === 'event_date' || k === 'event_date_label')
      && (incoming.has_explicit_date === false || incoming.is_fragment)) {
      if (merged[k]) continue;
    }

    // Avoid overwriting generic default restaurant/station names
    if (k === 'station_name' && v === '快递驿站' && merged.station_name && merged.station_name !== '快递驿站') continue;
    if (k === 'restaurant' && v === '餐厅排队' && merged.restaurant && merged.restaurant !== '餐厅排队') continue;
    if (k === 'event_name' && (v === '电影演出' || v === '团购核销券') && merged.event_name) continue;

    if (merged[k] !== v) updatedFields.push(k);
    merged[k] = v;
  }

  if (kind === 'flight' || kind === 'train') {
    const passengerDetails = isStale ? {} : {...newClean};
    for (const key of manualFields) if (!isMultiPassenger) delete passengerDetails[key];
    const paxList = mergePassengersArray(oldDetails, passengerDetails, {
      primaryPassenger: merged.passenger || oldDetails.passenger || '',
      isMultiPassenger,
      primaryManualLocked: manualFields.has('seat')
    });
    if (paxList.length > 0) {
      merged.passengers = paxList;
      if (isMultiPassenger && paxList.length > 1) updatedFields.push('passengers');
    }
  }

  if (manualFields.size > 0) merged._manual_fields = [...manualFields];
  const finalDetails = options.sanitize ? options.sanitize(kind, merged) : merged;

  const canReplaceDateTime = Boolean(kind!=='medicine' && !isStale && !protectExistingItinerary && incoming.has_explicit_date !== false && !incoming.is_fragment);
  const eventTime = existing.event_time
    ? (canReplaceDateTime && incoming.event_time ? incoming.event_time : existing.event_time)
    : (incoming.has_explicit_date !== false ? incoming.event_time : null);
  const endTime = existing.end_time
    ? (canReplaceDateTime && incoming.end_time ? incoming.end_time : existing.end_time)
    : (incoming.has_explicit_date !== false ? incoming.end_time : null);
  const expiresAt = (kind!=='medicine' && !isStale && !protectExistingItinerary && !incoming.is_fragment && incoming.has_explicit_date !== false && incoming.expires_at)
    ? incoming.expires_at
    : existing.expires_at;

  const rebuilt = buildRebuiltFields(kind, finalDetails, existing, incoming);
  if (manualFields.has('title')) rebuilt.title = existing.title;
  if (manualFields.has('subtitle')) rebuilt.subtitle = existing.subtitle;
  if (manualFields.has('primary_code')) rebuilt.primary_code = existing.primary_code;
  if (manualFields.has('badge_text')) rebuilt.badge_text = existing.badge_text;

  return {
    title: cleanTextToken(rebuilt.title || existing.title, 64),
    subtitle: cleanTextToken(rebuilt.subtitle || existing.subtitle, 120),
    primary_code: cleanTextToken(rebuilt.primary_code || existing.primary_code, 32),
    badge_text: cleanTextToken(isStale ? existing.badge_text : (rebuilt.badge_text || existing.badge_text), 32),
    urgent: isStale ? Boolean(existing.urgent) : (rebuilt.urgent != null ? Boolean(rebuilt.urgent) : Boolean(incoming.urgent || existing.urgent)),
    event_time: eventTime || null,
    end_time: endTime || null,
    expires_at: expiresAt || null,
    source_app: existing.source_app || incoming.source_app || '',
    details: finalDetails,
    dedupe_key: rebuilt.dedupe_key || existing.dedupe_key || '',
    is_stale: isStale,
    updated_fields: [...new Set(updatedFields)]
  };
}

module.exports = {
  hasExplicitDateInText,
  normalizePassengerName,
  parseSupplementalFragment,
  matchActiveCard,
  mergeCardState,
  buildRebuiltFields,
  formatCandidateOption,
  getStatusRank
};
