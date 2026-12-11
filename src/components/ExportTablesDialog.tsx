import { useState } from 'react';
import { FileDown, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import type { Character, Script } from '../types';
import { fetchProjectCharacters, fetchScript } from '../lib/api';
import { buildShotCsv, buildVoiceCsv, csvDate, downloadCsv, safeFileName } from '../lib/csv';
import { buildStoryRtf } from '../lib/rtf';
import { getSpeechRate } from '../lib/analysis';
import { useStore } from '../lib/store';
import { downloadFile } from '../lib/utils';
import { useWorkspace } from '../lib/workspace';
import { Modal, ModalHeader, useToast } from './ui';

export type TablesScope = { kind: 'script' } | { kind: 'project'; projectId: string };

export function ExportTablesDialog({
  open,
  onClose,
  scope,
}: {
  open: boolean;
  onClose: () => void;
  scope: TablesScope | null;
}) {
  const { script } = useStore();
  const { findProject } = useWorkspace();
  const toast = useToast();
  const [busy, setBusy] = useState<'voice' | 'shot' | 'word' | ''>('');

  const gather = async (): Promise<{
    scripts: Script[];
    characters: Character[];
    name: string;
    description: string;
  }> => {
    if (!scope) throw new Error('没有指定导出范围');
    if (scope.kind === 'script') {
      if (!script) throw new Error('还没有打开剧本');
      return {
        scripts: [script],
        characters: script.characters || [],
        name: script.meta.title || '剧本',
        description: script.meta.logline || '',
      };
    }
    const ref = findProject(scope.projectId);
    if (!ref) throw new Error('项目不存在');
    const scripts: Script[] = [];
    for (const entry of ref.project.scripts || []) {
      scripts.push(await fetchScript(entry.id));
    }
    if (!scripts.length) throw new Error('项目里还没有剧本');
    const { characters } = await fetchProjectCharacters(scope.projectId).catch(() => ({
      characters: [],
    }));
    return {
      scripts,
      characters,
      name: ref.project.name,
      description: ref.project.description || '',
    };
  };

  const exportVoice = async () => {
    if (busy) return;
    setBusy('voice');
    try {
      const { scripts, characters, name } = await gather();
      const csv = buildVoiceCsv(scripts, characters, getSpeechRate());
      const lines = scripts.reduce(
        (total, item) =>
          total +
          (item.scenes || []).reduce(
            (sum, scene) =>
              sum +
              (scene.beats || []).reduce(
                (n, beat) => n + (beat.lines || []).filter((line) => line.type === 'dialogue').length,
                0,
              ),
            0,
          ),
        0,
      );
      downloadCsv(`配音表-${safeFileName(name)}-${csvDate()}.csv`, csv);
      toast(`已导出配音表（${lines} 句台词）`);
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : '导出失败', 'error');
    } finally {
      setBusy('');
    }
  };

  const exportShot = async () => {
    if (busy) return;
    setBusy('shot');
    try {
      const { scripts, name } = await gather();
      downloadCsv(`分镜表-${safeFileName(name)}-${csvDate()}.csv`, buildShotCsv(scripts));
      toast('已导出分镜表');
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : '导出失败', 'error');
    } finally {
      setBusy('');
    }
  };

  const exportWord = async () => {
    if (busy) return;
    setBusy('word');
    try {
      const { scripts, characters, name, description } = await gather();
      const rtf = buildStoryRtf(name, characters, scripts, description);
      downloadFile(`${safeFileName(name)}-剧情.rtf`, rtf, 'application/rtf');
      toast('已导出 Word 文档（.rtf）');
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : '导出失败', 'error');
    } finally {
      setBusy('');
    }
  };

  const options = [
    {
      key: 'voice' as const,
      icon: <FileText size={15} />,
      title: '配音表',
      desc: '角色汇总（句数 / 字数 / 估计时长 / 出场 / 曾用显示名）＋ 台词明细（场次 / 分镜 / 括注 / 音频）',
      run: exportVoice,
    },
    {
      key: 'word' as const,
      icon: <FileDown size={15} />,
      title: 'Word 文档（.rtf）',
      desc: '阅读版全文：角色档案 + 场次 / 分镜 / 台词，Word、WPS 可直接打开',
      run: exportWord,
    },
    {
      key: 'shot' as const,
      icon: <FileSpreadsheet size={15} />,
      title: '分镜表',
      desc: '一行一个分镜行：场次、分镜、分支或条件、类型、说话人、正文、字数、音频',
      run: exportShot,
    },
  ];

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} width="max-w-[540px]" label="导出表格">
      <ModalHeader
        title="导出文件"
        desc="表格给配音与制作（Excel 直接打开），Word 给阅读与外部传阅；时长按当前语速估算。"
        onClose={busy ? () => {} : onClose}
      />
      <div className="space-y-2 px-5 py-4">
        {options.map((option) => (
          <button
            key={option.key}
            type="button"
            disabled={Boolean(busy)}
            onClick={() => void option.run()}
            className="flex w-full items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-left transition-colors hover:border-accent/40 hover:bg-surface-2 disabled:opacity-60"
          >
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
              {busy === option.key ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                option.icon
              )}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-ink">{option.title}</span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-ink-4">
                {option.desc}
              </span>
            </span>
          </button>
        ))}
        <p className="pt-1 text-[10px] leading-relaxed text-ink-4">
          对话按 <span className="font-mono">{getSpeechRate()}</span> 字/分钟估算时长；文件使用
          UTF-8 带 BOM，中文在 Excel 里不会乱码。
        </p>
      </div>
    </Modal>
  );
}
