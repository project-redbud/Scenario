#!/usr/bin/env node
/**
 * 离线还原全库备份（服务起不来时用这个）。
 *
 *   node scripts/restore.mjs /path/to/scenario-backup-xxxx.json
 *
 * 步骤：校验 → 把当前 data/ 里的 library/lore/scripts 复制到 data/pre-restore-<stamp>/
 *      → 写回备份里的 library.json 与剧本文件 → 删除备份中不存在的剧本文件。
 * 注意：请先停止剧本服务（占用文件/内存缓存）。音频文件与历史版本不在备份范围内。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const SCRIPTS = path.join(DATA, 'scripts');

const file = process.argv[2];
if (!file) {
  console.log('用法：node scripts/restore.mjs <scenario-backup-*.json>');
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const emit = (text) => process.stdout.write(`${text}\n`);

let backup;
try {
  backup = JSON.parse(await fs.readFile(file, 'utf8'));
} catch (error) {
  emit(`读取失败：${error.message}`);
  process.exit(1);
}
if (backup?.format !== 'scenario-backup' || !backup.library || !Array.isArray(backup.library.sites)) {
  emit('这不是全库备份文件：format 应为 scenario-backup');
  process.exit(1);
}
if (Number(backup.version) > 2) {
  emit('备份来自更新版本的服务，请先升级本仓库再还原');
  process.exit(1);
}

const snapshot = path.join(DATA, `pre-restore-${stamp}`);
await fs.mkdir(snapshot, { recursive: true });
for (const name of ['library.json', 'lore.json']) {
  await fs.copyFile(path.join(DATA, name), path.join(snapshot, name)).catch(() => {});
}
await fs.cp(SCRIPTS, path.join(snapshot, 'scripts'), { recursive: true }).catch(() => {});
emit(`已保存还原前快照：${path.relative(ROOT, snapshot)}`);

await fs.mkdir(SCRIPTS, { recursive: true });
await fs.writeFile(path.join(DATA, 'library.json'), JSON.stringify(backup.library, null, 2), 'utf8');

const keep = new Set();
for (const [id, script] of Object.entries(backup.scripts || {})) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) continue;
  keep.add(id);
  await fs.writeFile(path.join(SCRIPTS, `${id}.json`), JSON.stringify(script, null, 2), 'utf8');
}

let removed = 0;
for (const name of await fs.readdir(SCRIPTS)) {
  if (!name.endsWith('.json')) continue;
  const id = name.slice(0, -5);
  if (keep.has(id)) continue;
  await fs.unlink(path.join(SCRIPTS, name));
  removed += 1;
}

if (backup.lore && Array.isArray(backup.lore.entries)) {
  await fs.writeFile(path.join(DATA, 'lore.json'), JSON.stringify(backup.lore, null, 2), 'utf8');
}

const projects = backup.library.sites.reduce(
  (sum, site) => sum + (site.projects?.length || 0),
  0,
);
emit(`还原完成：${backup.library.sites.length} 个站点 / ${projects} 个项目 / ${keep.size} 部剧本（清理多余剧本 ${removed} 个）`);
if (backup.lore) emit(`设定集：${backup.lore.entries.length} 条`);
emit('提示：现在启动服务即可；还原前数据在 ' + path.relative(ROOT, snapshot));
