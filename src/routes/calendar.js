const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const LunarCalendar = require('../services/lunar');

const getPublicUrl = () => String(process.env.ATOM_PUBLIC_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');
const getIcsDomain = () => {
    if (process.env.ATOM_ICS_DOMAIN) return String(process.env.ATOM_ICS_DOMAIN).trim();
    try { return new URL(getPublicUrl()).hostname || 'atom-workbench.local'; } catch { return 'atom-workbench.local'; }
};

// ---- iCalendar (.ics) Feed for iPhone / Mac Native Calendar ---- //
router.get('/calendar.ics', (req, res) => {
    const filterCat = typeof req.query.category === 'string'
        ? req.query.category.trim().replace(/[\r\n]/g, '').slice(0, 40)
        : '';

    // Older databases use `list`; databases created after the route split use `category`.
    db.all('PRAGMA table_info(planner_tasks)', [], (schemaErr, columns) => {
        if (schemaErr) return res.status(500).send('Database error');
        const names = new Set((columns || []).map(column => column.name));
        if (!names.has('list') && !names.has('category')) {
            return res.status(500).send('Planner category column is missing');
        }
        const categorySql = names.has('list') && names.has('category')
            ? "COALESCE(NULLIF(category, ''), NULLIF(list, ''), '生活')"
            : names.has('category')
                ? "COALESCE(NULLIF(category, ''), '生活')"
                : "COALESCE(NULLIF(list, ''), '生活')";
        const hasDeletedAt = names.has('deleted_at');
        // 永久一直保留所有已完成事项与历史待办，不设任何天数过期截断，标题照样带 ✅
        const whereClause = hasDeletedAt ? "WHERE (deleted_at IS NULL OR deleted_at = '')" : "";
        let taskSql = `SELECT *, ${categorySql} AS calendar_category FROM planner_tasks ${whereClause}`;
        const params = [];
        if (filterCat) {
            taskSql += hasDeletedAt ? ` AND ${categorySql} = ?` : ` WHERE ${categorySql} = ?`;
            params.push(filterCat);
        }
        taskSql += " ORDER BY date ASC, COALESCE(NULLIF(start_time, ''), time) ASC";

        db.all(taskSql, params, (err, rows) => {
        if (err) return res.status(500).send('Database error');

        const needAnniv = !filterCat || filterCat === '纪念日' || filterCat === '生日';
        const annivSql = filterCat === '生日'
            ? `SELECT * FROM anniversaries WHERE type = 'birthday'`
            : needAnniv ? `SELECT * FROM anniversaries` : `SELECT * FROM anniversaries WHERE 1=0`;

        db.all(annivSql, [], (errAnniv, annivRows) => {
            if (errAnniv) return res.status(500).send('Database error');
            const publicUrl = getPublicUrl();
            const icsDomain = getIcsDomain();
            const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
            const yearNow = new Date().getFullYear();
            const calName = filterCat ? `日常集 · ${filterCat}` : '日常集 · 全量日程与待办';

            let ics = [
                'BEGIN:VCALENDAR',
                'VERSION:2.0',
                'PRODID:-//Atom Workbench//Daily Atlas//CN',
                'CALSCALE:GREGORIAN',
                'METHOD:PUBLISH',
                `X-WR-CALNAME:${calName}`,
                'X-WR-TIMEZONE:Asia/Shanghai',
                'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
                'X-PUBLISHED-TTL:PT15M',
                'BEGIN:VTIMEZONE',
                'TZID:Asia/Shanghai',
                'X-LIC-LOCATION:Asia/Shanghai',
                'BEGIN:STANDARD',
                'TZOFFSETFROM:+0800',
                'TZOFFSETTO:+0800',
                'TZNAME:CST',
                'DTSTART:19700101T000000',
                'END:STANDARD',
                'END:VTIMEZONE'
            ];

            const categoryIcons = {
                '学习': '📚',
                '生活': '🌿',
                '工作': '💼',
                '家庭': '🏠',
                '运动': '🏃',
                '个人': '🎯'
            };

            (rows || []).forEach(task => {
                if (!task.date) return;
                const dateClean = task.date.replace(/-/g, '');
                
                // 智能提取开始时间、结束时间与持续时长
                let startTime = (task.start_time || '').trim();
                let endTime = (task.end_time || '').trim();
                let duration = task.duration ? parseInt(task.duration, 10) : null;
                const rawTime = String(task.time || '').trim();

                if (!startTime && rawTime) {
                    const rangeMatch = rawTime.match(/(\d{1,2})[:：.](\d{2})\s*[-~至到]\s*(\d{1,2})[:：.](\d{2})/);
                    if (rangeMatch) {
                        startTime = `${rangeMatch[1].padStart(2, '0')}:${rangeMatch[2]}`;
                        endTime = `${rangeMatch[3].padStart(2, '0')}:${rangeMatch[4]}`;
                    } else {
                        const singleMatch = rawTime.match(/(\d{1,2})[:：.](\d{2})/);
                        if (singleMatch) {
                            startTime = `${singleMatch[1].padStart(2, '0')}:${singleMatch[2]}`;
                        }
                    }
                } else if (startTime) {
                    const sMatch = startTime.match(/(\d{1,2})[:：.](\d{2})/);
                    if (sMatch) startTime = `${sMatch[1].padStart(2, '0')}:${sMatch[2]}`;
                }

                if (endTime) {
                    const eMatch = endTime.match(/(\d{1,2})[:：.](\d{2})/);
                    if (eMatch) endTime = `${eMatch[1].padStart(2, '0')}:${eMatch[2]}`;
                }

                // 若有开始时间与时长，但无结束时间，自动计算结束时间
                if (startTime && duration && !endTime) {
                    const [sh, sm] = startTime.split(':').map(Number);
                    const totalMins = sh * 60 + sm + duration;
                    const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
                    const em = String(totalMins % 60).padStart(2, '0');
                    endTime = `${eh}:${em}`;
                }

                // 若有开始与结束时间，但无时长，自动计算时长
                if (startTime && endTime && !duration) {
                    const [sh, sm] = startTime.split(':').map(Number);
                    const [eh, em] = endTime.split(':').map(Number);
                    const diff = (eh * 60 + em) - (sh * 60 + sm);
                    if (diff > 0) duration = diff;
                }

                const cat = task.calendar_category || '生活';
                const catIcon = categoryIcons[cat] || '📌';
                const isCompleted = task.done === 1 || task.done === true || task.done === '1' || task.status === 'done';
                const isSkipped = !isCompleted && task.status === 'skipped';
                const skipReason = String(task.skip_reason || '').trim();
                const skipType = String(task.skip_type || '').trim();
                let rawTitle = task.title || '日程待办';
                const isPostponed = isSkipped && (skipReason.includes('顺延') || skipReason.includes('改期') || skipReason.includes('延后') || skipReason.includes('明天') || rawTitle.includes('顺延'));
                const todayIso = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
                const isOverdue = !isCompleted && !isSkipped && task.date < todayIso;
                
                // 如果标题里还没有前置分类标签或 emoji，自动补上生动的分类标识
                let decoratedTitle = rawTitle;
                if (!rawTitle.startsWith('[') && !rawTitle.startsWith('【') && !rawTitle.startsWith('📚') && !rawTitle.startsWith('🌿') && !rawTitle.startsWith('💼')) {
                    decoratedTitle = `${catIcon} [${cat}] ${rawTitle}`;
                }
                if (isCompleted) {
                    if (!decoratedTitle.startsWith('✅')) {
                        decoratedTitle = `✅ [已完成] ${decoratedTitle}`;
                    }
                } else if (isPostponed) {
                    const postBadge = skipReason ? `顺延·${skipReason}` : '顺延次日';
                    decoratedTitle = `⏩ [${postBadge}] ${decoratedTitle}`;
                } else if (isSkipped) {
                    const skipIcon = skipType === 'subjective' ? '🥀' : '🍃';
                    const defaultReason = skipType === 'subjective' ? '主观拖延' : '客观受限';
                    const reasonBadge = skipReason ? `未达成·${skipReason}` : `未达成·${defaultReason}`;
                    decoratedTitle = `${skipIcon} [${reasonBadge}] ${decoratedTitle}`;
                } else if (isOverdue) {
                    decoratedTitle = `⚠️ [待复盘] ${decoratedTitle}`;
                } else {
                    decoratedTitle = `⏳ ${decoratedTitle}`;
                }

                const cleanTitle = decoratedTitle.replace(/[\r\n]/g, ' ').replace(/,/g, '\\,');
                const cleanNote = (task.note || task.detail || '').replace(/[\r\n]/g, '\\n').replace(/,/g, '\\,');
                const uid = `task-${task.id || Date.now()}@${icsDomain}`;

                ics.push('BEGIN:VEVENT');
                ics.push(`UID:${uid}`);
                ics.push(`DTSTAMP:${nowStamp}`);
                if (startTime) {
                    const [sh, sm] = startTime.split(':');
                    const dtStart = `${dateClean}T${sh}${sm}00`;
                    ics.push(`DTSTART;TZID=Asia/Shanghai:${dtStart}`);

                    if (endTime) {
                        const [eh, em] = endTime.split(':');
                        let endDateClean = dateClean;
                        if (endTime < startTime) {
                            const dObj = new Date(task.date + 'T00:00:00');
                            dObj.setDate(dObj.getDate() + 1);
                            const ny = dObj.getFullYear();
                            const nm = String(dObj.getMonth() + 1).padStart(2, '0');
                            const nd = String(dObj.getDate()).padStart(2, '0');
                            endDateClean = `${ny}${nm}${nd}`;
                        }
                        const dtEnd = `${endDateClean}T${eh}${em}00`;
                        ics.push(`DTEND;TZID=Asia/Shanghai:${dtEnd}`);
                    } else if (duration) {
                        const durH = Math.floor(duration / 60);
                        const durM = duration % 60;
                        let durStr = 'PT';
                        if (durH > 0) durStr += `${durH}H`;
                        if (durM > 0 || durH === 0) durStr += `${durM}M`;
                        ics.push(`DURATION:${durStr}`);
                    } else {
                        ics.push('DURATION:PT1H');
                    }
                } else {
                    ics.push(`DTSTART;VALUE=DATE:${dateClean}`);
                }
                ics.push(`SUMMARY:${cleanTitle}`);
                ics.push(`CATEGORIES:${cat}`);
                // RFC 5545 VEVENT legal status: CONFIRMED or TENTATIVE (never COMPLETED, which hides VEVENT in iOS Calendar)
                ics.push(isSkipped ? 'STATUS:TENTATIVE' : 'STATUS:CONFIRMED');
                
                const statusLine = isCompleted
                    ? '状态: ✅ 已完成打卡'
                    : isSkipped
                        ? `状态: ${skipType === 'subjective' ? '🥀 未能坚持' : '🍃 客观受阻'} (${skipReason || '今日翻篇'})`
                        : (isOverdue ? '状态: ⚠️ 已逾期 (点击工作台可一键归因翻篇)' : '状态: ⏳ 待完成');
                let descText = statusLine + (cleanNote ? `\\n备注: ${cleanNote}` : '');
                if (startTime) {
                    let timeDisplay = startTime;
                    if (endTime) timeDisplay += ` - ${endTime}`;
                    if (duration) {
                        const h = Math.floor(duration / 60);
                        const m = duration % 60;
                        const durHuman = (h > 0 ? `${h}小时` : '') + (m > 0 ? `${m}分钟` : '');
                        timeDisplay += ` (持续 ${durHuman || duration + '分钟'})`;
                    }
                    descText = `时间: ${timeDisplay}\\n${descText}`;
                }
                if (descText) ics.push(`DESCRIPTION:${descText}`);
                ics.push(`URL:${publicUrl}`);

                // 15-minute advance alarm for iPhone (only if reminder is on and task is still pending)
                const shouldRemind = !isCompleted && !isSkipped && (task.remind === 1 || task.remind === true || task.remind === '1');
                if (shouldRemind) {
                    ics.push('BEGIN:VALARM');
                    ics.push('TRIGGER:-PT15M');
                    ics.push('ACTION:DISPLAY');
                    ics.push(`DESCRIPTION:提前15分钟提醒: ${cleanTitle}`);
                    ics.push('END:VALARM');
                }

                ics.push('END:VEVENT');
            });

            // Anniversaries & Birthdays (支持公历按年重复与农历精准多年度公历映射)
            (annivRows || []).forEach(item => {
                const emoji = item.type === 'birthday' ? '🎂' : (item.type === 'anniversary' ? '💍' : '🎈');
                const note = (item.blessing || '').replace(/[\r\n]/g, '\\n').replace(/,/g, '\\,');
                const configuredDays = Number(item.remind_days);
                const remindDays = Number.isFinite(configuredDays) && configuredDays > 0
                    ? Math.min(Math.floor(configuredDays), 30) : 0;
                const trigger = remindDays === 0 ? 'PT9H'
                    : remindDays === 1 ? '-PT15H' : `-P${remindDays - 1}DT15H`;

                if (item.is_lunar) {
                    const parsed = LunarCalendar.parseAnnivDate(item);
                    if (!parsed.month || !parsed.day) return;
                    // 为今年、明年、后年分别生成独立对应的阳历事件
                    for (let y = yearNow - 1; y <= yearNow + 2; y++) {
                        const solar = LunarCalendar.lunarToSolar(y, parsed.month, parsed.day, parsed.isLeap);
                        if (!solar) continue;
                        const dtStart = `${solar.year}${String(solar.month).padStart(2, '0')}${String(solar.day).padStart(2, '0')}`;
                        let ageLabel = '';
                        if (parsed.year && solar.year >= parsed.year) {
                            const age = solar.year - parsed.year;
                            ageLabel = item.type === 'birthday' ? ` (${age}岁)` : ` (${age}周年)`;
                        }
                        const title = `${emoji} ${item.title || item.name || '重要纪念日'}${ageLabel} [农历]`;
                        const uid = `anniv-lunar-${item.id || 'unknown'}-${solar.year}@${icsDomain}`;

                        ics.push('BEGIN:VEVENT');
                        ics.push(`UID:${uid}`);
                        ics.push(`DTSTAMP:${nowStamp}`);
                        ics.push(`DTSTART;VALUE=DATE:${dtStart}`);
                        ics.push(`SUMMARY:${title}`);
                        ics.push(`CATEGORIES:${item.type === 'birthday' ? '生日' : '纪念日'}`);
                        if (note) ics.push(`DESCRIPTION:${note}`);
                        ics.push(`URL:${publicUrl}`);
                        ics.push('BEGIN:VALARM');
                        ics.push(`TRIGGER;RELATED=START:${trigger}`);
                        ics.push('ACTION:DISPLAY');
                        ics.push(`DESCRIPTION:${title}`);
                        ics.push('END:VALARM');
                        ics.push('END:VEVENT');
                    }
                    return;
                }

                // 公历纪念日
                if (!item.date) return;
                const dateParts = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(item.date);
                if (!dateParts) return;
                const startYear = Number(dateParts[1] || yearNow);
                const month = Number(dateParts[2]);
                const day = Number(dateParts[3]);
                const validDate = new Date(Date.UTC(startYear, month - 1, day));
                if (validDate.getUTCFullYear() !== startYear || validDate.getUTCMonth() !== month - 1 || validDate.getUTCDate() !== day) return;
                const dtStart = `${startYear}${dateParts[2]}${dateParts[3]}`;
                const title = `${emoji} ${item.title || item.name || '重要纪念日'}`;
                const uid = `anniv-${item.id || 'unknown'}@${icsDomain}`;

                ics.push('BEGIN:VEVENT');
                ics.push(`UID:${uid}`);
                ics.push(`DTSTAMP:${nowStamp}`);
                ics.push(`DTSTART;VALUE=DATE:${dtStart}`);
                ics.push('RRULE:FREQ=YEARLY');
                ics.push(`SUMMARY:${title}`);
                ics.push(`CATEGORIES:${item.type === 'birthday' ? '生日' : '纪念日'}`);
                if (note) ics.push(`DESCRIPTION:${note}`);
                ics.push(`URL:${publicUrl}`);
                ics.push('BEGIN:VALARM');
                ics.push(`TRIGGER;RELATED=START:${trigger}`);
                ics.push('ACTION:DISPLAY');
                ics.push(`DESCRIPTION:${title}`);
                ics.push('END:VALARM');
                ics.push('END:VEVENT');
            });

            ics.push('END:VCALENDAR');

            res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
            if (req.query.download === '1') {
                res.setHeader('Content-Disposition', `attachment; filename="atom_planner_${filterCat ? 'category' : 'all'}.ics"`);
            }
            res.send(ics.join('\r\n'));
        });
        });
    });
});

module.exports = router;
