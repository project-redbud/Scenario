import { useScrollSpy } from '../lib/hooks';
import { href } from '../lib/hooks';
import { useStore } from '../lib/store';
import type { Scene } from '../types';
import { aliasColor, characterByName, cn, pad2, primaryRole, sceneAlias, sceneStats } from '../lib/utils';
import { effectiveCastRoles } from '../../shared/cast-roles.js';
import { Avatar } from './ui';

export function Rail({ scene, scriptId }: { scene: Scene; scriptId: string }) {
  const { script, spoilerGuard } = useStore();
  const effective = script ? effectiveCastRoles(script.scenes) : {};
  const sceneRoles = effective[scene.id] || {};
  const active = useScrollSpy(scene.beats.map((beat) => `beat-${beat.id}`));
  const stats = sceneStats(scene);

  if (!script) return null;

  const dialogueCount = (name: string) =>
    scene.beats.reduce(
      (total, beat) => total + beat.lines.filter((line) => line.speaker === name).length,
      0,
    );

  return (
    <aside className="no-print sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[272px] shrink-0 overflow-y-auto pl-8 pr-6 xl:block">
      <div className="py-9">
        <div className="rule-label">本场角色</div>
        <div className="mt-3 space-y-0.5">
          {scene.cast.length === 0 ? (
            <p className="px-1 text-[11.5px] text-ink-4">尚未标注出场人物</p>
          ) : (
            scene.cast.map((name) => {
              const character = characterByName(script, name);
              const alias = spoilerGuard ? sceneAlias(scene, name) : '';
              const shown = alias || name;
              const color = alias ? aliasColor(alias) : character?.color || '#7d7668';
              const role = alias
                ? '身份未明'
                : sceneRoles[name]?.role || primaryRole(character) || '未标注身份';
              return (
                <div
                  key={name}
                  className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-ink/5"
                >
                  <Avatar name={shown} color={color} size={24} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium text-ink">{shown}</div>
                    <div className="truncate text-[10px] text-ink-4">{role}</div>
                  </div>
                  <span className="shrink-0 font-mono text-[9.5px] text-ink-4">
                    {dialogueCount(name)}
                  </span>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-8 flex items-center justify-between">
          <span className="rule-label flex-1">分镜</span>
          <span className="pl-3 font-mono text-[9.5px] text-ink-4">{scene.beats.length}</span>
        </div>
        <nav className="mt-2 border-l border-line">
          {scene.beats.map((beat, index) => {
            const isActive = active === `beat-${beat.id}`;
            return (
              <a
                key={beat.id}
                href={href.scene(scriptId, scene.id, beat.id)}
                className={cn(
                  '-ml-px flex items-baseline gap-1.5 border-l-2 py-[5px] pl-3 pr-1 text-[11.5px] leading-[1.45] transition-colors',
                  isActive
                    ? 'border-accent font-medium text-accent'
                    : 'border-transparent text-ink-3 hover:border-line-strong hover:text-ink',
                )}
              >
                <span className="font-mono text-[9px] opacity-60">{pad2(index + 1)}</span>
                <span className="min-w-0 flex-1">{beat.title || '未命名分镜'}</span>
              </a>
            );
          })}
        </nav>

        <div className="rule-label mt-8">场景数据</div>
        <dl className="mt-2.5 space-y-1.5">
          {[
            ['分镜', stats.beats],
            ['行数', stats.lines],
            ['台词', stats.dialogue],
            ['动作 / 旁白', stats.lines - stats.dialogue],
            ['字数', stats.words],
          ].map(([label, value]) => (
            <div key={label as string} className="flex items-baseline justify-between">
              <dt className="text-[11px] text-ink-4">{label}</dt>
              <dd className="font-mono text-[11px] text-ink-2">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-8 rounded-xl border border-line bg-surface-2/70 p-3">
          <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink-4">FORMAT</div>
          <p className="mt-1.5 text-[10.5px] leading-[1.8] text-ink-3">
            括注中的动作直接写在台词内，播放时与台词同步呈现。
          </p>
        </div>
      </div>
    </aside>
  );
}
