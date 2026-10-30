const cron = require('node-cron');
const { sendPushNotification } = require('./notifier');
const LunarCalendar = require('./lunar');

function initScheduler(db) {
    // 1. Cron Job - Check Planner Tasks every minute (15 min advance & due alert)
    cron.schedule('* * * * *', () => {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        
        const todayStr = `${year}-${month}-${day}`;
        // Look ahead 15 mins (correctly compute future date to cross midnight)
        const future = new Date(now.getTime() + 15 * 60000);
        const fYear = future.getFullYear();
        const fMonth = String(future.getMonth() + 1).padStart(2, '0');
        const fDay = String(future.getDate()).padStart(2, '0');
        const futDateStr = `${fYear}-${fMonth}-${fDay}`;
        const futHours = String(future.getHours()).padStart(2, '0');
        const futMins = String(future.getMinutes()).padStart(2, '0');
        
        const timeStr15 = `${futHours}:${futMins}`;
        const timeStrNow = `${hours}:${minutes}`;

        db.all(`SELECT * FROM planner_tasks WHERE done = 0 AND (remind = 1 OR remind = '1') AND (
            (date = ? AND (COALESCE(NULLIF(start_time, ''), time) = ? OR time LIKE ?)) OR
            (date = ? AND (COALESCE(NULLIF(start_time, ''), time) = ? OR time LIKE ?))
        )`, 
        [todayStr, timeStrNow, `${timeStrNow}%`, futDateStr, timeStr15, `${timeStr15}%`], (err, rows) => {
            if (err || !rows) return;
            rows.forEach(task => {
                const sTime = task.start_time || (task.time ? task.time.slice(0, 5) : '');
                const is15Min = (task.date === futDateStr && sTime === timeStr15);
                const timeSpan = task.start_time && task.end_time ? `${task.start_time}-${task.end_time}` : (task.time || sTime);
                const detailNote = task.detail || task.note ? ` · ${task.detail || task.note}` : '';
                const bodyText = is15Min ? `${timeSpan} (15分钟后)${detailNote}` : `${timeSpan} (时间到了)${detailNote}`;
                sendPushNotification(task.title, bodyText, 'https://your-atom-server.example.com');
            });
        });
    });

    // 2. Cron Job - Morning Daily Briefing at 09:00
    cron.schedule('0 9 * * *', () => {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayStr = `${year}-${month}-${day}`;
        const todayMMDD = `${month}-${day}`;

        // 检查今日待办
        db.all(`SELECT * FROM planner_tasks WHERE done = 0 AND date = ? ORDER BY time ASC`, [todayStr], (err, rows) => {
            if (!err && rows && rows.length > 0) {
                const taskList = rows.map(r => `• ${r.time ? r.time + ' ' : ''}${r.title}`).join('\n');
                sendPushNotification(`☀️ 今日日程安排 (${rows.length}项)`, `今日安排:\n${taskList}`, 'https://your-atom-server.example.com');
            }
        });

        // 检查家人生日与纪念日（公历与农历精准提醒）
        db.all(`SELECT * FROM anniversaries`, [], (err, rows) => {
            if (err || !rows || rows.length === 0) return;
            rows.forEach(item => {
                const typeEmoji = item.type === 'birthday' ? '🎂' : (item.type === 'anniversary' ? '💍' : '🎈');
                const occ = LunarCalendar.getNextOccurrence(item, todayStr);
                if (!occ) return;

                const note = item.blessing ? `\n祝福备忘：${item.blessing}` : '';
                const ageText = occ.countLabel ? ` (${occ.countLabel})` : '';

                // 当天到达
                if (occ.diffDays === 0) {
                    sendPushNotification(`${typeEmoji} 今天是【${item.title}】${ageText}！`, `${occ.dateDescription}，记得及时送上温馨祝福哦～${note}`, 'https://your-atom-server.example.com');
                } else if (item.remind_days && item.remind_days > 0 && occ.diffDays === item.remind_days) {
                    // 提前到达
                    sendPushNotification(`💌 纪念日提醒：还有 ${occ.diffDays} 天就是【${item.title}】${ageText}`, `${occ.dateDescription}，提前准备心意与祝福吧～${note}`, 'https://your-atom-server.example.com');
                }
            });
        });
    });

    // 3. Cron Job - Daily Evening Habit Reminder at 20:00
    cron.schedule('0 20 * * *', () => {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayStr = `${year}-${month}-${day}`;
        
        db.all(`SELECT h.name FROM habits h LEFT JOIN habit_logs l ON h.id = l.habit_id AND l.date = ? WHERE l.done IS NULL OR l.done = 0`, 
        [todayStr], (err, rows) => {
            if (err || !rows || rows.length === 0) return;
            const missing = rows.map(r => r.name).join(', ');
            sendPushNotification(`阿童木工作台: 习惯打卡提醒`, `今天还有 ${rows.length} 个习惯待完成: ${missing}`, 'https://your-atom-server.example.com');
        });
    });

    // 4. Cron Job - Periodic Email Bill Sync (Every 2 hours)
    cron.schedule('0 */2 * * *', async () => {
        try {
            const finance = require('./finance-store');
            const config = await finance.email.getConfig();
            if (config.enabled && config.has_password) {
                console.log('[Scheduler] Running scheduled email bill check...');
                const res = await finance.email.syncEmails();
                console.log('[Scheduler] Email bill check completed:', res.message);
            }
        } catch (e) {
            console.warn('[Scheduler] Email bill check error:', e.message);
        }
    });

    console.log('Task schedulers initialized (1-min alerts, 09:00 briefing, 20:00 habits, 2h email bill sync).');
}

module.exports = {
    initScheduler
};
