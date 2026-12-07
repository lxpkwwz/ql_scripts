#!/usr/bin/env node
/**
 * Altare 每日奖励/签到 - 青龙面板脚本
 *
 * 认证方式二选一：
 *   ALTARE_LOGIN      账号密码合并变量，推荐使用 JSON 格式：{"username":"账号","password":"密码"}
 *   ALTARE_TOKEN      Altare 前端 localStorage 中的 manhattan_token（自动登录触发验证时备用）
 *
 * 可选环境变量：
 *   ALTARE_TENANT_ID  租户 ID；不填时自动从 /api/tenants 获取全部租户
 *   ALTARE_TENANT_IDS 多租户，用英文逗号分隔；优先级高于 ALTARE_TENANT_ID
 *   ALTARE_BASE_URL   默认 https://console.altare.gg
 *
 * 通知：
 *   优先使用青龙常见的 ./sendNotify.js
 *   也兼容 /ql/config/extra.js 中的 sendNotify
 */

'use strict';

const BASE_URL = (process.env.ALTARE_BASE_URL || 'https://console.altare.gg').replace(/\/$/, '');
let TOKEN = (process.env.ALTARE_TOKEN || '').trim();
const LOGIN = parseLogin(process.env.ALTARE_LOGIN || '');
const TENANT_ID = (process.env.ALTARE_TENANT_ID || '').trim();
const TENANT_IDS = (process.env.ALTARE_TENANT_IDS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

const title = 'Altare 每日签到';
const results = [];
let authFailed = false;

function parseLogin(raw) {
  const value = String(raw || '').trim();
  if (!value) return { username: '', password: '' };

  // 推荐格式：JSON，账号或密码中包含特殊字符时不会被分隔符破坏。
  if (value.startsWith('{')) {
    try {
      const obj = JSON.parse(value);
      return {
        username: String(obj.username || obj.identifier || obj.account || '').trim(),
        password: String(obj.password || ''),
      };
    } catch {
      throw new Error('ALTARE_LOGIN JSON 格式错误，应为 {"username":"账号","password":"密码"}');
    }
  }

  // 兼容简单格式：账号----密码；密码包含 ---- 时建议改用 JSON 格式。
  const separator = '----';
  const index = value.indexOf(separator);
  if (index > 0) {
    return {
      username: value.slice(0, index).trim(),
      password: value.slice(index + separator.length),
    };
  }
  throw new Error('ALTARE_LOGIN 格式错误，请使用 JSON：{"username":"账号","password":"密码"}');
}

function mask(value) {
  if (!value) return '';
  if (value.length <= 10) return `${value.slice(0, 2)}***`;
  return `${value.slice(0, 6)}***${value.slice(-4)}`;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, options, path) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (error) {
      lastError = error;
      const reason = error?.name === 'AbortError' ? '请求超时' : (error?.message || '网络连接失败');
      if (attempt < 3) {
        console.log(`${path} ${reason}，${attempt}/3，${3 - attempt} 秒后重试`);
        await sleep(3000);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  const error = new Error(`${path} 网络请求失败：${lastError?.name === 'AbortError' ? '请求超时' : (lastError?.message || 'fetch failed')}`);
  error.cause = lastError;
  throw error;
}

async function request(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${TOKEN}`,
    ...options.headers,
  };

  // Altare 前端对所有非 GET 请求都会发送幂等键，避免重复扣发/重复领取。
  if (String(options.method || 'GET').toUpperCase() !== 'GET') {
    headers['Idempotency-Key'] = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await fetchWithRetry(`${BASE_URL}${path}`, {
      ...options,
      headers,
    }, path);
    const text = await response.text();
    let body;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = { raw: text };
    }

    const rawMessage = String(body?.error || body?.message || body?.raw || `${response.status} ${response.statusText}`);
    const shouldRetry = [429, 502, 503, 504].includes(response.status)
      || /heavy traffic|try again in a few seconds|temporarily unavailable|rate limit/i.test(rawMessage);

    if (!response.ok && shouldRetry && attempt < 3) {
      const retryAfter = Number(response.headers.get('retry-after'));
      const waitSeconds = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter, 15)
        : 3 * attempt;
      console.log(`${path} 服务器繁忙（${response.status}），${attempt}/3，${waitSeconds} 秒后重试`);
      await sleep(waitSeconds * 1000);
      continue;
    }

    if (!response.ok) {
      let message = rawMessage;
      if (response.status === 401) {
        authFailed = true;
        message = 'Altare Token 已失效或被撤销，请重新复制 manhattan_token 并更新青龙变量 ALTARE_TOKEN';
      } else if (response.status === 403) {
        message = 'Altare 拒绝了当前 Token，请确认账号权限、团队权限和 ALTARE_TOKEN 是否正确';
      } else if (shouldRetry) {
        message = `Altare 暂时繁忙，重试 3 次后仍未成功：${rawMessage}`;
      }
      const error = new Error(String(message).slice(0, 500));
      error.status = response.status;
      error.body = body;
      throw error;
    }
    return body;
  }
}

async function login() {
  if (!LOGIN.username || !LOGIN.password) return false;

  const path = '/api/auth/login';
  const response = await fetchWithRetry(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ identifier: LOGIN.username, password: LOGIN.password }),
  }, path);
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }

  if (!response.ok) {
    const message = body?.error || body?.message || body?.raw || `${response.status} ${response.statusText}`;
    throw new Error(`自动登录失败：${String(message).slice(0, 400)}`);
  }
  if (body.challenge) {
    throw new Error('自动登录需要邮箱验证码/二次验证，当前脚本无法自动完成');
  }
  if (!body.token) {
    throw new Error(`自动登录成功但未返回 Token：${compactBody(body)}`);
  }
  TOKEN = String(body.token).trim();
  return true;
}

function listFromTenantResponse(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.tenants)) return body.tenants;
  if (Array.isArray(body?.items)) return body.items;
  if (body && typeof body === 'object') return [body];
  return [];
}

function tenantIdOf(item) {
  if (typeof item === 'string') return item;
  return item?.id || item?.tenantId || item?.tenant_id || item?.uuid;
}

function tenantNameOf(item, id) {
  if (typeof item === 'string') return item;
  return item?.name || item?.slug || id;
}

function alreadyClaimed(body) {
  if (!body || typeof body !== 'object') return false;
  // 兼容不同版本可能使用的字段名；只有明确为 true 才跳过。
  return body.claimed === true || body.claimedToday === true || body.alreadyClaimed === true || body.canClaim === false;
}

function compactBody(body) {
  if (body == null) return '';
  if (typeof body === 'string') return body.slice(0, 300);
  const pick = {};
  for (const key of ['message', 'status', 'claimed', 'claimedToday', 'alreadyClaimed', 'reward', 'amount', 'bolts', 'nextClaimAt']) {
    if (body[key] !== undefined) pick[key] = body[key];
  }
  return Object.keys(pick).length ? JSON.stringify(pick) : JSON.stringify(body).slice(0, 500);
}

function centsToBolts(value) {
  const number = Number(value);
  return Number.isFinite(number) ? (number / 100).toFixed(2) : null;
}

function formatClaimResult(body) {
  if (!body || typeof body !== 'object') return compactBody(body);
  if (body.ok === true && body.totalRewardCents !== undefined) {
    const reward = centsToBolts(body.totalRewardCents);
    const balance = centsToBolts(body.balanceCents);
    const base = centsToBolts(body.baseRewardCents);
    const bonus = centsToBolts(body.streakBonusCents);
    const parts = [`签到成功，获得 ${reward} Bolts`];
    if (base !== null && bonus !== null) parts.push(`基础奖励 ${base} + 连续奖励 ${bonus}`);
    if (balance !== null) parts.push(`当前余额 ${balance} Bolts`);
    if (body.newStreak !== undefined) parts.push(`连续签到 ${body.newStreak} 天`);
    return parts.join('；');
  }
  return compactBody(body);
}

function isAlreadyClaimedError(error) {
  const text = [error?.message, error?.body?.error, error?.body?.message]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return text.includes('already claimed today')
    || text.includes('already claimed')
    || text.includes('今日已领取')
    || text.includes('今日已签到');
}

async function getTenants() {
  if (TENANT_IDS.length) return TENANT_IDS.map(id => ({ id, name: id }));
  if (TENANT_ID) return [{ id: TENANT_ID, name: TENANT_ID }];

  const body = await request('/api/tenants');
  const tenants = listFromTenantResponse(body)
    .map(item => ({ id: tenantIdOf(item), name: tenantNameOf(item, tenantIdOf(item)) }))
    .filter(item => item.id);

  if (!tenants.length) throw new Error(`无法从 /api/tenants 解析租户 ID：${compactBody(body)}`);
  return tenants;
}

async function claimOne(tenant) {
  // 租户 ID 仅用于请求接口，不放进通知内容，避免泄露内部标识。
  const prefix = `[${tenant.name}]`;
  try {
    // 先读取状态，已签到时不再提交领取请求。
    let status;
    try {
      status = await request(`/api/tenants/${encodeURIComponent(tenant.id)}/rewards`);
    } catch (error) {
      // 某些版本可能没有状态接口；状态读取失败时继续尝试 claim。
      status = null;
      results.push(`${prefix} 状态读取失败，继续尝试签到：${error.message}`);
    }

    if (alreadyClaimed(status)) {
      results.push(`${prefix} 今日已签到 ${compactBody(status)}`);
      return;
    }

    const body = await request(`/api/tenants/${encodeURIComponent(tenant.id)}/rewards/claim`, {
      method: 'POST',
      body: '{}',
    });
    results.push(`${prefix} ${formatClaimResult(body)}`);
  } catch (error) {
    // 状态接口和领取接口之间可能发生竞态；接口返回此消息时也视为当天已完成。
    if (isAlreadyClaimedError(error)) {
      results.push(`${prefix} 今日已签到，无需重复领取`);
    } else {
      results.push(`${prefix} 签到失败：${error.message}`);
    }
  }
}

async function notify(message) {
  try {
    let sendNotify;
    const candidates = [
      './sendNotify',
      '/ql/data/scripts/sendNotify',
      '/ql/config/extra',
    ];
    for (const modulePath of candidates) {
      try {
        const mod = require(modulePath);
        if (typeof mod.sendNotify === 'function') {
          sendNotify = mod.sendNotify;
          break;
        }
      } catch {
        // 尝试下一个青龙常见路径。
      }
    }

    if (typeof sendNotify === 'function') {
      await sendNotify(title, message);
      return true;
    }
    console.log('未找到青龙 sendNotify.js，已跳过通知；请确认通知脚本已放在 /ql/data/scripts/sendNotify.js。');
  } catch (error) {
    console.log(`通知发送失败：${error.message}`);
  }
  return false;
}

async function runOnce() {
  console.log(`使用 Token：${mask(TOKEN)}，接口：${BASE_URL}`);
  try {
    const tenants = await getTenants();
    console.log(`检测到 ${tenants.length} 个租户：${tenants.map(t => `${t.name}(${t.id})`).join(', ')}`);
    for (const tenant of tenants) await claimOne(tenant);
  } catch (error) {
    results.push(`初始化失败：${error.message}`);
  }
}

(async () => {
  if (!TOKEN && !LOGIN.username) {
    const message = '未配置认证信息。请配置 ALTARE_LOGIN，或配置 ALTARE_TOKEN。';
    console.log(message);
    await notify(message);
    process.exitCode = 1;
    return;
  }

  // 优先使用已有 Token，避免每天登录触发邮箱验证和风控。
  if (TOKEN) {
    await runOnce();
  }

  // 只有 Token 明确失效时，才使用账号密码重新登录并重试一次。
  if (authFailed && LOGIN.username && LOGIN.password) {
    console.log('ALTARE_TOKEN 已失效，开始尝试账号密码登录');
    results.length = 0;
    authFailed = false;
    try {
      await login();
      console.log(`自动登录成功，使用新 Token：${mask(TOKEN)}`);
      await runOnce();
    } catch (error) {
      const message = error.message;
      console.log(message);
      results.push(message);
    }
  } else if (!TOKEN && LOGIN.username && LOGIN.password) {
    try {
      await login();
      console.log(`自动登录成功，使用新 Token：${mask(TOKEN)}`);
      await runOnce();
    } catch (error) {
      results.push(error.message);
    }
  }

  const message = results.join('\n') || '没有可报告的结果';
  console.log(message);
  await notify(message);

  if (results.some(line => line.includes('失败') || line.includes('初始化失败'))) process.exitCode = 1;
})();
