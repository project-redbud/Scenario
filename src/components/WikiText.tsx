import type { ReactNode } from 'react';
import { cn } from '../lib/utils';

/**
 * MediaWiki 语法的一个实用子集：
 * 标题 / 粗斜体 / 内部链接 / 外链 / 列表 / 表格 / 模板占位 / 文件图 / 换行。
 * 不追求完整实现，目标是把设定词条读起来像 wiki，同时不给 XSS 留口子。
 */

const FILE_PREFIX = /^(file|image|文件|图像)\s*:/i;

/** 内链匹配本地设定；返回 null 表示本地没有，回落到源 wiki */
export type WikiLinkResolver = (target: string) => { href: string; title: string } | null;

/** 词条名归一化：下划线当空格、去多余空白、忽略大小写 */
export function normalizeWikiTitle(title: string): string {
  return String(title || '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripTags(input: string): string {
  return input.replace(/<[^>]+>/g, '');
}

function siteLink(baseUrl: string | undefined, target: string): string | undefined {
  if (!baseUrl) return undefined;
  return `${baseUrl}/index.php?title=${encodeURIComponent(target.replace(/\s+/g, '_'))}`;
}

function fileUrl(baseUrl: string | undefined, name: string): string | undefined {
  // 只对来自 wiki 的条目走图片代理；本地条目没有来源站点
  if (!baseUrl) return undefined;
  return `/api/wiki/file?name=${encodeURIComponent(name)}`;
}

/** [[File:图.png|thumb|300px|说明]] */
function renderFile(inner: string, baseUrl?: string): ReactNode {
  const parts = inner.split('|').map((part) => part.trim());
  const name = parts[0].replace(FILE_PREFIX, '').trim();
  const caption = parts.filter((part) => part && !/^\d+px$/.test(part) && !/^(thumb|缩略图|frame|right|left|center)$/i.test(part) && part !== name).pop();
  const src = fileUrl(baseUrl, name);
  if (!src) {
    return (
      <span key={inner} className="wiki-chip" title="需要配置 MediaWiki 地址才能显示图片">
        图片 · {name}
      </span>
    );
  }
  return (
    <span className="my-2 block">
      <img
        src={src}
        alt={caption || name}
        loading="lazy"
        className="max-w-full rounded-lg border border-line"
        referrerPolicy="no-referrer"
      />
      {caption ? (
        <span className="mt-1 block text-[10.5px] text-ink-4">{caption}</span>
      ) : null}
    </span>
  );
}

function renderWikiLink(
  inner: string,
  baseUrl?: string,
  resolveLink?: WikiLinkResolver,
): ReactNode {
  const [targetRaw, ...rest] = inner.split('|');
  // [[词条#小节|显示]] 只按词条匹配
  const target = targetRaw.split('#')[0].trim();
  if (/^(category|分类)\s*:/i.test(target)) return null;
  if (FILE_PREFIX.test(target)) return renderFile(inner, baseUrl);
  const label = (rest.length ? rest[rest.length - 1] : target).trim() || target;

  const local = resolveLink?.(target);
  if (local) {
    return (
      <a
        key={inner}
        href={local.href}
        className="wiki-link wiki-link-local"
        title={`本地设定：${local.title}`}
      >
        {label}
      </a>
    );
  }

  const href = siteLink(baseUrl, target);
  if (!href) {
    return (
      <span key={inner} className="wiki-link-missing" title="本地没有这条设定">
        {label}
      </span>
    );
  }
  return (
    <a
      key={inner}
      href={href}
      target="_blank"
      rel="noreferrer"
      className="wiki-link"
      title={`在 wiki 打开：${target}`}
    >
      {label}
    </a>
  );
}

interface TemplateParam {
  key: string;
  value: string;
}

/** 把 {{模板|键=值|位置参数}} 拆成名称与参数 */
function parseTemplate(inner: string): { name: string; params: TemplateParam[] } {
  const parts = inner.split('|');
  const name = parts[0]
    .trim()
    .replace(/^(模板|template)\s*:/i, '')
    .trim();
  const params: TemplateParam[] = [];
  for (const raw of parts.slice(1)) {
    const piece = raw.trim();
    if (!piece) continue;
    const eq = piece.indexOf('=');
    if (eq > 0) {
      params.push({ key: piece.slice(0, eq).trim(), value: piece.slice(eq + 1).trim() });
    } else {
      params.push({ key: '', value: piece });
    }
  }
  return { name: name || '未知模板', params };
}

function renderTemplate(
  token: string,
  baseUrl?: string,
  resolveLink?: WikiLinkResolver,
): ReactNode {
  const { name, params } = parseTemplate(token.slice(2, -2));

  // 本地是否拉过这个模板：原名 / Template: / 模板: 三种写法都试
  const candidates = [name, `Template:${name}`, `模板:${name}`];
  let local: { href: string; title: string } | null = null;
  for (const candidate of candidates) {
    const hit = resolveLink?.(candidate);
    if (hit) {
      local = hit;
      break;
    }
  }

  const href = local ? local.href : siteLink(baseUrl, `Template:${name}`);
  const chipClass = local ? 'wiki-chip wiki-chip-local' : href ? 'wiki-chip wiki-chip-external' : 'wiki-chip';
  const title = local
    ? `本地模板：${local.title}`
    : href
      ? `在 wiki 打开模板：Template:${name}`
      : '这个模板既没有本地条目，也没有配置 wiki 地址';

  const badge = href ? (
    <a
      href={href}
      target={local ? undefined : '_blank'}
      rel={local ? undefined : 'noreferrer'}
      className={chipClass}
      title={title}
    >
      模板 · {name}
    </a>
  ) : (
    <span className={chipClass} title={title}>
      模板 · {name}
    </span>
  );

  if (!params.length) return badge;

  return (
    <span className="wiki-template">
      {badge}
      <span className="wiki-template-params">
        {params.map((param, index) => (
          <span key={index}>
            {index ? ' · ' : ''}
            {param.key ? <span className="wiki-template-key">{param.key}：</span> : null}
            {param.value}
          </span>
        ))}
      </span>
    </span>
  );
}

function renderInline(
  text: string,
  baseUrl?: string,
  resolveLink?: WikiLinkResolver,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern =
    /('''[\s\S]+?'''|''[\s\S]+?''|<nowiki>[\s\S]*?<\/nowiki>|\[\[[^\]]+\]\]|\[https?:\/\/[^\]]+\]|<br\s*\/?>|\{\{[^{}]*\}\})/gi;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  const pushText = (value: string) => {
    if (!value) return;
    nodes.push(<span key={`t${key++}`}>{decodeEntities(value)}</span>);
  };

  while ((match = pattern.exec(text))) {
    pushText(text.slice(last, match.index));
    const token = match[0];
    last = match.index + token.length;

    if (token.startsWith("'''")) {
      nodes.push(<strong key={`b${key++}`}>{renderInline(token.slice(3, -3), baseUrl, resolveLink)}</strong>);
    } else if (token.startsWith("''")) {
      nodes.push(<em key={`i${key++}`}>{renderInline(token.slice(2, -2), baseUrl, resolveLink)}</em>);
    } else if (token.startsWith('<nowiki>')) {
      pushText(stripTags(token.slice(8, -9)));
    } else if (token.startsWith('[[')) {
      nodes.push(
        <span key={`l${key++}`}>{
          renderWikiLink(token.slice(2, -2), baseUrl, resolveLink)
        }</span>,
      );
    } else if (/^\[https?:\/\//i.test(token)) {
      const inner = token.slice(1, -1).trim();
      const space = inner.search(/\s/);
      const href = space > 0 ? inner.slice(0, space) : inner;
      const label = space > 0 ? inner.slice(space + 1).trim() : href;
      nodes.push(
        <a key={`e${key++}`} href={href} target="_blank" rel="noreferrer" className="wiki-link">
          {label || href}
        </a>,
      );
    } else if (/^<br/i.test(token)) {
      nodes.push(<br key={`br${key++}`} />);
    } else if (token.startsWith('{{')) {
      nodes.push(<span key={`c${key++}`}>{renderTemplate(token, baseUrl, resolveLink)}</span>);
    }
  }
  pushText(text.slice(last));
  return nodes;
}

interface WikiBlock {
  type: 'heading' | 'paragraph' | 'list' | 'table' | 'rule' | 'template';
  level?: number;
  text?: string;
  /** 标题锚点（h-1、h-2…），目录与正文共用 */
  slug?: string;
  items?: Array<{ depth: number; ordered: boolean; text: string }>;
  rows?: Array<{ header: boolean; cells: string[] }>;
  caption?: string;
}

function splitCell(raw: string): string {
  const value = raw.trim();
  // 去掉 | style="..." | 这样的属性段
  const attr = value.match(/^([^|]*\|)(?=[^|]*$)/);
  if (attr && /(?:=|\bstyle\b|\bclass\b|\bcolspan\b|\browspan\b)/i.test(attr[1])) {
    return value.slice(attr[1].length).trim();
  }
  return value;
}

function parseBlocks(source: string): WikiBlock[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: WikiBlock[] = [];
  let paragraph: string[] = [];
  let headingCount = 0;

  const flush = () => {
    if (!paragraph.length) return;
    blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.replace(/\s+$/, '');

    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^__[A-Z]+__$/.test(line.trim())) continue;
    if (/^<!--[\s\S]*?-->$/.test(line.trim())) continue;

    const heading = line.match(/^(={1,6})\s*(.+?)\s*\1$/);
    if (heading) {
      flush();
      headingCount += 1;
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        text: heading[2],
        slug: `h-${headingCount}`,
      });
      continue;
    }

    if (/^-{4,}$/.test(line.trim())) {
      flush();
      blocks.push({ type: 'rule' });
      continue;
    }

    if (/^[*#;:]/.test(line)) {
      flush();
      const items: WikiBlock['items'] = [];
      let index = i;
      while (index < lines.length && /^[*#;:]/.test(lines[index])) {
        const marker = lines[index].match(/^[*#;:]+/)?.[0] || '*';
        const content = lines[index].slice(marker.length).replace(/^\s+/, '');
        items.push({
          depth: marker.length,
          ordered: marker[marker.length - 1] === '#',
          text: content,
        });
        index += 1;
      }
      blocks.push({ type: 'list', items });
      i = index - 1;
      continue;
    }

    if (line.trim().startsWith('{|')) {
      flush();
      const rows: Array<{ header: boolean; cells: string[] }> = [];
      let caption = '';
      let current: { header: boolean; cells: string[] } | null = null;
      let index = i + 1;
      for (; index < lines.length; index += 1) {
        const row = lines[index].trim();
        if (row.startsWith('|}')) break;
        if (row.startsWith('|+')) {
          caption = row.slice(2).replace(/^[^|]*\|/, '').trim();
          continue;
        }
        if (row.startsWith('|-')) {
          current = { header: false, cells: [] };
          rows.push(current);
          continue;
        }
        if (!row.startsWith('!') && !row.startsWith('|')) continue;
        const header = row.startsWith('!');
        if (!current) {
          current = { header, cells: [] };
          rows.push(current);
        }
        const body = row.slice(1);
        const parts = body.split(header ? '!!' : '||');
        parts.forEach((part) => current!.cells.push(splitCell(part)));
        if (header) current.header = true;
      }
      blocks.push({ type: 'table', rows, caption });
      i = index;
      continue;
    }

    // 独占一行的模板（含多行参数）单独成块，避免和正文挤在一起
    if (line.trim().startsWith('{{')) {
      let buffer = line;
      let end = i;
      while (!/\}\}\s*$/.test(buffer) && end + 1 < lines.length && end - i < 20) {
        end += 1;
        buffer += `\n${lines[end]}`;
      }
      const matched = buffer.trim().match(/^(\{\{[\s\S]*?\}\})([\s\S]*)$/);
      if (matched && !matched[2].trim()) {
        flush();
        blocks.push({ type: 'template', text: matched[1] });
        i = end;
        continue;
      }
    }

    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

export interface WikiHeading {
  id: string;
  level: number;
  text: string;
}

/** 标题的纯文本：去掉链接、粗体、模板等标记 */
function headingPlainText(text: string): string {
  return text
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'''|''/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 从 wikitext 收集标题，id 与正文渲染一致，用于右侧目录 */
export function extractWikiHeadings(text: string): WikiHeading[] {
  return parseBlocks(stripComments(text || ''))
    .filter((block) => block.type === 'heading')
    .map((block) => ({
      id: `wiki-${block.slug}`,
      level: block.level || 2,
      text: headingPlainText(block.text || ''),
    }));
}

export function WikiText({
  text,
  baseUrl,
  className,
  resolveLink,
}: {
  text: string;
  baseUrl?: string;
  className?: string;
  /** 内链优先匹配本地设定 */
  resolveLink?: WikiLinkResolver;
}) {
  const source = stripComments(text || '');
  const redirect = source
    .trimStart()
    .match(/^#(?:redirect|重定向)\s*:?\s*\[\[\s*([^\]|]+)(?:\|[^\]]*)?\]\]/i);

  if (redirect) {
    const target = redirect[1].trim();
    const local = resolveLink?.(target);
    const href = local?.href ?? siteLink(baseUrl, target);
    return (
      <div className={cn('wiki-body', className)}>
        <div className="wiki-redirect">
          <span className="font-mono text-[9px] tracking-[0.14em] text-ink-4">REDIRECT</span>
          <span>本条目重定向到</span>
          {href ? (
            <a
              href={href}
              target={local ? undefined : '_blank'}
              rel={local ? undefined : 'noreferrer'}
              className={local ? 'wiki-link wiki-link-local' : 'wiki-link'}
            >
              {target}
            </a>
          ) : (
            <span className="font-medium text-ink-2">{target}</span>
          )}
        </div>
      </div>
    );
  }

  const blocks = parseBlocks(source);
  return (
    <div className={cn('wiki-body', className)}>
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          const level = block.level || 2;
          const Tag = (level <= 2 ? 'h2' : level === 3 ? 'h3' : 'h4') as 'h2';
          return (
            <Tag
              key={index}
              id={block.slug ? `wiki-${block.slug}` : undefined}
              className={`wiki-h${Math.min(level, 4)} scroll-mt-24`}
            >
              {renderInline(block.text || '', baseUrl, resolveLink)}
            </Tag>
          );
        }
        if (block.type === 'rule') return <hr key={index} className="my-5 border-line" />;
        if (block.type === 'template') {
          return (
            <div key={index} className="wiki-template-block">
              {renderTemplate(block.text || '', baseUrl, resolveLink)}
            </div>
          );
        }
        if (block.type === 'list') {
          const counters = new Map<number, number>();
          return (
            <div key={index} className="my-3 space-y-1">
              {(block.items || []).map((item, itemIndex) => {
                let marker = '•';
                if (item.ordered) {
                  const next = (counters.get(item.depth) || 0) + 1;
                  counters.set(item.depth, next);
                  marker = `${next}.`;
                } else {
                  counters.set(item.depth, 0);
                  marker = item.depth > 1 ? '–' : '•';
                }
                return (
                  <div
                    key={itemIndex}
                    className="flex gap-2 text-[14.5px] leading-[1.9] text-ink-2"
                    style={{ paddingLeft: (item.depth - 1) * 16 }}
                  >
                    <span className="mt-[3px] w-3 shrink-0 text-right font-mono text-[10px] text-ink-4">
                      {marker}
                    </span>
                    <span className="min-w-0">{renderInline(item.text, baseUrl, resolveLink)}</span>
                  </div>
                );
              })}
            </div>
          );
        }
        if (block.type === 'table') {
          return (
            <div key={index} className="my-4 overflow-x-auto">
              <table className="wiki-table">
                {block.caption ? (
                  <caption className="pb-1.5 text-left text-[11px] text-ink-4">
                    {renderInline(block.caption, baseUrl, resolveLink)}
                  </caption>
                ) : null}
                <tbody>
                  {(block.rows || []).map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.cells.map((cell, cellIndex) =>
                        row.header ? (
                          <th key={cellIndex}>{renderInline(cell, baseUrl, resolveLink)}</th>
                        ) : (
                          <td key={cellIndex}>{renderInline(cell, baseUrl, resolveLink)}</td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={index} className="wiki-p">
            {renderInline(block.text || '', baseUrl, resolveLink)}
          </p>
        );
      })}
    </div>
  );
}

function stripComments(source: string): string {
  return source.replace(/<!--[\s\S]*?-->/g, '');
}
