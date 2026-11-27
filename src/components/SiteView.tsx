import { Archive, ArrowUpRight, Plus, Settings2, Upload } from 'lucide-react';
import { href } from '../lib/hooks';
import { useWorkspace } from '../lib/workspace';
import type { SiteNode } from '../types';
import { formatDate, tint } from '../lib/utils';
import { Button, EmptyHint, IconButton, StatGrid, StatusBadge } from './ui';

export function SiteView({
  site,
  onCreateProject,
  onImportProject,
  onEdit,
  onArchive,
}: {
  site: SiteNode;
  onCreateProject: () => void;
  onImportProject: () => void;
  onEdit: () => void;
  onArchive: () => void;
}) {
  const { tree } = useWorkspace();
  if (!tree) return null;

  const scriptTotal = site.projects.reduce(
    (count, project) => count + project.scripts.length,
    0,
  );
  const beatTotal = site.projects.reduce(
    (count, project) =>
      count + project.scripts.reduce((sum, script) => sum + (script.stats?.beats || 0), 0),
    0,
  );
  const wordTotal = site.projects.reduce(
    (count, project) =>
      count + project.scripts.reduce((sum, script) => sum + (script.stats?.words || 0), 0),
    0,
  );

  return (
    <div className="anim-in mx-auto w-full max-w-[1060px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-mono text-[9.5px] tracking-[0.28em] text-accent">
            <span
              className="inline-block h-1.5 w-1.5 rounded-full"
              style={{ background: site.color }}
            />
            SITE
          </div>
          <h1 className="mt-3 truncate text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
            {site.name}
          </h1>
          <p className="mt-2 max-w-[620px] text-[12px] leading-[1.9] text-ink-3">
            {site.description || '还没有描述，可在站点设置里补上。'}
          </p>
          <div className="mt-2 font-mono text-[9px] text-ink-4">
            更新于 {formatDate(site.updatedAt)}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <IconButton onClick={onArchive} title="移到归档" aria-label="归档站点">
            <Archive size={15} />
          </IconButton>
          <Button variant="outline" onClick={onImportProject} title="从项目 JSON 导入">
            <Upload size={13} />
            <span className="hidden sm:inline">导入项目</span>
          </Button>
          <Button variant="outline" onClick={onEdit}>
            <Settings2 size={13} />
            站点设置
          </Button>
          <Button variant="primary" onClick={onCreateProject}>
            <Plus size={13} />
            新增项目
          </Button>
        </div>
      </div>

      <div className="mt-7">
        <StatGrid
          items={[
            { label: '项目', value: site.projects.length, unit: 'PROJECTS' },
            { label: '剧本', value: scriptTotal, unit: 'SCRIPTS' },
            { label: '分镜', value: beatTotal, unit: 'SHOTS' },
            { label: '字数', value: wordTotal, unit: 'CHARS' },
          ]}
        />
      </div>

      <div className="mt-10 flex items-end justify-between gap-4">
        <div>
          <div className="rule-label">项目</div>
          <h2 className="mt-2.5 text-[19px] font-semibold tracking-tight text-ink">
            {site.projects.length ? `${site.projects.length} 个项目` : '还没有项目'}
          </h2>
        </div>
      </div>

      {site.projects.length === 0 ? (
        <div className="mt-5">
          <EmptyHint
            action={
              <Button variant="soft" onClick={onCreateProject}>
                <Plus size={13} />
                创建第一个项目
              </Button>
            }
          >
            项目是剧本的上一层，比如「第一章」「DLC 支线」或「某个角色的个人线」。
          </EmptyHint>
        </div>
      ) : (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {site.projects.map((project) => {
            const scripts = project.scripts.length;
            const beats = project.scripts.reduce(
              (sum, script) => sum + (script.stats?.beats || 0),
              0,
            );
            return (
              <a
                key={project.id}
                href={href.project(project.id)}
                className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface p-5 transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_16px_38px_-24px_rgba(20,18,12,0.4)]"
              >
                <span
                  className="absolute inset-x-0 top-0 h-[2px]"
                  style={{ background: tint(project.color, 0.75) }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 flex-1 truncate text-[14.5px] font-medium text-ink">
                    {project.name}
                  </h3>
                  <StatusBadge status={project.status} />
                </div>
                <p className="mt-2 line-clamp-2 min-h-[34px] text-[11px] leading-[1.75] text-ink-3">
                  {project.description || '还没有项目描述。'}
                </p>
                <div className="mt-3 flex items-center justify-between border-t border-line pt-3 font-mono text-[9.5px] text-ink-4">
                  <span>{scripts} 剧本</span>
                  <span>{beats} 分镜</span>
                  <ArrowUpRight
                    size={13}
                    className="transition-all group-hover:-translate-y-0.5 group-hover:text-accent"
                  />
                </div>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
