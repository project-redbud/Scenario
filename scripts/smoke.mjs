#!/usr/bin/env node
/**
 * 冒烟测试：只打临时数据（随机后缀），跑完自动归档并删除。
 *
 *   node scripts/smoke.mjs                 # 默认 http://127.0.0.1:5175
 *   SCENARIO_URL=… SCENARIO_KEY=… node scripts/smoke.mjs
 *
 * 依赖：Node 18+（内置 fetch）、本机 data/.access-key 或环境变量密钥。
 * 退出码：0 全部通过；1 有失败（会打印失败步骤与服务端响应）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.SCENARIO_URL || 'http://127.0.0.1:5175').replace(/\/+$/, '');
const KEY =
  process.env.SCENARIO_KEY ||
  (() => {
    try {
      return readFileSync(path.join(ROOT, 'data', '.access-key'), 'utf8').trim();
    } catch {
      return '';
    }
  })();

const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const results = [];
let siteId = '';

async function api(pathname, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (KEY) headers['x-access-key'] = KEY;
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${BASE}${pathname}`, { ...options, headers });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const detail = data && typeof data === 'object' ? data.error : String(data || '');
    throw new Error(`${options.method || 'GET'} ${pathname} → ${response.status}${detail ? `：${detail}` : ''}`);
  }
  return data;
}

function step(name, fn) {
  return (async () => {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`✓ ${name}`);
    } catch (error) {
      results.push({ name, ok: false, error: error.message });
      console.log(`✗ ${name}\n  ${error.message}`);
      throw error;
    }
  })();
}

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

async function cleanup() {
  if (!siteId) return;
  try {
    await api(`/api/sites/${siteId}/archive`, { method: 'POST' });
    await api(`/api/sites/${siteId}`, { method: 'DELETE' });
    console.log('· 临时数据已清理');
  } catch (error) {
    console.log(`! 清理失败（请手动归档删除站点 ${siteId}）：${error.message}`);
  }
}

async function main() {
  console.log(`冒烟测试 → ${BASE} · ${KEY ? '已读取密钥' : '没有密钥'}`);
  let projectId = '';
  let scriptId = '';

  await step('登录与读取工作区', async () => {
    assert(KEY, '没有找到访问密钥：配置 SCENARIO_KEY 或 data/.access-key');
    const tree = await api('/api/tree');
    assert(Array.isArray(tree.sites), '返回的 sites 不是数组');
  });

  await step('新建临时站点 / 项目 / 剧本', async () => {
    const site = await api('/api/sites', {
      method: 'POST',
      body: JSON.stringify({ name: `冒烟测试-${stamp}` }),
    });
    siteId = site.site.id;
    const project = await api(`/api/sites/${siteId}/projects`, {
      method: 'POST',
      body: JSON.stringify({ name: '冒烟项目' }),
    });
    projectId = project.project.id;
    const created = await api(`/api/projects/${projectId}/scripts`, {
      method: 'POST',
      body: JSON.stringify({ title: '冒烟剧本' }),
    });
    scriptId = created.entry.id;
    assert(scriptId, '没有拿到 scriptId');
  });

  await step('写入一句台词并读回', async () => {
    const script = await api(`/api/scripts/${scriptId}`);
    const scene = script.scenes[0];
    const beatId = scene.beats[0]?.id || 'b_smoke';
    const token = `冒烟标记${stamp}`;
    const next = {
      ...script,
      scenes: [
        {
          ...scene,
          cast: ['冒烟甲'],
          beats: [
            {
              id: beatId,
              title: '开场',
              lines: [
                {
                  id: 'l_smoke_1',
                  type: 'dialogue',
                  speaker: '冒烟甲',
                  display: '',
                  cue: '',
                  text: `这是${token}。`,
                },
              ],
            },
          ],
        },
      ],
      characters: [
        {
          id: 'c_smoke_1',
          name: '冒烟甲',
          color: '#2f6feb',
          desc: '冒烟测试角色',
          identities: [{ id: 'i_smoke_1', name: '冒烟甲', role: '测试' }],
        },
      ],
      baseUpdatedAt: script.meta.updatedAt,
    };
    await api(`/api/scripts/${scriptId}`, { method: 'PUT', body: JSON.stringify(next) });
    const saved = await api(`/api/scripts/${scriptId}`);
    const text = saved.scenes[0]?.beats[0]?.lines?.[0]?.text || '';
    assert(text.includes(token), '读回的台词里没有刚写入的标记');
    assert(saved.characters.some((c) => c.name === '冒烟甲'), '角色没有写入项目档案');
  });

  await step('项目角色档案与统计', async () => {
    const data = await api(`/api/projects/${projectId}/characters?stats=1`);
    assert(data.characters.some((c) => c.name === '冒烟甲'), '项目角色档案里没有冒烟甲');
    assert((data.stats?.['冒烟甲']?.lines || 0) >= 1, '统计里冒烟甲没有台词');
  });

  await step('搜索索引命中新台词', async () => {
    const hit = await api(`/api/search?q=${encodeURIComponent(`冒烟标记${stamp}`)}`);
    assert((hit.hits || []).length > 0, '搜索没有命中刚写入的台词');
  });

  await step('历史版本已生成', async () => {
    const backups = await api(`/api/scripts/${scriptId}/backups`);
    assert(Array.isArray(backups.items || backups), '备份接口返回格式不对');
    const count = (backups.items || backups).length;
    assert(count >= 1, `保存后没有历史版本（${count}）`);
  });
}

try {
  await main();
} catch {
  /* 具体失败已在 step 里打印 */
} finally {
  await cleanup();
}

const failed = results.filter((item) => !item.ok);
console.log(
  `\n${failed.length ? 'FAILED' : 'PASSED'} · ${results.length - failed.length}/${results.length} 步通过`,
);
if (failed.length) process.exit(1);
