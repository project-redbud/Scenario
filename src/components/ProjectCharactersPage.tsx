import { useEffect } from 'react';
import type { ProjectNode } from '../types';
import { href, navigate } from '../lib/hooks';
import { useWorkspace } from '../lib/workspace';
import { ProjectCharacters } from './ProjectCharacters';

export function ProjectCharactersPage({ project }: { project: ProjectNode }) {
  return (
    <div className="anim-in mx-auto w-full max-w-[1060px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="rule-label">CAST</div>
          <h1 className="mt-2 text-[26px] font-semibold tracking-tight text-ink sm:text-[30px]">
            角色档案
          </h1>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-3">
            {project.name}的角色档案，项目内所有剧本共用；改名会同步所有剧本的出场与说话人。
          </p>
        </div>
        <a
          href={href.project(project.id)}
          className="font-mono text-[10px] text-ink-4 transition-colors hover:text-accent"
        >
          ← 回到项目
        </a>
      </div>
      <ProjectCharacters projectId={project.id} projectName={project.name} variant="page" />
    </div>
  );
}

/** 旧的剧本级角色页：跳到所属项目的角色档案 */
export function ScriptCharactersRedirect({ scriptId }: { scriptId: string }) {
  const { findScript } = useWorkspace();

  useEffect(() => {
    const ref = findScript(scriptId);
    if (!ref) return;
    navigate(href.projectCharacters(ref.project.id));
  }, [findScript, scriptId]);

  return (
    <div className="mx-auto max-w-[520px] py-24 text-center">
      <p className="text-[12px] text-ink-3">角色档案已移到项目级，正在跳转…</p>
      <a
        href={href.sites()}
        className="mt-2 inline-block text-[11px] text-accent hover:underline"
      >
        如果没有自动跳转，点这里回站点
      </a>
    </div>
  );
}
