import { Archive, ArrowUpRight, Plus } from 'lucide-react';
import { href, navigate } from '../lib/hooks';
import { useWorkspace } from '../lib/workspace';
import { formatDate, initial, tint } from '../lib/utils';
import { Button, EmptyHint, StatGrid } from './ui';

export function SitesView({ onCreate }: { onCreate: () => void }) {
  const { tree } = useWorkspace();
  if (!tree) return null;

  const projectCount = tree.sites.reduce((total, site) => total + site.projects.length, 0);
  const scriptCount = tree.sites.reduce(
    (total, site) =>
      total + site.projects.reduce((count, project) => count + project.scripts.length, 0),
    0,
  );
  const wordCount = tree.sites.reduce(
    (total, site) =>
      total +
      site.projects.reduce(
        (count, project) =>
          count + project.scripts.reduce((sum, script) => sum + (script.stats?.words || 0), 0),
        0,
      ),
    0,
  );

  return (
    <div className="anim-in mx-auto w-full max-w-[1060px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[9.5px] tracking-[0.3em] text-accent">
            WORKSPACE · 站点
          </div>
          <h1 className="mt-3 text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
            站点
          </h1>
          <p className="mt-2 max-w-[560px] text-[12px] leading-[1.9] text-ink-3">
            站点下放项目，项目下放剧本。每个剧本有独立的角色、场次与分镜。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => navigate(href.trash())}>
            <Archive size={13} />
            归档
          </Button>
          <Button variant="primary" onClick={onCreate}>
            <Plus size={13} />
            新增站点
          </Button>
        </div>
      </div>

      <div className="mt-7">
        <StatGrid
          items={[
            { label: '站点', value: tree.sites.length, unit: 'SITES' },
            { label: '项目', value: projectCount, unit: 'PROJECTS' },
            { label: '剧本', value: scriptCount, unit: 'SCRIPTS' },
            { label: '字数', value: wordCount, unit: 'CHARS' },
          ]}
        />
      </div>

      {tree.sites.length === 0 ? (
        <div className="mt-8">
          <EmptyHint
            action={
              <Button variant="soft" onClick={onCreate}>
                <Plus size={13} />
                创建第一个站点
              </Button>
            }
          >
            还没有站点。站点是最外层的容器，比如「某个游戏世界」或「某个系列」。
          </EmptyHint>
        </div>
      ) : (
        <div className="mt-8 space-y-3">
          {tree.sites.map((site) => {
            const scripts = site.projects.reduce(
              (count, project) => count + project.scripts.length,
              0,
            );
            return (
              <a
                key={site.id}
                href={href.site(site.id)}
                className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-line bg-surface p-5 transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_16px_38px_-24px_rgba(20,18,12,0.4)]"
              >
                <span
                  className="absolute inset-y-4 left-0 w-[3px] rounded-r"
                  style={{ background: tint(site.color, 0.75) }}
                />
                <div
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[16px] font-semibold"
                  style={{ background: tint(site.color, 0.12), color: site.color }}
                >
                  {initial(site.name)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2 className="truncate text-[15.5px] font-medium text-ink">{site.name}</h2>
                    <span className="font-mono text-[9.5px] text-ink-4">
                      {site.projects.length} 项目 / {scripts} 剧本
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-1 text-[11.5px] leading-[1.8] text-ink-3">
                    {site.description || '还没有描述，可在站点设置里补上。'}
                  </p>
                  {site.projects.length ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {site.projects.slice(0, 3).map((project) => (
                        <span
                          key={project.id}
                          className="rounded-full border border-line bg-surface-2 px-2 py-[2px] text-[9.5px] text-ink-3"
                        >
                          {project.name}
                        </span>
                      ))}
                      {site.projects.length > 3 ? (
                        <span className="px-1 py-[2px] font-mono text-[9px] text-ink-4">
                          +{site.projects.length - 3}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="hidden shrink-0 text-right sm:block">
                  <div className="font-mono text-[9px] text-ink-4">更新于</div>
                  <div className="mt-1 font-mono text-[9.5px] text-ink-3">
                    {formatDate(site.updatedAt)}
                  </div>
                </div>
                <ArrowUpRight
                  size={16}
                  className="shrink-0 text-ink-4 transition-all group-hover:-translate-y-0.5 group-hover:text-accent"
                />
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
