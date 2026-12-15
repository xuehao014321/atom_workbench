const http = require('http');
const https = require('https');
const { db } = require('../config/db');

const getPublicUrl = () => String(process.env.ATOM_PUBLIC_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');

// Push Notification Executor (Supports PushPlus微信、Server酱微信、Bark iOS、自定义Webhook)
function executePush(webhook, title, body, targetUrl) {
    return new Promise((resolve) => {
        try {
            let finalUrl = (webhook || '').trim();
            if (!finalUrl) return resolve({ success: false, error: 'Webhook URL 为空' });

            const clickUrl = targetUrl || getPublicUrl();

            // 1. PushPlus (微信公众号免费推送)
            if (finalUrl.includes('pushplus.plus') || /^[a-f0-9]{32}$/i.test(finalUrl)) {
                let token = finalUrl;
                if (finalUrl.includes('token=')) {
                    const m = finalUrl.match(/token=([a-zA-Z0-9]+)/);
                    if (m) token = m[1];
                }
                const postData = JSON.stringify({
                    token: token,
                    title: title,
                    content: `<p style="font-size:16px; font-weight:bold;">${title}</p><p>${body.replace(/\n/g, '<br/>')}</p><br/><a href="${clickUrl}" style="color:#007aff; text-decoration:none;">👉 点击打开日常集工作台</a>`,
                    template: 'html'
                });

                const req = https.request({
                    hostname: 'www.pushplus.plus',
                    port: 443,
                    path: '/send',
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(postData)
                    },
                    timeout: 10000
                }, (resp) => {
                    let d = '';
                    resp.on('data', chunk => d += chunk);
                    resp.on('end', () => {
                        console.log('PushPlus Response:', d);
                        resolve({ success: true, status: resp.statusCode, data: d });
                    });
                });
                req.on('error', e => resolve({ success: false, error: e.message }));
                req.write(postData);
                req.end();
                return;
            }

            // 2. Server酱 Turbo (微信服务号免费推送)
            if (finalUrl.includes('ftqq.com') || finalUrl.startsWith('SCT')) {
                let sendKey = finalUrl;
                if (finalUrl.includes('sctapi.ftqq.com/')) {
                    sendKey = finalUrl.split('sctapi.ftqq.com/')[1].split('.')[0];
                }
                const postData = new URLSearchParams({
                    title: title,
                    desp: `${body}\n\n[点击打开日常集工作台](${clickUrl})`
                }).toString();

                const req = https.request({
                    hostname: 'sctapi.ftqq.com',
                    port: 443,
                    path: `/${sendKey}.send`,
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded',
                        'Content-Length': Buffer.byteLength(postData)
                    },
                    timeout: 10000
                }, (resp) => {
                    let d = '';
                    resp.on('data', chunk => d += chunk);
                    resp.on('end', () => {
                        console.log('ServerChan Response:', d);
                        resolve({ success: true, status: resp.statusCode, data: d });
                    });
                });
                req.on('error', e => resolve({ success: false, error: e.message }));
                req.write(postData);
                req.end();
                return;
            }

            // 3. Bark (iOS 免费推送)
            if (!finalUrl.startsWith('http://') && !finalUrl.startsWith('https://')) {
                finalUrl = `https://api.day.app/${finalUrl}`;
            }

            if (finalUrl.includes('api.day.app')) {
                finalUrl = finalUrl.replace(/\/+$/, '');
                const parts = finalUrl.split('/');
                if (parts.length <= 4) {
                    finalUrl += `/${encodeURIComponent(title)}/${encodeURIComponent(body)}`;
                }
                const sep = finalUrl.includes('?') ? '&' : '?';
                finalUrl += `${sep}group=${encodeURIComponent('日常集')}&sound=calypso&url=${encodeURIComponent(clickUrl)}&icon=${encodeURIComponent(`${getPublicUrl()}/favicon.svg`)}`;
            }

            const targetObj = new URL(finalUrl);
            const client = targetObj.protocol === 'https:' ? https : http;

            const req = client.get(finalUrl, { timeout: 10000 }, (resp) => {
                let data = '';
                resp.on('data', chunk => data += chunk);
                resp.on('end', () => {
                    console.log('Push sent:', finalUrl, 'Status:', resp.statusCode, 'Response:', data.substring(0, 80));
                    resolve({ success: resp.statusCode >= 200 && resp.statusCode < 300, status: resp.statusCode, data });
                });
            });

            req.on('error', (e) => {
                console.error('Push error:', e.message);
                resolve({ success: false, error: e.message });
            });
            req.on('timeout', () => {
                req.destroy();
                resolve({ success: false, error: '推送请求超时 (10s)' });
            });
        } catch (e) {
            console.error('Push format error:', e.message);
            resolve({ success: false, error: e.message });
        }
    });
}

function sendPushNotification(title, body, targetUrl, targetDb = db) {
    return new Promise((resolve) => {
        targetDb.get('SELECT push_webhook FROM settings ORDER BY id DESC LIMIT 1', (err, row) => {
            if (err || !row || !row.push_webhook || !row.push_webhook.trim()) {
                return resolve({ success: false, skipped: true });
            }
            executePush(row.push_webhook.trim(), title, body, targetUrl).then(resolve);
        });
    });
}

module.exports = {
    executePush,
    sendPushNotification
};
