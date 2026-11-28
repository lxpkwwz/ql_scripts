#!/usr/bin/env node
'use strict';

/**
 * 吾爱破解（52pojie.cn）每日签到 - 青龙 Node.js 脚本
 *
 * 青龙环境变量：
 *   WUAI_COOKIE       必填，浏览器登录后的完整 Cookie
 *   WUAI_DEBUG        可选，true 时输出响应片段
 *   WUAI_BARK_KEY     可选，青龙 sendNotify 不可用时使用 Bark
 *   WUAI_BARK_URL      可选，默认 https://api.day.app
 *
 * 推荐定时：0 9 * * *
 */

const https = require('https');
const zlib = require('zlib');
const { TextDecoder } = require('util');

const SITE = 'https://www.52pojie.cn';
const SIGN_URL = `${SITE}/home.php?mod=task&do=apply&id=2`;
const TITLE = '吾爱破解签到';
const RAW_COOKIE = String(process.env.WUAI_COOKIE || process.env['52POJIE_COOKIE'] || '');
const DEBUG = /^(1|true|yes)$/i.test(String(process.env.WUAI_DEBUG || ''));

function normalizeCookie(value) {
  return value
    .replace(/^\s*Cookie\s*:\s*/i, '')
    .replace(/[\r\n]+/g, '; ')
    .replace(/[\u0000-\u001f\u007f-\u00a0]/g, '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

const COOKIE = normalizeCookie(RAW_COOKIE);

function nowText() {
  return new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}

function decodeBody(buffer, contentType = '') {
  const charset = /charset\s*=\s*([^;]+)/i.exec(contentType || '')?.[1]?.trim().toLowerCase();
  try {
    // 论坛页面历史上可能返回 GBK；Node 的 TextDecoder 支持 gb18030。
    if (charset && /gbk|gb2312|gb18030/i.test(charset)) {
      return new TextDecoder('gb18030').decode(buffer);
    }
    const utf8 = buffer.toString('utf8');
    // 老接口未声明编码时，优先使用 UTF-8；若明显出现替换字符，再尝试 GB18030。
    if (utf8.includes('�')) return new TextDecoder('gb18030').decode(buffer);
    return utf8;
  } catch (_) {
    return buffer.toString('utf8');
  }
}

function decompressBody(buffer, encoding) {
  const value = String(encoding || '').toLowerCase();
  try {
    if (value.includes('br')) return zlib.brotliDecompressSync(buffer);
    if (value.includes('gzip')) return zlib.gunzipSync(buffer);
    if (value.includes('deflate')) return zlib.inflateSync(buffer);
  } catch (err) {
    console.error('[解压响应失败]', err.message || err);
  }
  return buffer;
}

function responseSummary(body) {
  return String(body || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function requestSign(url = SIGN_URL, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'GET',
      timeout: 30000,
      headers: {
        'Cookie': COOKIE,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        'Referer': `${SITE}/home.php`,
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'same-origin',
        'Sec-Fetch-User': '?1',
        'Connection': 'close'
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const location = res.headers.location;
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && location && redirectCount < 5) {
          const nextUrl = new URL(location, url).toString();
          requestSign(nextUrl, redirectCount + 1).then(resolve).catch(reject);
          return;
        }
        const raw = decompressBody(Buffer.concat(chunks), res.headers['content-encoding']);
        const body = decodeBody(raw, res.headers['content-type']);
        resolve({ statusCode: res.statusCode || 0, headers: res.headers, body });
      });
    });
    req.on('timeout', () => req.destroy(new Error('请求超时（30秒）')));
    req.on('error', reject);
    req.end();
  });
}

function classifyResponse(resp) {
  const body = resp.body || '';
  const compact = body.replace(/\s+/g, '');

  if (resp.statusCode === 403) {
    return { ok: false, kind: 'blocked', message: '服务器返回 403，可能暂时暂停签到或触发风控。' };
  }
  if ([401, 302].includes(resp.statusCode) || /请先登录|需要先登录|请登录后|登录后才能|ÏÈµÇÂ¼/.test(body)) {
    return { ok: false, kind: 'cookie', message: `Cookie 失效或未登录（HTTP ${resp.statusCode}）。请重新获取完整 Cookie。` };
  }
  // 论坛部分页面可能以 GBK 返回；旧脚本中对应的 UTF-8 误解码关键词也一并兼容。
  if (/恭喜您|签到成功|任务完成|领取成功|奖励已发放|ÒÑÍê³É|��̳΢�š��ᰮ�ƽ�/.test(body) || /恭喜您|签到成功|任务完成|ÒÑÍê³É/.test(compact)) {
    return { ok: true, kind: 'success', message: '签到成功，今日奖励已领取。' };
  }
  if (/您已经|已经签到|已签到|下期再来|今天已经领取|对不起.*签到|ÄúÒÑ|>��Ǹ������/.test(body) || /您已经|已经签到|已签到|下期再来|ÄúÒÑ/.test(compact)) {
    return { ok: true, kind: 'already', message: '今天已经签到过，无需重复领取。' };
  }
  if ([401, 302].includes(resp.statusCode) || /请先登录|需要先登录|请登录后|登录后才能|ÏÈµÇÂ¼/.test(body)) {
    return { ok: false, kind: 'cookie', message: `Cookie 失效或未登录（HTTP ${resp.statusCode}）。请重新获取完整 Cookie。` };
  }
  return { ok: false, kind: 'unknown', message: `返回内容无法识别（HTTP ${resp.statusCode}）。响应摘要：${responseSummary(body) || '空响应'}` };
}

function loadQingLongNotify() {
  const candidates = [
    '/ql/scripts/sendNotify.js',
    '/ql/data/scripts/sendNotify.js',
    process.env.SEND_NOTIFY_PATH
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      const mod = require(file);
      if (typeof mod.sendNotify === 'function') return mod.sendNotify;
      if (typeof mod === 'function') return mod;
    } catch (_) { /* 尝试下一个路径 */ }
  }
  return null;
}

function barkNotify(title, message) {
  const key = String(process.env.WUAI_BARK_KEY || '').trim();
  if (!key) return Promise.resolve(false);
  const base = String(process.env.WUAI_BARK_URL || 'https://api.day.app').replace(/\/$/, '');
  const path = `/push/${encodeURIComponent(key)}`;
  const payload = JSON.stringify({ title, body: message, group: '吾爱破解' });
  return new Promise((resolve) => {
    const req = https.request(`${base}${path}`, {
      method: 'POST',
      timeout: 10000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode >= 200 && res.statusCode < 300)); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write(payload);
    req.end();
  });
}

async function notify(message) {
  let sent = false;
  const sendNotify = loadQingLongNotify();
  if (sendNotify) {
    try { await sendNotify(TITLE, message); sent = true; } catch (err) { console.error('[通知模块错误]', err.message || err); }
  }
  if (!sent && process.env.WUAI_BARK_KEY) sent = await barkNotify(TITLE, message);
  if (!sent) console.log(`[${TITLE}] ${message}`);
}

async function main() {
  if (!COOKIE) {
    const message = `执行时间：${nowText()}\n错误：未配置 WUAI_COOKIE。`;
    await notify(message);
    process.exitCode = 1;
    return;
  }
  if (!COOKIE.includes('_auth=')) {
    const message = `执行时间：${nowText()}\n错误：Cookie 中缺少 _auth=，请重新获取完整 Cookie。`;
    await notify(message);
    process.exitCode = 1;
    return;
  }

  try {
    const resp = await requestSign();
    const result = classifyResponse(resp);
    const message = `执行时间：${nowText()}\n结果：${result.message}`;
    if (DEBUG) console.log(`[DEBUG] HTTP ${resp.statusCode}\n${(resp.body || '').slice(0, 1000)}`);
    console.log(message);
    await notify(message);
    if (!result.ok) process.exitCode = 1;
  } catch (err) {
    const message = `执行时间：${nowText()}\n脚本运行错误：${err?.stack || err?.message || String(err)}`;
    console.error(message);
    await notify(message);
    process.exitCode = 1;
  }
}

main().catch(async (err) => {
  const message = `执行时间：${nowText()}\n脚本未捕获异常：${err?.stack || err?.message || String(err)}`;
  console.error(message);
  try { await notify(message); } catch (_) { /* 通知失败不能覆盖原始异常 */ }
  process.exitCode = 1;
});
