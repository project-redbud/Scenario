import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardCopy, Download, FileJson, FileText } from 'lucide-react';
import { serializeScript } from '../../shared/parser.js';
import { useStore } from '../lib/store';
import { downloadFile, scriptStats } from '../lib/utils';
import { Button, Modal, ModalHeader, useToast } from './ui';

const FORMAT_ROWS: Array<[string, string]> = [
  ['场景', '## 天象楼·顶层天台（黄昏）'],
  ['人物', '人物：凌霜（冰系主角｜冰羽：展开冰翼时的姿态）'],
  ['分镜', '--- 对峙'],
  ['台词', '凌霜（喘着粗气，目光如刃）：楚瑶是怎么死的。'],
  ['显示名', '【显示：暗处的男人】夜阑（冷笑）：不自量力。'],
];

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { script } = useStore();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const text = useMemo(() => (open && script ? serializeScript(script) : ''), [open, script]);

  useEffect(() => {
    if (open) setCopied(false);
  }, [open]);

  if (!open || !script) return null;

  const stats = scriptStats(script);
  const filename = script.meta.title || '剧本';

  const copy = async () => {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '-1000px';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.focus();
        area.select();
        area.setSelectionRange(0, area.value.length);
        ok = document.execCommand('copy');
        area.remove();
      } catch {
        ok = false;
      }
    }

    if (!ok) {
      toast('复制失败，请手动全选复制', 'error');
      areaRef.current?.focus();
      areaRef.current?.select();
      return;
    }

    setCopied(true);
    toast('剧本文本已复制');
    window.setTimeout(() => setCopied(false), 1800);
  };

  const download = (ext: 'md' | 'txt') => {
    downloadFile(
      `${filename}.${ext}`,
      text,
      ext === 'md' ? 'text/markdown' : 'text/plain',
    );
    toast(`已导出 .${ext}`);
  };

  const exportJson = () => {
    downloadFile(`${filename}.json`, JSON.stringify(script, null, 2), 'application/json');
    toast('已导出 JSON');
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[1040px]" label="导出剧本">
      <ModalHeader
        title="导出剧本文本"
        desc="与「导入示例」同一种写法：可以直接粘回导入，场景、分镜、括注与场景称呼都能还原。"
        onClose={onClose}
        icon={<Download size={15} />}
      />

      <div className="grid max-h-[74vh] grid-cols-1 overflow-y-auto md:h-[600px] md:max-h-[72vh] md:grid-cols-[1.12fr_0.88fr] md:overflow-hidden">
        <div className="flex min-h-0 flex-col border-b border-line p-4 md:border-b-0 md:border-r">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="primary" onClick={() => void copy()}>
              {copied ? <Check size={11} /> : <ClipboardCopy size={11} />}
              {copied ? '已复制' : '复制文本'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => download('md')} title="下载 Markdown">
              <Download size={11} />
              .md
            </Button>
            <Button size="sm" variant="outline" onClick={() => download('txt')} title="下载纯文本">
              <FileText size={11} />
              .txt
            </Button>
            <span className="ml-auto font-mono text-[9px] text-ink-4">
              {text.length} 字符
            </span>
          </div>

          <textarea
            ref={areaRef}
            readOnly
            value={text}
            spellCheck={false}
            aria-label="导出的剧本文本"
            className="field min-h-[280px] flex-1 resize-none !bg-surface-2 !font-mono !text-[12px] !leading-[1.9]"
          />

          <p className="mt-2 text-[9.5px] leading-[1.7] text-ink-4">
            可全选复制，也可以直接下载；.md 与 .txt 的内容相同，都能再次导入。
          </p>
        </div>

        <div className="min-h-0 overflow-y-auto p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] tracking-[0.2em] text-ink-4">导出内容</span>
            <span className="font-mono text-[9px] text-ink-4">
              {stats.scenes} 场 · {stats.beats} 分镜 · {stats.lines} 行
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            {FORMAT_ROWS.map(([label, sample]) => (
              <div key={label}>
                <div className="font-mono text-[8.5px] tracking-[0.18em] text-ink-4">{label}</div>
                <code className="mt-0.5 block font-mono text-[10.5px] leading-[1.7] text-ink-2">
                  {sample}
                </code>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-line bg-surface-2/60 p-3">
            <div className="font-mono text-[9px] tracking-[0.18em] text-accent">可再导入</div>
            <p className="mt-1.5 text-[10.5px] leading-[1.8] text-ink-3">
              文本与导入格式一一对应：复制后粘贴回「导入剧本」，或者下载后再上传，都能还原场景、分镜、括注、场景称呼与身份轨迹。
            </p>
          </div>

          <div className="mt-3 rounded-xl border border-line bg-surface-2/60 p-3">
            <div className="font-mono text-[9px] tracking-[0.18em] text-ink-4">不包含</div>
            <p className="mt-1.5 text-[10.5px] leading-[1.8] text-ink-3">
              身份备注、标识色、创建时间等作者信息只存在 JSON 里；需要完整备份时导出下面的 JSON。
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <span className="text-[10px] text-ink-4">
          JSON 是完整备份；文本格式用于阅读、交付与再次导入。
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" onClick={exportJson}>
            <FileJson size={13} />
            完整 JSON
          </Button>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </Modal>
  );
}
