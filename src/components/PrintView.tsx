import { ArrowLeft, Printer } from 'lucide-react';
import { useStore } from '../lib/store';
import { useWorkspace } from '../lib/workspace';
import { href, navigate } from '../lib/hooks';
import { characterByName, groupBeats, pad2, primaryRole, scriptStats } from '../lib/utils';
import type { Beat } from '../types';
import { LineView } from './Line';
import { effectiveCastRoles } from '../../shared/cast-roles.js';
import { Button } from './ui';

function PrintBeatLines({ beat }: { beat: Beat }) {
  const { script, spoilerGuard } = useStore();
  return (
    <div className="space-y-1.5">
      {beat.lines.map((line) => (
        <LineView
          key={line.id}
          line={line}
          character={characterByName(script, line.speaker)}
          guard={spoilerGuard}
        />
      ))}
      {beat.lines.length === 0 ? (
        <p className="text-[11px] text-ink-4">（本镜暂无内容）</p>
      ) : null}
    </div>
  );
}

/** 打印 / 另存 PDF：整部剧本连续排版，屏幕上是预览，打印时按场景分页 */
export function PrintView({ scriptId }: { scriptId: string }) {
  const { script, spoilerGuard } = useStore();
  const { findScript } = useWorkspace();
  const projectName = findScript(scriptId)?.project.name || '';
  if (!script) return null;

  const stats = scriptStats(script);
  const effectiveRoles = effectiveCastRoles(script.scenes);

  const print = () => {
    const root = document.documentElement;
    const wasDark = root.classList.contains('dark');
    // 深色主题的变量在纸上不可读，打印时临时切回浅色
    if (wasDark) {
      root.classList.remove('dark');
      root.classList.add('light');
    }
    const restore = () => {
      if (wasDark) {
        root.classList.add('dark');
        root.classList.remove('light');
      }
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
  };

  return (
    <div className="print-doc mx-auto max-w-[880px]">
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
        <div>
          <div className="text-[12.5px] font-medium text-ink">打印预览</div>
          <p className="mt-0.5 text-[10.5px] text-ink-4">
            整部剧本连续排版，每个场景单独一页。浏览器打印时选「另存为 PDF」即可导出。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => navigate(href.script(scriptId))}>
            <ArrowLeft size={13} />
            返回剧本
          </Button>
          <Button variant="primary" onClick={print}>
            <Printer size={13} />
            打印 / 另存 PDF
          </Button>
        </div>
      </div>

      <article className="print-sheet rounded-2xl border border-line bg-surface px-8 py-10 shadow-[0_20px_60px_-40px_rgba(20,18,12,0.45)] sm:px-12 sm:py-14">
        <header className="border-b border-line pb-6">
          <div className="font-mono text-[9px] uppercase tracking-[0.3em] text-ink-4">
            Game Script
          </div>
          <h1 className="mt-2 text-[30px] font-semibold leading-[1.15] tracking-[-0.02em] text-ink">
            {script.meta.title || '未命名剧本'}
          </h1>
          {script.meta.subtitle ? (
            <p className="mt-1.5 text-[14px] text-ink-3">{script.meta.subtitle}</p>
          ) : null}
          {script.meta.logline ? (
            <p className="mt-3 max-w-[560px] text-[12.5px] leading-[1.9] text-ink-2">
              {script.meta.logline}
            </p>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9.5px] text-ink-4">
            {projectName ? <span>项目 {projectName}</span> : null}
            {script.meta.author ? <span>作者 {script.meta.author}</span> : null}
            <span>
              {stats.scenes} 场 · {stats.beats} 分镜 · {stats.lines} 行 · {stats.words} 字
            </span>
            <span>
              导出 {new Date().toLocaleDateString('zh-CN', { hour12: false })}
            </span>
          </div>
        </header>

        {script.characters.length ? (
          <section className="mt-6 border-b border-line pb-5">
            <div className="font-mono text-[9px] uppercase tracking-[0.3em] text-ink-4">
              角色档案
            </div>
            <div className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {script.characters.map((character) => {
                const role = primaryRole(character);
                return (
                  <p key={character.id} className="text-[10.5px] leading-[1.75] text-ink-3">
                    <span className="font-medium text-ink-2">{character.name}</span>
                    {role ? <span className="text-ink-3">（{role}）</span> : null}
                    {character.desc ? <span className="text-ink-4"> —— {character.desc}</span> : null}
                  </p>
                );
              })}
            </div>
          </section>
        ) : null}

        {script.scenes.map((scene, si) => (
          <section key={scene.id} className="print-scene mt-10">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-[10px] text-ink-4">{pad2(si + 1)}</span>
              <h2 className="text-[19px] font-semibold tracking-tight text-ink">
                {scene.title || '未命名场景'}
              </h2>
            </div>

            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-ink-4">
              {scene.time ? <span>时间：{scene.time}</span> : null}
              {scene.location ? <span>地点：{scene.location}</span> : null}
            </div>

            {scene.cast.length ? (
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-3">
                人物：
                {scene.cast
                  .map((name) => {
                    const role =
                      effectiveRoles[scene.id]?.[name]?.role ||
                      primaryRole(characterByName(script, name));
                    return role ? `${name}（${role}）` : name;
                  })
                  .join('、')}
              </p>
            ) : null}

            {scene.summary ? (
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-4">{scene.summary}</p>
            ) : null}

            <div className="mt-5 space-y-6">
              {groupBeats(scene.beats).map((group) => {
                if (group.branch) {
                  return (
                    <div key={group.key} className="border-l-2 border-[#0f9488]/60 pl-4">
                      <div className="mb-2 flex items-baseline gap-2">
                        <span className="border border-[#0f9488]/50 px-1 py-[1px] font-mono text-[8.5px] font-semibold tracking-[0.14em] text-[#0f9488]">
                          分支
                        </span>
                        <span className="text-[9.5px] text-ink-4">
                          {group.items.length} 支 · 择一进入
                        </span>
                      </div>
                      {group.items.map(({ beat }, branchIndex) => (
                        <div key={beat.id} className={branchIndex ? 'mt-3' : ''}>
                          <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-mono text-[9px] font-semibold tracking-[0.1em] text-[#0f9488]">
                              分支 {pad2(branchIndex + 1)}
                            </span>
                            <span className="text-[11.5px] font-medium text-ink">
                              {beat.title || '未命名分支'}
                            </span>
                          </div>
                          <PrintBeatLines beat={beat} />
                        </div>
                      ))}
                    </div>
                  );
                }

                if (group.condition) {
                  const { beat } = group.items[0];
                  return (
                    <div
                      key={group.key}
                      className="border-l-2 border-dashed border-[#b45309]/70 pl-4"
                    >
                      <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="border border-[#b45309]/50 px-1 py-[1px] font-mono text-[8.5px] font-semibold tracking-[0.14em] text-[#b45309]">
                          条件
                        </span>
                        <span className="text-[11.5px] font-medium text-ink">
                          {beat.title || '未命名条件'}
                        </span>
                        <span className="text-[9px] text-ink-4">满足时播放</span>
                      </div>
                      <PrintBeatLines beat={beat} />
                    </div>
                  );
                }

                const { beat, index } = group.items[0];
                return (
                  <div key={group.key}>
                    <h3 className="mb-2 font-mono text-[9px] tracking-[0.2em] text-ink-4">
                      {pad2(index + 1)} · {(beat.title || '未命名分镜').toUpperCase()}
                    </h3>
                    <PrintBeatLines beat={beat} />
                  </div>
                );
              })}
              {scene.beats.length === 0 ? (
                <p className="text-[11px] text-ink-4">（本场暂无分镜）</p>
              ) : null}
            </div>
          </section>
        ))}
      </article>
    </div>
  );
}
