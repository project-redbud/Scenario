import { useEffect, useRef, useState } from 'react';
import { Check, Download, Lock, Music2 } from 'lucide-react';
import { fetchProjectCharacters, fetchProjectRelations, fetchScript, lockProject, unlockProject } from '../lib/api';
import type { ProjectNode, Script } from '../types';
import { downloadFile } from '../lib/utils';
import { Button, Modal, ModalHeader, ProgressBar } from './ui';

type Phase = 'locking' | 'reading' | 'packing' | 'done' | 'error';

const PHASE_TEXT: Record<Phase, string> = {
  locking: '正在锁定项目…',
  reading: '正在读取剧本…',
  packing: '正在打包…',
  done: '已生成文件',
  error: '导出失败',
};

export function ProjectExportDialog({
  open,
  project,
  onClose,
}: {
  open: boolean;
  project: ProjectNode | null;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('locking');
  const [done, setDone] = useState(0);
  const [current, setCurrent] = useState('');
  const [error, setError] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [localAudio, setLocalAudio] = useState(0);
  const tokenRef = useRef('');
  const cancelRef = useRef(false);
  const total = project?.scripts.length ?? 0;

  useEffect(() => {
    if (!open || !project) return;
    const projectId = project.id;
    let alive = true;
    cancelRef.current = false;

    setPhase('locking');
    setDone(0);
    setCurrent('');
    setError('');
    setCancelled(false);
    setLocalAudio(0);

    const release = async () => {
      const token = tokenRef.current;
      tokenRef.current = '';
      if (token) await unlockProject(projectId, token).catch(() => {});
    };

    (async () => {
      try {
        const lock = await lockProject(projectId, 'export');
        tokenRef.current = lock.token;
        if (!alive) return;
        if (cancelRef.current) throw new Error('cancelled');

        setPhase('reading');
        const scripts: Script[] = [];
        for (const [index, entry] of project.scripts.entries()) {
          if (cancelRef.current) throw new Error('cancelled');
          setCurrent(entry.title);
          scripts.push(await fetchScript(entry.id));
          if (!alive) return;
          setDone(index + 1);
        }

        if (cancelRef.current) throw new Error('cancelled');
        setLocalAudio(
          scripts.reduce(
            (total, script) =>
              total +
              (script.scenes || []).reduce(
                (sceneTotal, scene) =>
                  sceneTotal +
                  (scene.beats || []).reduce(
                    (beatTotal, beat) =>
                      beatTotal +
                      (beat.lines || []).filter(
                        (line) => line.type === 'audio' && (line.src || '').startsWith('/api/audio/'),
                      ).length,
                    0,
                  ),
                0,
              ),
            0,
          ),
        );
        setPhase('packing');
        // 角色档案属于项目：包里只存一份，剧本内不再重复
        const projectCharacters = await fetchProjectCharacters(projectId)
          .then((data) => data.characters)
          .catch(() => scripts[0]?.characters || []);
        const projectRelations = await fetchProjectRelations(projectId).catch(() => []);
        const bundle = {
          format: 'scenario-project',
          version: 1,
          exportedAt: new Date().toISOString(),
          project: {
            name: project.name,
            description: project.description,
            status: project.status,
            color: project.color,
          },
          characters: projectCharacters,
          relations: projectRelations,
          scripts: scripts.map((script) => {
            const copy: Record<string, unknown> = { ...script };
            delete copy.characters;
            return copy;
          }),
        };
        downloadFile(
          `${project.name || 'project'}.project.json`,
          JSON.stringify(bundle, null, 2),
          'application/json',
        );
        await release();
        if (!alive) return;
        setPhase('done');
      } catch (err) {
        await release();
        if (!alive) return;
        if ((err as Error)?.message === 'cancelled') {
          setCancelled(true);
          setPhase('done');
          return;
        }
        setError(err instanceof Error ? err.message : '导出失败');
        setPhase('error');
      }
    })();

    return () => {
      alive = false;
      void release();
    };
    // 只在打开时跑一次；项目切换由父级关闭弹窗控制
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.id]);

  const cancel = () => {
    cancelRef.current = true;
    setCancelled(true);
  };

  const working = phase === 'locking' || phase === 'reading' || phase === 'packing';
  const pct = total > 0 ? Math.round((done / total) * 100) : phase === 'packing' || phase === 'done' ? 100 : 0;

  return (
    <Modal open={open} onClose={working ? cancel : onClose} width="max-w-[520px]" label="导出项目">
      <ModalHeader
        title="导出项目"
        desc="把项目与它的全部剧本打包成一个 JSON，可带到别的站点或机器导入。"
        onClose={working ? cancel : onClose}
        icon={<Download size={15} />}
      />

      <div className="px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-ink">
              {project?.name || '未选择项目'}
            </div>
            <div className="mt-0.5 text-[10.5px] text-ink-4">
              {total} 部剧本 · 导出的是已保存到磁盘的版本
            </div>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-ink-3">{pct}%</span>
        </div>

        <ProgressBar value={done} max={total} className="mt-3" />

        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-ink-3">
          {phase === 'done' && !cancelled ? (
            <Check size={12} className="text-[#15803d] dark:text-[#7ddba4]" />
          ) : null}
          <span>{cancelled ? '已取消，项目已解锁' : PHASE_TEXT[phase]}</span>
          {phase === 'reading' && current ? (
            <span className="truncate text-ink-4">
              · {done} / {total} · {current}
            </span>
          ) : null}
        </div>

        {phase === 'error' ? (
          <p className="mt-3 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[11px] text-danger">
            {error}
          </p>
        ) : null}

        {phase === 'done' && !cancelled ? (
          <p className="mt-3 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px] leading-relaxed text-ink-3">
            文件已生成，浏览器应开始下载。项目锁已释放，可以继续编辑。
          </p>
        ) : null}

        {localAudio > 0 ? (
          <p className="mt-2 flex items-start gap-2 rounded-lg border border-[#d97706]/30 bg-[#d97706]/[0.06] px-3 py-2 text-[10.5px] leading-relaxed text-ink-3">
            <Music2 size={12} className="mt-0.5 shrink-0 text-[#b45309] dark:text-[#f0b357]" />
            项目里有 {localAudio} 个本机音频，文件本身不在 JSON 里；迁移时请把 data/audio 一并拷走。
          </p>
        ) : null}

        {working ? (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#d97706]/30 bg-[#d97706]/[0.06] px-3 py-2 text-[10.5px] leading-relaxed text-ink-3">
            <Lock size={12} className="mt-0.5 shrink-0 text-[#b45309] dark:text-[#f0b357]" />
            导出期间项目处于锁定状态：其它标签页的保存与修改会被拒绝，结束后自动解锁。
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
        {working ? (
          <Button variant="ghost" onClick={cancel}>
            取消
          </Button>
        ) : (
          <Button variant="primary" onClick={onClose}>
            关闭
          </Button>
        )}
      </div>
    </Modal>
  );
}
