import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronRight,
  Clapperboard,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  FileUp,
  FolderInput,
  History,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  PenLine,
  Printer,
  Redo2,
  RotateCcw,
  Search,
  Settings2,
  Sun,
  Table2,
  Type,
  Undo2,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import type { ReadingScale, Theme } from '../lib/hooks';
import { href } from '../lib/hooks';
import { useStore } from '../lib/store';
import { cn } from '../lib/utils';
import { Button, IconButton, Modal, ModalHeader, useToast } from './ui';

export interface Crumb {
  label: string;
  href?: string;
}

interface Props {
  crumbs: Crumb[];
  theme: Theme;
  onToggleTheme: () => void;
  scale: ReadingScale;
  onCycleScale: () => void;
  editing: boolean;
  onToggleEdit: () => void;
  onSearch: () => void;
  onImport: () => void;
  onOpenExport: () => void;
  onOpenExportTables?: () => void;
  onOpenHistory?: () => void;
  onArchiveScript?: () => void;
  onAddScene?: () => void;
  onPrint?: () => void;
  onMoveScript?: () => void;
  onCopyScript?: () => void;
  onExportBackup?: () => void;
  onOpenRestore?: () => void;
  onOpenMenu: () => void;
  onOpenScriptSettings?: () => void;
  onOpenProjectSettings?: () => void;
  onOpenSiteSettings?: () => void;
}

const SCALE_LABEL: Record<ReadingScale, string> = {
  compact: '紧凑',
  normal: '标准',
  large: '大号',
};

export function TopBar({
  crumbs,
  theme,
  onToggleTheme,
  scale,
  onCycleScale,
  editing,
  onToggleEdit,
  onSearch,
  onImport,
  onOpenExport,
  onOpenExportTables,
  onOpenHistory,
  onArchiveScript,
  onAddScene,
  onPrint,
  onMoveScript,
  onCopyScript,
  onExportBackup,
  onOpenRestore,
  onOpenMenu,
  onOpenScriptSettings,
  onOpenProjectSettings,
  onOpenSiteSettings,
}: Props) {
  const {
    script,
    save,
    saving,
    dirty,
    reload,
    spoilerGuard,
    toggleSpoilerGuard,
    conflict,
    clearConflict,
    canUndo,
    canRedo,
    undo,
    redo,
  } = useStore();
  const { logout } = useAuth();
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [resolving, setResolving] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const handleSave = async () => {
    const result = await save();
    if (result.ok) toast('已保存');
    else if (!result.conflict) toast(result.error || '保存失败', 'error');
  };

  const handleReload = async () => {
    if (dirty && !window.confirm('放弃当前未保存的修改，重新从磁盘载入？')) return;
    setMenuOpen(false);
    await reload();
    toast('已从磁盘重新载入');
  };

  const handleConflictReload = async () => {
    setResolving(true);
    await reload();
    clearConflict();
    setResolving(false);
    toast('已重新载入磁盘版本');
  };

  const handleConflictForce = async () => {
    setResolving(true);
    const result = await save({ force: true });
    setResolving(false);
    if (result.ok) {
      clearConflict();
      toast('已用本地内容覆盖');
    } else {
      toast(result.error || '覆盖失败', 'error');
    }
  };

  const handleLogout = async () => {
    if (dirty && !window.confirm('有未保存的修改，退出登录会丢失。继续？')) return;
    setMenuOpen(false);
    await logout();
  };

  const settingsItems = [
    script && onOpenScriptSettings
      ? { icon: <FileText size={13} />, label: '剧本设置', action: onOpenScriptSettings }
      : null,
    !script && onOpenProjectSettings
      ? { icon: <Settings2 size={13} />, label: '项目设置', action: onOpenProjectSettings }
      : null,
    !script && onOpenSiteSettings
      ? { icon: <Settings2 size={13} />, label: '站点设置', action: onOpenSiteSettings }
      : null,
  ].filter(Boolean) as Array<{ icon: ReactNode; label: string; action: () => void }>;

  return (
    <>
      <header className="glass no-print sticky top-0 z-40 border-b border-line">
      <div className="mx-auto flex h-14 max-w-[1540px] items-center gap-2 px-3 sm:px-5">
        <IconButton className="lg:hidden" onClick={onOpenMenu} aria-label="打开导航">
          <Menu size={16} />
        </IconButton>

        <a href={href.sites()} className="flex shrink-0 items-center gap-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-[8px] bg-accent text-white shadow-[0_1px_2px_rgba(20,20,20,0.18)] dark:text-[#0b0d12]">
            <Clapperboard size={15} strokeWidth={2.2} />
          </span>
          <span className="hidden text-[13.5px] font-semibold tracking-tight text-ink sm:inline">
            剧本工作台
          </span>
        </a>

        <span className="mx-1.5 hidden h-4 w-px bg-line sm:block" />

        <nav className="hidden min-w-0 items-center gap-1.5 sm:flex">
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <Fragment key={`${crumb.label}-${index}`}>
                {index > 0 ? <ChevronRight size={11} className="shrink-0 text-ink-4" /> : null}
                {crumb.href && !last ? (
                  <a
                    href={crumb.href}
                    className="max-w-[150px] truncate text-[11.5px] text-ink-3 transition-colors hover:text-ink"
                  >
                    {crumb.label}
                  </a>
                ) : (
                  <span
                    className={cn(
                      'max-w-[220px] truncate',
                      last
                        ? 'text-[12px] font-medium text-ink'
                        : 'text-[11.5px] text-ink-3',
                    )}
                  >
                    {crumb.label}
                  </span>
                )}
              </Fragment>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          {script ? (
            <label
              className={cn(
                'mr-1 hidden h-8 cursor-pointer select-none items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] transition-colors focus-within:ring-2 focus-within:ring-accent/30 lg:flex',
                spoilerGuard
                  ? 'border-accent/35 bg-accent-soft text-accent'
                  : 'border-line bg-surface/70 text-ink-3 hover:border-line-strong hover:text-ink',
              )}
              title="开启后，台词优先显示场景内称呼，而不是角色真名"
            >
              <input
                type="checkbox"
                checked={spoilerGuard}
                onChange={toggleSpoilerGuard}
                className="sr-only"
                aria-label="防剧透"
              />
              <span
                className={cn(
                  'grid h-3.5 w-3.5 place-items-center rounded-[4px] border transition-colors',
                  spoilerGuard
                    ? 'border-accent bg-accent text-white dark:text-[#0b0d12]'
                    : 'border-line-strong bg-surface',
                )}
              >
                {spoilerGuard ? <Check size={9} strokeWidth={3} /> : null}
              </span>
              防剧透
            </label>
          ) : null}

          {script ? (
            <button
              type="button"
              onClick={onSearch}
              className="mr-1 hidden h-8 w-[168px] items-center justify-between gap-2 rounded-lg border border-line bg-surface/70 px-2.5 text-[12px] text-ink-3 transition-colors hover:border-line-strong hover:text-ink sm:flex"
            >
              <span className="flex items-center gap-1.5">
                <Search size={13} />
                搜索剧本
              </span>
              <kbd className="kbd">⌘K</kbd>
            </button>
          ) : null}
          {script ? (
            <IconButton className="sm:hidden" onClick={onSearch} aria-label="搜索">
              <Search size={16} />
            </IconButton>
          ) : null}

          {script ? (
            <Button variant="ghost" onClick={onImport} className="gap-1.5">
              <FileUp size={14} />
              <span className="hidden md:inline">导入</span>
            </Button>
          ) : null}

          <div className="mx-1 hidden h-4 w-px bg-line sm:block" />

          <IconButton
            onClick={onCycleScale}
            title={`正文字号：${SCALE_LABEL[scale]}（点击切换）`}
            aria-label="切换字号"
          >
            <Type size={15} />
          </IconButton>
          <IconButton
            onClick={onToggleTheme}
            title={theme === 'dark' ? '切换到浅色' : '切换到深色'}
            aria-label="切换主题"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </IconButton>

          {script && dirty ? (
            <Button
              variant="soft"
              onClick={handleSave}
              disabled={saving}
              className="ml-1 gap-1.5"
              title="保存修改（Ctrl/⌘ + S）"
            >
              <Check size={13} />
              {saving ? '保存中' : '保存'}
            </Button>
          ) : null}

          {script ? (
            <Button
              variant={editing ? 'soft' : 'outline'}
              onClick={onToggleEdit}
              className="ml-1 gap-1.5"
            >
              {editing ? <Eye size={13} /> : <PenLine size={13} />}
              <span className="hidden sm:inline">{editing ? '退出编辑' : '编辑'}</span>
            </Button>
          ) : null}

          <div className="relative ml-0.5" ref={menuRef}>
            <IconButton
              onClick={() => setMenuOpen((value) => !value)}
              aria-label="更多操作"
              className={cn(menuOpen && 'bg-ink/5 text-ink')}
            >
              <MoreHorizontal size={16} />
            </IconButton>
            {menuOpen ? (
              <div className="anim-pop absolute right-0 top-9 w-[204px] overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-[0_16px_50px_-16px_rgba(15,14,10,0.3)]">
                {script && onAddScene ? (
                  <>
                    <MenuItem
                      icon={<FilePlus2 size={13} />}
                      onClick={() => {
                        setMenuOpen(false);
                        onAddScene();
                      }}
                    >
                      新增场次…
                    </MenuItem>
                    <div className="my-1 h-px bg-line" />
                  </>
                ) : null}

                {settingsItems.map((item) => (
                  <MenuItem
                    key={item.label}
                    icon={item.icon}
                    onClick={() => {
                      setMenuOpen(false);
                      item.action();
                    }}
                  >
                    {item.label}
                  </MenuItem>
                ))}

                {script ? (
                  <div className="lg:hidden">
                    <div className="my-1 h-px bg-line" />
                    <MenuItem
                      icon={spoilerGuard ? <EyeOff size={13} /> : <Eye size={13} />}
                      onClick={() => {
                        toggleSpoilerGuard();
                        setMenuOpen(false);
                      }}
                    >
                      {spoilerGuard ? '关闭防剧透' : '开启防剧透'}
                    </MenuItem>
                  </div>
                ) : null}

                {script && editing ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem
                      icon={<Undo2 size={13} />}
                      disabled={!canUndo}
                      onClick={() => {
                        setMenuOpen(false);
                        undo();
                      }}
                    >
                      撤销
                    </MenuItem>
                    <MenuItem
                      icon={<Redo2 size={13} />}
                      disabled={!canRedo}
                      onClick={() => {
                        setMenuOpen(false);
                        redo();
                      }}
                    >
                      重做
                    </MenuItem>
                  </>
                ) : null}

                {script ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem
                      icon={<Download size={13} />}
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenExport();
                      }}
                    >
                      导出剧本文本…
                    </MenuItem>
                    {onOpenExportTables ? (
                      <MenuItem
                        icon={<Table2 size={13} />}
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenExportTables();
                        }}
                      >
                        导出文件（表格 / Word）…
                      </MenuItem>
                    ) : null}
                    {onPrint ? (
                      <MenuItem
                        icon={<Printer size={13} />}
                        onClick={() => {
                          setMenuOpen(false);
                          onPrint();
                        }}
                      >
                        打印 / 另存 PDF…
                      </MenuItem>
                    ) : null}
                    {onOpenHistory ? (
                      <MenuItem
                        icon={<History size={13} />}
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenHistory();
                        }}
                      >
                        历史版本…
                      </MenuItem>
                    ) : null}
                  </>
                ) : null}

                {script ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    {onMoveScript ? (
                      <MenuItem
                        icon={<FolderInput size={13} />}
                        onClick={() => {
                          setMenuOpen(false);
                          onMoveScript();
                        }}
                      >
                        移动到项目…
                      </MenuItem>
                    ) : null}
                    {onCopyScript ? (
                      <MenuItem
                        icon={<Copy size={13} />}
                        onClick={() => {
                          setMenuOpen(false);
                          onCopyScript();
                        }}
                      >
                        创建副本
                      </MenuItem>
                    ) : null}
                    <MenuItem icon={<RotateCcw size={13} />} onClick={() => void handleReload()}>
                      从磁盘重新载入
                    </MenuItem>
                  </>
                ) : null}

                {script && onArchiveScript ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem
                      icon={<Archive size={13} />}
                      onClick={() => {
                        setMenuOpen(false);
                        onArchiveScript();
                      }}
                    >
                      归档剧本…
                    </MenuItem>
                  </>
                ) : null}

                {!script && onExportBackup ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem
                      icon={<Download size={13} />}
                      onClick={() => {
                        setMenuOpen(false);
                        onExportBackup();
                      }}
                    >
                      导出全库备份…
                    </MenuItem>
                  </>
                ) : null}

                {!script && onOpenRestore ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem
                      icon={<RotateCcw size={13} />}
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenRestore();
                      }}
                    >
                      从备份还原…
                    </MenuItem>
                  </>
                ) : null}

                {!script ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem
                      icon={<LogOut size={13} />}
                      onClick={() => void handleLogout()}
                      danger
                    >
                      退出登录
                    </MenuItem>
                  </>
                ) : null}

                {script ? (
                  <div className="px-2.5 pb-1.5 pt-2 text-[10px] leading-relaxed text-ink-4">
                    更新于{' '}
                    {new Date(script.meta.updatedAt).toLocaleString('zh-CN', { hour12: false })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>

      <Modal open={conflict} onClose={clearConflict} width="max-w-[460px]" label="保存冲突">
        <ModalHeader
          title="剧本已在别处更新"
          desc="磁盘上的版本比当前页面新，直接保存会覆盖它。"
          onClose={clearConflict}
          icon={<AlertTriangle size={15} />}
        />
        <div className="px-5 py-4">
          <p className="text-[12px] leading-[1.9] text-ink-3">
            可以重新载入磁盘版本（放弃当前页面的修改），或用当前内容强制覆盖。强制覆盖前，服务端仍会备份磁盘上的版本。
          </p>
          <p className="mt-2 text-[10.5px] leading-relaxed text-ink-4">
            常见原因：另一个标签页保存过，或磁盘文件被外部修改。
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3">
          <Button variant="ghost" onClick={clearConflict} disabled={resolving}>
            稍后处理
          </Button>
          <Button
            variant="outline"
            onClick={() => void handleConflictReload()}
            disabled={resolving}
          >
            重新载入
          </Button>
          <Button
            variant="danger"
            onClick={() => void handleConflictForce()}
            disabled={resolving}
          >
            {resolving ? '处理中…' : '强制覆盖'}
          </Button>
        </div>
      </Modal>
    </>
  );
}

function MenuItem({
  icon,
  onClick,
  children,
  danger,
  disabled,
  className,
}: {
  icon: ReactNode;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors disabled:pointer-events-none disabled:opacity-40',
        danger ? 'text-danger hover:bg-danger/10' : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}
