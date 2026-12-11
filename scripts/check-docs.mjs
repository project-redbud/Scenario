#!/usr/bin/env node
/**
 * 文档一致性检查：README 的 API 表必须和 server.js 的路由对得上。
 *
 *   npm run check:docs
 *
 * 规则：
 * - README 里出现的每个 /api 路径，必须在 server.js 找到对应路由（否则退出 1）
 * - server.js 的每个路由，最好都在 README 表里出现（缺失只提示，不失败）
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8');

/** 取 pathname.match( … ) 的第一个参数（正则字面量） */
function extractRegexRoutes(source) {
  const routes = [];
  const marker = 'pathname.match(';
  let index = source.indexOf(marker);
  while (index >= 0) {
    let i = index + marker.length;
    while (i < source.length && /\s/.test(source[i])) i += 1;
    if (source[i] !== '/') {
      index = source.indexOf(marker, i);
      continue;
    }
    const start = i;
    i += 1;
    let inClass = false;
    while (i < source.length) {
      const ch = source[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '[') inClass = true;
      else if (ch === ']') inClass = false;
      else if (ch === '/' && !inClass) break;
      i += 1;
    }
    routes.push(source.slice(start + 1, i));
    index = source.indexOf(marker, i);
  }
  return routes;
}

function literalRoutes(source) {
  return [...source.matchAll(/pathname === '(\/api[^']+)'/g)].map((match) => match[1]);
}

function regexToTemplates(regex) {
  let text = regex.replace(/^\^/, '').replace(/\$$/, '');
  text = text.replace(/\\(.)/g, '$1');
  text = text.replace(/\(\[\^\/\]\+\)/g, '*');
  text = text.replace(/\(\/[a-z]+\)\?/g, (whole) => `/${whole.slice(2, -2)}?`);

  const expand = (value) => {
    const group = value.match(/\(([^()]*\|[^()]*)\)/);
    if (!group) return [value];
    return group[1]
      .split('|')
      .flatMap((option) => expand(value.replace(group[0], option)));
  };

  return expand(text).map((item) => item.replace(/\/+/g, '/').replace(/\/$/, ''));
}

function readmePaths(source) {
  const paths = [];
  for (const line of source.split('\n')) {
    const match = line.match(/\|\s*(?:GET|POST|PUT|DELETE)\s*\|\s*`(\/api[^`]*)`/);
    if (!match) continue;
    paths.push(match[1].split('?')[0].replace(/:[\w-]+/g, '*'));
  }
  return paths;
}

function matches(template, target) {
  const left = template.split('/').filter(Boolean);
  const right = target.split('/').filter(Boolean);
  const same = (a, b) => a === '*' || a === b;
  const walk = (i, j) => {
    if (i === left.length) return j === right.length;
    const segment = left[i];
    if (segment.endsWith('?')) {
      const bare = segment.slice(0, -1);
      if (walk(i + 1, j)) return true;
      return j < right.length && same(bare, right[j]) && walk(i + 1, j + 1);
    }
    if (j >= right.length) return false;
    return same(segment, right[j]) && walk(i + 1, j + 1);
  };
  return walk(0, 0);
}

const codeTemplates = [
  ...literalRoutes(server),
  ...extractRegexRoutes(server).flatMap(regexToTemplates),
].map((item) => item.replace(/\/$/, ''));
if (process.env.DEBUG_DOCS === '1') {
  console.log(codeTemplates.filter((item) => item.includes('lore') || item.includes('relations')));
}
const docsPaths = [...new Set(readmePaths(readme))];

const missingInDocs = codeTemplates.filter(
  (template) => !docsPaths.some((item) => matches(template, item)),
);
const invalidInDocs = docsPaths.filter(
  (item) => !codeTemplates.some((template) => matches(template, item)),
);

console.log(`路由 ${codeTemplates.length} 条 · README ${docsPaths.length} 条`);
if (missingInDocs.length) {
  console.log('\nREADME 未收录（建议补上）：');
  for (const item of [...new Set(missingInDocs)].sort()) console.log(`  · ${item}`);
}
if (invalidInDocs.length) {
  console.log('\nREADME 写了但代码里没有（必须修）：');
  for (const item of invalidInDocs.sort()) console.log(`  ✗ ${item}`);
  process.exit(1);
}
console.log('\nAPI 表与代码一致。');
