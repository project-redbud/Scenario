import { useState } from 'react';
import { Archive, ArrowUpRight, BookOpen, ChevronDown, ChevronUp, Download, FilePlus2, Settings2, Users } from 'lucide-react';
import { href } from '../lib/hooks';
import { useWorkspace } from '../lib/workspace';
import type { ProjectNode, SiteNode } from '../types';
import { formatDate, pad2, primaryRole, tint } from '../lib/utils';
import { Avatar, Button, EmptyHint, IconButton, StatGrid, StatusBadge, useToast } from './ui';
import { exportProjectStory } from '../lib/storyExport';

export function ProjectView({
  project,
  site,
  onCreateScript,
  onEdit,
  onArchive,
  onExport,
}: {
  project: ProjectNode;
  site: SiteNode;
  onCreateScript: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onExport: () => void;
}) {
  const { moveScript } = useWorkspace();
  const toast = useToast();
  const [moving, setMoving] = useState('');
  const [storyBusy, setStoryBusy] = useState(false);

  const exportStory = async () => {
    setStoryBusy(true);
    try {
      await exportProjectStory(project);
      toast('剧情已导出（Markdown，含角色档案）');
    } catch (err) {
      toast(err instanceof Error ? err.message : '导出剧情失败', 'error');
    } finally {
      setStoryBusy(false);
    }
  };

  const move = async (scriptId: string, dir: -1 | 1) => {
    if (moving) return;
    setMoving(scriptId);
    const result = await moveScript(project.id, scriptId, dir);
    setMoving('');
    if (!result.ok) toast(result.error || '排序失败', 'error');
  };

  const sceneTotal = project.scripts.reduce(
    (sum, script) => sum + (script.stats?.scenes || 0),
    0,
  );
  const beatTotal = project.scripts.reduce(
    (sum, script) => sum + (script.stats?.beats || 0),
    0,
  );
  const characters = project.characters || [];
  const wordTotal = project.scripts.reduce(
    (sum, script) => sum + (script.stats?.words || 0),
    0,
  );

  return (
    <div className="anim-in mx-auto w-full max-w-[1060px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[9.5px] tracking-[0.28em] text-accent">
            <a
              href={href.site(site.id)}
              className="transition-colors hover:text-ink"
              title={site.name}
            >
              {site.name}
            </a>
            <span className="text-ink-4">/</span>
            PROJECT
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <h1 className="min-w-0 truncate text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
              {project.name}
            </h1>
            <StatusBadge status={project.status} />
          </div>
          <p className="mt-2 max-w-[620px] text-[12px] leading-[1.9] text-ink-3">
            {project.description || '还没有描述，可在项目设置里补上。'}
          </p>
          <div className="mt-2 font-mono text-[9px] text-ink-4">
            更新于 {formatDate(project.updatedAt)}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <IconButton onClick={onArchive} title="移到归档" aria-label="归档项目">
            <Archive size={15} />
          </IconButton>
          <Button
            variant="outline"
            onClick={() => void exportStory()}
            disabled={storyBusy}
            title="导出便于阅读的剧情（Markdown，含角色档案）"
          >
            <BookOpen size={13} />
            <span className="hidden sm:inline">{storyBusy ? '生成中…' : '导出剧情'}</span>
          </Button>
          <Button variant="outline" onClick={onExport} title="导出项目（含全部剧本）">
            <Download size={13} />
            <span className="hidden sm:inline">导出</span>
          </Button>
          <Button variant="outline" onClick={onEdit}>
            <Settings2 size={13} />
            项目设置
          </Button>
          <Button variant="primary" onClick={onCreateScript}>
            <FilePlus2 size={13} />
            新增剧本
          </Button>
        </div>
      </div>

      <div className="mt-7">
        <StatGrid
          items={[
            { label: '剧本', value: project.scripts.length, unit: 'SCRIPTS' },
            { label: '场次', value: sceneTotal, unit: 'SCENES' },
            { label: '分镜', value: beatTotal, unit: 'SHOTS' },
            { label: '字数', value: wordTotal, unit: 'CHARS' },
          ]}
        />
      </div>

      <div className="mt-10 flex items-end justify-between gap-4">
        <div>
          <div className="rule-label">剧本</div>
          <h2 className="mt-2.5 text-[19px] font-semibold tracking-tight text-ink">
            {project.scripts.length ? `${project.scripts.length} 部剧本` : '还没有剧本'}
          </h2>
        </div>
      </div>

      {project.scripts.length === 0 ? (
        <div className="mt-5">
          <EmptyHint
            action={
              <Button variant="soft" onClick={onCreateScript}>
                <FilePlus2 size={13} />
                创建第一部剧本
              </Button>
            }
          >
            剧本是实际写作的地方：场景、分镜、动作、台词与角色都挂在它下面。
          </EmptyHint>
        </div>
      ) : (
        <div className="mt-5 space-y-2.5">
          {project.scripts.map((script, index) => (
            <div key={script.id} className="group/row flex items-stretch gap-1.5">
            <a
              href={href.script(script.id)}
              className="group flex min-w-0 flex-1 items-center gap-4 rounded-2xl border border-line bg-surface px-4 py-4 transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_14px_34px_-22px_rgba(20,18,12,0.4)] sm:px-5"
            >
              <div className="w-[40px] shrink-0 font-mono text-[24px] leading-none text-ink-4 transition-colors group-hover:text-accent">
                {pad2(index + 1)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <h3 className="truncate text-[14.5px] font-medium text-ink">{script.title}</h3>
                  {script.subtitle ? (
                    <span className="truncate font-mono text-[9.5px] text-ink-4">
                      {script.subtitle}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-ink-3">
                  <span className="font-mono">{pad2(script.stats?.scenes || 0)} SCENES</span>
                  <span className="text-line-strong">/</span>
                  <span>{script.stats?.beats || 0} 分镜</span>
                  <span className="text-line-strong">/</span>
                  <span>{script.stats?.lines || 0} 行</span>
                  <span className="text-line-strong">/</span>
                  <span>{script.stats?.words || 0} 字</span>
                </div>
              </div>
              <div className="hidden shrink-0 text-right sm:block">
                <div className="font-mono text-[8.5px] text-ink-4">更新于</div>
                <div className="mt-1 font-mono text-[9px] text-ink-3">
                  {formatDate(script.updatedAt)}
                </div>
              </div>
              <ArrowUpRight
                size={15}
                className="shrink-0 text-ink-4 transition-all group-hover:-translate-y-0.5 group-hover:text-accent"
              />
            </a>
            <div className="flex flex-col justify-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/row:opacity-100">
              <IconButton
                className="!h-7 !w-7"
                title="上移剧本"
                aria-label={`上移 ${script.title}`}
                disabled={index === 0 || moving === script.id}
                onClick={() => void move(script.id, -1)}
              >
                <ChevronUp size={13} />
              </IconButton>
              <IconButton
                className="!h-7 !w-7"
                title="下移剧本"
                aria-label={`下移 ${script.title}`}
                disabled={index === project.scripts.length - 1 || moving === script.id}
                onClick={() => void move(script.id, 1)}
              >
                <ChevronDown size={13} />
              </IconButton>
            </div>
            </div>
          ))}
        </div>
      )}

      <section id="p-characters" className="mt-10 scroll-mt-24">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <Users size={14} className="self-center text-ink-4" />
            <h2 className="text-[16px] font-semibold tracking-tight text-ink">角色档案</h2>
            <span className="font-mono text-[10px] text-ink-4">{characters.length} 位</span>
            <span className="text-[10px] text-ink-4">项目内剧本共用</span>
          </div>
          <a
            href={href.projectCharacters(project.id)}
            className="group flex items-center gap-1 text-[11px] text-ink-3 transition-colors hover:text-accent"
          >
            查看完整档案
            <ArrowUpRight size={12} className="transition-transform group-hover:-translate-y-0.5" />
          </a>
        </div>

        {characters.length === 0 ? (
          <p className="mt-4 text-[11.5px] text-ink-4">
            还没有角色。
            <a
              href={href.projectCharacters(project.id)}
              className="ml-1 text-accent hover:underline"
            >
              去添加 →
            </a>
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            {characters.slice(0, 8).map((character) => (
              <a
                key={character.id}
                href={href.projectCharacters(project.id)}
                className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 transition-colors hover:border-line-strong hover:bg-surface-2"
                title={character.desc || character.name}
              >
                <Avatar name={character.name} color={character.color} size={22} />
                <span className="text-[11.5px] text-ink-2">{character.name}</span>
                <span className="max-w-[80px] truncate text-[9.5px] text-ink-4">
                  {primaryRole(character)}
                </span>
              </a>
            ))}
            {characters.length > 8 ? (
              <a
                href={href.projectCharacters(project.id)}
                className="flex items-center rounded-full border border-dashed border-line-strong px-3 py-1 font-mono text-[10px] text-ink-4 transition-colors hover:border-accent/40 hover:text-accent"
              >
                +{characters.length - 8}
              </a>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
