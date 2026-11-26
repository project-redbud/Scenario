import type { ReactNode } from 'react';
import { BookOpen, Layers, Users } from 'lucide-react';
import type { Route } from '../types';
import { useStore } from '../lib/store';
import { cn, pad2 } from '../lib/utils';

function NavItem({
  href,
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
      href={href}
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

export function SidebarInner({
  route,
  onNavigate,
}: {
  route: Route;
  onNavigate?: () => void;
}) {
  const { script } = useStore();
  if (!script) return null;

  const activeSceneId = route.name === 'scene' ? route.id : null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-3 py-6">
        <div className="rule-label px-2 pb-2">工作台</div>
        <nav className="space-y-0.5">
          <NavItem
            href="#/overview"
            active={route.name === 'overview'}
            icon={<Layers size={14} />}
            onNavigate={onNavigate}
          >
            剧本总览
          </NavItem>
          <NavItem
            href="#/characters"
            active={route.name === 'characters'}
            icon={<Users size={14} />}
            badge={script.characters.length}
            onNavigate={onNavigate}
          >
            角色档案
          </NavItem>
        </nav>

        <div className="mt-7 flex items-center justify-between px-2 pb-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-ink-4">剧本</span>
          <span className="font-mono text-[10px] text-ink-4">{script.scenes.length} 场</span>
        </div>

        <nav className="space-y-0.5">
          {script.scenes.map((scene, index) => {
            const active = scene.id === activeSceneId;
            return (
              <div key={scene.id}>
                <a
                  href={`#/scene/${scene.id}`}
                  onClick={onNavigate}
                  className={cn(
                    'group flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] leading-[1.5] transition-colors',
                    active
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
                  )}
                >
                  <span
                    className={cn(
                      'mt-[1px] shrink-0 font-mono text-[10px]',
                      active ? 'text-accent' : 'text-ink-4',
                    )}
                  >
                    {pad2(index + 1)}
                  </span>
                  <span className="min-w-0 flex-1">{scene.title}</span>
                  <BookOpen
                    size={11}
                    className={cn(
                      'mt-1 shrink-0 transition-opacity',
                      active ? 'text-accent opacity-100' : 'text-ink-4 opacity-0 group-hover:opacity-100',
                    )}
                  />
                </a>

                {active && scene.beats.length > 0 ? (
                  <div className="mb-1 ml-[18px] mt-0.5 border-l border-line pl-2">
                    {scene.beats.map((beat, beatIndex) => {
                      const beatActive = route.name === 'scene' && route.beatId === beat.id;
                      return (
                        <a
                          key={beat.id}
                          href={`#/scene/${scene.id}/${beat.id}`}
                          onClick={onNavigate}
                          className={cn(
                            '-ml-px flex items-baseline gap-1.5 border-l-2 py-[5px] pl-2 pr-1 text-[11.5px] leading-[1.4] transition-colors',
                            beatActive
                              ? 'border-accent text-accent'
                              : 'border-transparent text-ink-3 hover:border-line-strong hover:text-ink',
                          )}
                        >
                          <span className="font-mono text-[9px] opacity-60">{pad2(beatIndex + 1)}</span>
                          <span className="min-w-0 flex-1">{beat.title || '未命名分镜'}</span>
                        </a>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            window.dispatchEvent(new Event('scenario:import'));
          }}
          className="mt-7 flex w-full items-center gap-2 rounded-lg border border-dashed border-line-strong px-2.5 py-2 text-left text-[11.5px] text-ink-3 transition-colors hover:border-accent/40 hover:text-accent"
        >
          <span className="font-mono text-[13px] leading-none">+</span>
          导入剧本文本
        </button>
      </div>

      <div className="border-t border-line px-4 py-3">
        <div className="flex items-center justify-between font-mono text-[10px] text-ink-4">
          <span className="truncate">{script.meta.title}</span>
          <span>v0.1</span>
        </div>
        <div className="mt-1 truncate text-[10px] text-ink-4">
          {script.meta.author || '未署名'}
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
