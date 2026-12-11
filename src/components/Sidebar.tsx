import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Archive,
  BookMarked,
  Building2,
  ChevronRight,
  FileText,
  Layers,
  Search,
  Users,
} from 'lucide-react';
import type { Route } from '../types';
import { href } from '../lib/hooks';
import { useStore } from '../lib/store';
import { useWorkspace } from '../lib/workspace';
import { refreshLore, useLoreStore } from '../lib/loreStore';
import { cn, pad2 } from '../lib/utils';

function NavItem({
  href: link,
  active,
  icon,
  children,
  badge,
  onNavigate,
}: {
  href: string;
  active: boolean;
  icon: ReactNode;
  children: ReactNode;
  badge?: ReactNode;
  onNavigate?: () => void;
}) {
  return (
    <a
      href={link}
      onClick={onNavigate}
      className={cn(
        'group flex items-center gap-2 rounded-lg px-2.5 py-[7px] text-[12.5px] transition-colors',
        active
          ? 'bg-accent-soft font-medium text-accent'
          : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
      )}
    >
      <span className={cn('shrink-0', active ? 'text-accent' : 'text-ink-4')}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {badge ? (
        <span className="font-mono text-[10px] text-ink-4 group-hover:text-ink-3">{badge}</span>
      ) : null}
    </a>
  );
}

function ScopeRow({
  label,
  name,
  link,
  active,
  onNavigate,
}: {
  label: string;
  name: string;
  link: string;
  active?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <a
      href={link}
      onClick={onNavigate}
      className={cn(
        'group flex items-center gap-2 rounded-lg px-2 py-[6px] transition-colors',
        active ? 'text-accent' : 'hover:bg-ink/5',
      )}
    >
      <span className="w-[26px] shrink-0 font-mono text-[8px] tracking-[0.1em] text-ink-4">
        {label}
      </span>
      <span
        className={cn(
          'min-w-0 flex-1 truncate text-[12px]',
          active ? 'font-medium text-accent' : 'text-ink-2 group-hover:text-ink',
        )}
      >
        {name}
      </span>
      <ChevronRight size={11} className="shrink-0 text-ink-4" />
    </a>
  );
}

export function SidebarInner({
  route,
  onNavigate,
}: {
  route: Route;
  onNavigate?: () => void;
}) {
  const { tree, findSite, findProject, findScript } = useWorkspace();
  const { script } = useStore();
  const lore = useLoreStore();
  const [loreQuery, setLoreQuery] = useState('');
  const loreActiveId = route.name === 'lore' ? route.entryId : undefined;

  useEffect(() => {
    if (route.name === 'lore') void refreshLore();
  }, [route.name]);

  const filteredLore = useMemo(() => {
    const q = loreQuery.trim().toLowerCase();
    if (!q) return lore.entries;
    return lore.entries.filter(
      (entry) => entry.title.toLowerCase().includes(q) || entry.body.toLowerCase().includes(q),
    );
  }, [lore.entries, loreQuery]);

  if (!tree) return null;

  const scriptRef = route.name === 'script' ? findScript(route.scriptId) : null;
  const projectRef =
    route.name === 'project'
      ? findProject(route.projectId)
      : scriptRef
        ? { site: scriptRef.site, project: scriptRef.project }
        : null;
  const siteNode =
    route.name === 'site' ? findSite(route.siteId) : (projectRef?.site ?? null);

  const totalScripts = tree.sites.reduce(
    (total, site) =>
      total + site.projects.reduce((count, project) => count + project.scripts.length, 0),
    0,
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-3 py-5">
        <div className="rounded-xl border border-line bg-surface p-1">
          <ScopeRow
            label="站点"
            name={siteNode?.name || '全部站点'}
            link={siteNode ? href.site(siteNode.id) : href.sites()}
            active={route.name === 'sites' || route.name === 'site'}
            onNavigate={onNavigate}
          />
          {projectRef ? (
            <ScopeRow
              label="项目"
              name={projectRef.project.name}
              link={href.project(projectRef.project.id)}
              active={route.name === 'project'}
              onNavigate={onNavigate}
            />
          ) : null}
          {scriptRef ? (
            <ScopeRow
              label="剧本"
              name={script?.meta.title || scriptRef.script.title}
              link={href.script(scriptRef.script.id)}
              active={route.name === 'script'}
              onNavigate={onNavigate}
            />
          ) : null}
        </div>

        {route.name === 'project' ? (
          <div className="mt-5 space-y-0.5">
            <NavItem
              href={href.projectCharacters(route.projectId)}
              active={route.view === 'characters'}
              icon={<Users size={14} />}
              badge={projectRef?.project.characters?.length ?? 0}
              onNavigate={onNavigate}
            >
              角色档案
            </NavItem>
          </div>
        ) : null}

        {route.name === 'script' ? (
          <>
            <div className="mt-5 space-y-0.5">
              <NavItem
                href={href.script(route.scriptId)}
                active={route.view === 'overview'}
                icon={<Layers size={14} />}
                onNavigate={onNavigate}
              >
                剧本总览
              </NavItem>
              {scriptRef ? (
                <NavItem
                  href={href.projectCharacters(scriptRef.project.id)}
                  active={false}
                  icon={<Users size={14} />}
                  badge={scriptRef.project.characters?.length ?? 0}
                  onNavigate={onNavigate}
                >
                  角色档案
                </NavItem>
              ) : null}
            </div>

            <div className="mt-6 flex items-center justify-between px-2 pb-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-4">
                场次
              </span>
              <span className="font-mono text-[10px] text-ink-4">
                {script?.scenes.length ?? 0}
              </span>
            </div>

            {script ? (
              <nav className="space-y-0.5">
                {script.scenes.map((scene, index) => {
                  const active = route.view === 'scene' && route.sceneId === scene.id;
                  return (
                    <a
                      key={scene.id}
                      href={href.scene(route.scriptId, scene.id)}
                      onClick={onNavigate}
                      className={cn(
                        'group flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[12px] leading-[1.5] transition-colors',
                        active
                          ? 'bg-accent-soft font-medium text-accent'
                          : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-[1px] shrink-0 font-mono text-[9.5px]',
                          active ? 'text-accent' : 'text-ink-4',
                        )}
                      >
                        {pad2(index + 1)}
                      </span>
                      <span className="min-w-0 flex-1">{scene.title}</span>
                      <span className="mt-[1px] shrink-0 font-mono text-[8.5px] text-ink-4">
                        {scene.beats.length}
                      </span>
                    </a>
                  );
                })}
                {script.scenes.length === 0 ? (
                  <p className="px-2.5 text-[10.5px] text-ink-4">还没有场次</p>
                ) : null}
              </nav>
            ) : (
              <p className="px-2.5 text-[10.5px] text-ink-4">加载中…</p>
            )}

            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                window.dispatchEvent(new Event('scenario:import'));
              }}
              className="mt-6 flex w-full items-center gap-2 rounded-lg border border-dashed border-line-strong px-2.5 py-2 text-left text-[11.5px] text-ink-3 transition-colors hover:border-accent/40 hover:text-accent"
            >
              <span className="font-mono text-[13px] leading-none">+</span>
              导入剧本文本
            </button>
          </>
        ) : null}

        {route.name === 'project' && projectRef ? (
          <>
            <div className="mt-6 flex items-center justify-between px-2 pb-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-4">
                剧本
              </span>
              <span className="font-mono text-[10px] text-ink-4">
                {projectRef.project.scripts.length}
              </span>
            </div>
            <nav className="space-y-0.5">
              {projectRef.project.scripts.map((item, index) => (
                <a
                  key={item.id}
                  href={href.script(item.id)}
                  onClick={onNavigate}
                  className="group flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[12px] leading-[1.5] text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink"
                >
                  <span className="mt-[1px] shrink-0 font-mono text-[9.5px] text-ink-4">
                    {pad2(index + 1)}
                  </span>
                  <span className="min-w-0 flex-1">{item.title}</span>
                  <FileText size={11} className="mt-0.5 shrink-0 text-ink-4" />
                </a>
              ))}
              {projectRef.project.scripts.length === 0 ? (
                <p className="px-2.5 text-[10.5px] text-ink-4">还没有剧本</p>
              ) : null}
            </nav>
          </>
        ) : null}

        {route.name === 'site' && siteNode ? (
          <>
            <div className="mt-6 flex items-center justify-between px-2 pb-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-4">
                项目
              </span>
              <span className="font-mono text-[10px] text-ink-4">{siteNode.projects.length}</span>
            </div>
            <nav className="space-y-0.5">
              {siteNode.projects.map((project, index) => (
                <a
                  key={project.id}
                  href={href.project(project.id)}
                  onClick={onNavigate}
                  className="group flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[12px] leading-[1.5] text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink"
                >
                  <span className="mt-[2px] shrink-0 font-mono text-[9.5px] text-ink-4">
                    {pad2(index + 1)}
                  </span>
                  <span className="min-w-0 flex-1">{project.name}</span>
                  <span
                    className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: project.color }}
                  />
                </a>
              ))}
              {siteNode.projects.length === 0 ? (
                <p className="px-2.5 text-[10.5px] text-ink-4">还没有项目</p>
              ) : null}
            </nav>
          </>
        ) : null}

        {route.name === 'sites' ? (
          <>
            <div className="mt-6 flex items-center justify-between px-2 pb-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-4">
                站点列表
              </span>
              <span className="font-mono text-[10px] text-ink-4">{tree.sites.length}</span>
            </div>
            <nav className="space-y-0.5">
              {tree.sites.map((site, index) => (
                <a
                  key={site.id}
                  href={href.site(site.id)}
                  onClick={onNavigate}
                  className="group flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[12px] leading-[1.5] text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink"
                >
                  <span className="mt-[2px] shrink-0 font-mono text-[9.5px] text-ink-4">
                    {pad2(index + 1)}
                  </span>
                  <span className="min-w-0 flex-1">{site.name}</span>
                  <Building2 size={11} className="mt-0.5 shrink-0 text-ink-4" />
                </a>
              ))}
            </nav>
          </>
        ) : null}

        {route.name === 'lore' ? (
          <>
            <div className="mt-5 flex items-center justify-between px-2 pb-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-4">
                设定集
              </span>
              <span className="font-mono text-[10px] text-ink-4">{lore.entries.length}</span>
            </div>
            <div className="px-1">
              <div className="relative">
                <Search
                  size={11}
                  className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-4"
                />
                <input
                  value={loreQuery}
                  onChange={(event) => setLoreQuery(event.target.value)}
                  placeholder="搜索词条"
                  className="field !py-1 !pl-7 !text-[11px]"
                  aria-label="搜索设定"
                />
              </div>
            </div>
            <nav className="mt-2 space-y-0.5">
              {filteredLore.map((entry, index) => (
                <a
                  key={entry.id}
                  href={href.lore(entry.id)}
                  onClick={onNavigate}
                  className={cn(
                    'group flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[12px] leading-[1.5] transition-colors',
                    loreActiveId === entry.id
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
                  )}
                >
                  <span className="mt-[2px] shrink-0 font-mono text-[9.5px] text-ink-4">
                    {pad2(index + 1)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                  <span
                    className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: entry.source === 'wiki' ? '#0f9488' : '#c9c2b2' }}
                    title={entry.source === 'wiki' ? '来自 Wiki' : '本地设定'}
                  />
                </a>
              ))}
              {lore.loading && lore.entries.length === 0 ? (
                <p className="px-2.5 text-[10.5px] text-ink-4">读取中…</p>
              ) : null}
              {!lore.loading && filteredLore.length === 0 ? (
                <p className="px-2.5 text-[10.5px] text-ink-4">
                  {lore.entries.length ? '没有匹配的词条' : '还没有设定'}
                </p>
              ) : null}
            </nav>
          </>
        ) : null}

        <div className="mt-6 border-t border-line pt-3">
          <NavItem
            href={href.lore()}
            active={route.name === 'lore'}
            icon={<BookMarked size={14} />}
            onNavigate={onNavigate}
          >
            设定集
          </NavItem>
          <NavItem
            href={href.trash()}
            active={route.name === 'trash'}
            icon={<Archive size={14} />}
            onNavigate={onNavigate}
          >
            归档
          </NavItem>
        </div>
      </div>

      <div className="border-t border-line px-4 py-3">
        <div className="flex items-center justify-between font-mono text-[10px] text-ink-4">
          <span>剧本工作台</span>
          <span>v{__APP_VERSION__}</span>
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-[9.5px] text-ink-4">
          <span>{tree.sites.length} 站点</span>
          <span className="opacity-50">·</span>
          <span>{totalScripts} 剧本</span>
        </div>
      </div>
    </div>
  );
}

export function Sidebar({ route }: { route: Route }) {
  return (
    <aside className="no-print sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[258px] shrink-0 border-r border-line lg:block">
      <SidebarInner route={route} />
    </aside>
  );
}
