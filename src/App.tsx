import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Clapperboard, Clock, Redo2, Undo2, X } from 'lucide-react';
import { AuthProvider, useAuth } from './lib/auth';
import { StoreProvider, useStore } from './lib/store';
import { WorkspaceProvider, useWorkspace } from './lib/workspace';
import {
  href,
  navigate,
  useIsMobile,
  useReadingScale,
  useRoute,
  useTheme,
  type ReadingScale,
  type Theme,
} from './lib/hooks';
import { consumeAutoEdit, downloadFile, requestAutoEdit, scriptStats } from './lib/utils';
import { copyScript, fetchBackupBundle } from './lib/api';
import type { ProjectNode, Route, SiteNode } from './types';
import { ProjectCharactersPage, ScriptCharactersRedirect } from './components/ProjectCharactersPage';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CreateDialog } from './components/CreateDialog';
import { ExportDialog } from './components/ExportDialog';
import { HistoryDialog } from './components/HistoryDialog';
import { ExportTablesDialog, type TablesScope } from './components/ExportTablesDialog';
import { RestoreBackupDialog } from './components/RestoreBackupDialog';
import { ImportDialog } from './components/ImportDialog';
import { AddSceneDialog } from './components/AddSceneDialog';
import { LoginScreen } from './components/Login';
import { MoveScriptDialog } from './components/MoveScriptDialog';
import { Overview } from './components/Overview';
import { PrintView } from './components/PrintView';
import { ProjectDialog } from './components/ProjectDialog';
import { ProjectExportDialog } from './components/ProjectExportDialog';
import { ProjectImportDialog } from './components/ProjectImportDialog';
import { ProjectView } from './components/ProjectView';
import { Rail } from './components/Rail';
import { SceneView } from './components/SceneView';
import { SearchDialog } from './components/SearchDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { Sidebar, SidebarInner } from './components/Sidebar';
import { SiteDialog } from './components/SiteDialog';
import { SitesView } from './components/SitesView';
import { SiteView } from './components/SiteView';
import { TopBar, type Crumb } from './components/TopBar';
import { TrashView } from './components/TrashView';
import { LoreView } from './components/LoreView';
import { Button, IconButton, ToastProvider, useToast } from './components/ui';

function LoadingScreen() {
  return (
    <div className="grid min-h-screen place-items-center">
      <div className="text-center">
        <div className="mx-auto grid h-11 w-11 animate-pulse place-items-center rounded-xl bg-accent text-white dark:text-[#0b0d12]">
          <Clapperboard size={19} strokeWidth={2.1} />
        </div>
        <p className="mt-4 font-mono text-[9.5px] tracking-[0.32em] text-ink-4">LOADING SCRIPT…</p>
      </div>
    </div>
  );
}

function ErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="grid min-h-screen place-items-center px-6">
      <div className="w-full max-w-[460px] rounded-2xl border border-line bg-surface p-7 text-center">
        <div className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-danger/10 text-danger">
          <AlertTriangle size={18} />
        </div>
        <h1 className="mt-4 text-[17px] font-semibold tracking-tight text-ink">无法读取剧本数据</h1>
        <p className="mt-2 text-[12px] leading-[1.8] text-ink-3">
          {message || '请先启动本地剧本服务。'}
        </p>
        <pre className="mt-4 overflow-x-auto rounded-lg bg-surface-2 p-3 text-left font-mono text-[10.5px] text-ink-2">
          npm start
        </pre>
        <p className="mt-2 font-mono text-[10px] text-ink-4">默认地址 http://127.0.0.1:5175</p>
        <Button variant="primary" className="mt-5" onClick={onRetry}>
          重试连接
        </Button>
      </div>
    </div>
  );
}

function InlineError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mx-auto max-w-[820px] py-20">
      <div className="rounded-2xl border border-line bg-surface p-8 text-center">
        <div className="mx-auto grid h-9 w-9 place-items-center rounded-xl bg-danger/10 text-danger">
          <AlertTriangle size={17} />
        </div>
        <h2 className="mt-3 text-[16px] font-semibold text-ink">剧本读取失败</h2>
        <p className="mt-2 text-[12px] text-ink-3">{message}</p>
        <div className="mt-4 flex items-center justify-center gap-2">
          <Button variant="outline" onClick={onRetry}>
            重试
          </Button>
          {message.includes('归档') ? (
            <Button variant="ghost" onClick={() => navigate(href.trash())}>
              查看归档
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function NotFound({ label }: { label: string }) {
  return (
    <div className="mx-auto max-w-[820px] py-24 text-center">
      <div className="font-mono text-[9.5px] tracking-[0.3em] text-ink-4">NOT FOUND</div>
      <h1 className="mt-3 text-[24px] font-semibold tracking-tight text-ink">找不到这个{label}</h1>
      <p className="mt-2 text-[12.5px] text-ink-3">它可能已被删除，或者链接不完整。</p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button onClick={() => navigate(href.sites())}>返回站点</Button>
          <Button variant="ghost" onClick={() => navigate(href.trash())}>
            查看归档
          </Button>
        </div>
    </div>
  );
}

function EditBar({ onSave }: { onSave: () => Promise<void> }) {
  const { dirty, saving, discard, canUndo, canRedo, undo, redo, draftSavedAt } = useStore();
  if (!dirty) return null;

  return (
    <div className="no-print fixed inset-x-0 bottom-4 z-[60] flex justify-center px-4">
      <div className="flex items-center gap-1.5 rounded-full border border-line bg-surface/95 py-1.5 pl-3 pr-1.5 shadow-[0_18px_44px_-18px_rgba(15,14,10,0.45)] backdrop-blur sm:pl-4">
        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#d97706]" />
          未保存的修改
        </span>
        <span className="hidden text-[10.5px] text-ink-4 sm:inline">
          {draftSavedAt
            ? `草稿 ${new Date(draftSavedAt).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })}`
            : '草稿自动保存中…'}
        </span>
        <span className="mx-1 h-4 w-px bg-line" />
        <IconButton
          className="!h-7 !w-7"
          onClick={undo}
          disabled={!canUndo}
          title="撤销（Ctrl/⌘ + Z）"
          aria-label="撤销"
        >
          <Undo2 size={13} />
        </IconButton>
        <IconButton
          className="!h-7 !w-7"
          onClick={redo}
          disabled={!canRedo}
          title="重做（Ctrl/⌘ + Shift + Z）"
          aria-label="重做"
        >
          <Redo2 size={13} />
        </IconButton>
        <span className="mx-1 h-4 w-px bg-line" />
        <Button size="sm" variant="ghost" onClick={discard}>
          放弃
        </Button>
        <Button size="sm" variant="primary" onClick={() => void onSave()} disabled={saving}>
          <Check size={12} />
          {saving ? '保存中' : '保存'}
        </Button>
      </div>
    </div>
  );
}

/** 刷新 / 崩溃后残留的草稿提示：用户自己决定恢复还是丢弃 */
function DraftBanner() {
  const { draft, script, restoreDraft, dismissDraft } = useStore();
  if (!draft) return null;

  const when = new Date(draft.savedAt).toLocaleString('zh-CN', { hour12: false });
  const stats = scriptStats(draft.script);
  const stale = Boolean(script && draft.baseUpdatedAt !== script.meta.updatedAt);

  return (
    <div className="anim-pop mx-auto mb-6 max-w-[860px] rounded-xl border border-[#d97706]/35 bg-[#d97706]/[0.06] p-3.5">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2.5">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#d97706]/12 text-[#b45309] dark:text-[#f0b357]">
          <Clock size={15} />
        </span>
        <div className="min-w-[220px] flex-1">
          <div className="text-[12.5px] font-medium text-ink">发现一份未保存的草稿</div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-3">
            自动保存于 {when} · {stats.scenes} 场 / {stats.lines} 行 / {stats.words} 字
            {stale
              ? '。磁盘上的版本已经变了，恢复后保存会先提示冲突。'
              : '。恢复后可继续编辑，也可以直接丢弃。'}
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" onClick={dismissDraft}>
            丢弃
          </Button>
          <Button size="sm" variant="outline" onClick={restoreDraft}>
            恢复草稿
          </Button>
        </div>
      </div>
    </div>
  );
}

type ArchiveKind = 'site' | 'project' | 'script';

interface ArchiveTarget {
  kind: ArchiveKind;
  id: string;
  name: string;
  redirect: string;
  counts: Array<{ label: string; value: number }>;
}

const ARCHIVE_LABEL: Record<ArchiveKind, string> = {
  site: '站点',
  project: '项目',
  script: '剧本',
};

function Shell({
  route,
  theme,
  onToggleTheme,
  scale,
  onCycleScale,
  isMobile,
}: {
  route: Route;
  theme: Theme;
  onToggleTheme: () => void;
  scale: ReadingScale;
  onCycleScale: () => void;
  isMobile: boolean;
}) {
  const {
    script,
    scriptId,
    phase: scriptPhase,
    error: scriptError,
    dirty,
    save,
    reload,
    undo,
    redo,
  } = useStore();
  const { findSite, findProject, findScript, archiveNode, refresh } = useWorkspace();
  const toast = useToast();

  const [editing, setEditing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [addSceneOpen, setAddSceneOpen] = useState(false);
  const addSceneAnchor =
    route.name === 'script' && route.view === 'scene' && route.sceneId
      ? script?.scenes.find((scene) => scene.id === route.sceneId)
      : undefined;
  const [exportOpen, setExportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const [exportProjectOpen, setExportProjectOpen] = useState(false);
  const [importProjectOpen, setImportProjectOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
  const [tablesScope, setTablesScope] = useState<TablesScope | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [siteDialog, setSiteDialog] = useState<{ open: boolean; site?: SiteNode | null }>({
    open: false,
  });
  const [projectDialog, setProjectDialog] = useState<{
    open: boolean;
    project?: ProjectNode | null;
  }>({ open: false });
  const [menuOpen, setMenuOpen] = useState(false);

  const scriptRef = route.name === 'script' ? findScript(route.scriptId) : null;
  const projectRef =
    route.name === 'project' ? findProject(route.projectId) : (scriptRef ?? null);
  const siteNode =
    route.name === 'site' ? findSite(route.siteId) : (projectRef?.site ?? null);
  const projectNode = projectRef?.project ?? null;

  const handleSave = async () => {
    const result = await save();
    if (result.ok) toast('已保存');
    else if (!result.conflict) toast(result.error || '保存失败', 'error');
  };

  useEffect(() => {
    if (!scriptId) return;
    if (consumeAutoEdit(scriptId)) setEditing(true);
  }, [scriptId]);

  useEffect(() => {
    setMenuOpen(false);
    setExportOpen(false);
  }, [route]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'k' && scriptId) {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (mod && key === 's' && scriptId) {
        event.preventDefault();
        void handleSave();
      }
      // 撤销 / 重做：对话框里的输入框留给浏览器原生行为
      const inDialog = Boolean(
        (event.target as HTMLElement | null)?.closest?.('[role="dialog"]'),
      );
      if (mod && scriptId && !inDialog && (key === 'z' || key === 'y')) {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) redo();
        else undo();
      }
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptId, save, undo, redo]);

  const startEditing = () => setEditing(true);

  const openCreateScript = () => setCreateOpen(true);

  const handleMoved = async (projectName: string) => {
    setMoveOpen(false);
    await refresh();
    toast(`已移动到「${projectName}」`);
  };

  const handleProjectImported = async (projectId: string) => {
    setImportProjectOpen(false);
    await refresh();
    toast('项目已导入');
    navigate(href.project(projectId));
  };

  const handleCopy = async () => {
    if (!scriptId || copying) return;
    if (dirty) {
      toast('当前剧本有未保存的修改，请先保存或放弃后再创建副本', 'error');
      return;
    }
    setCopying(true);
    try {
      const result = await copyScript(scriptId);
      await refresh();
      toast(`已创建副本《${result.entry.title}》`);
    } catch (error) {
      toast(error instanceof Error ? error.message : '创建副本失败', 'error');
    } finally {
      setCopying(false);
    }
  };

  const handleBackup = async () => {
    try {
      const blob = await fetchBackupBundle();
      const text = await blob.text();
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
      downloadFile(`scenario-backup-${stamp}.json`, text, 'application/json');
      toast('已导出全库备份');
    } catch (error) {
      toast(error instanceof Error ? error.message : '导出备份失败', 'error');
    }
  };

  const canArchive = () => {
    if (dirty) {
      toast('当前剧本有未保存的修改，请先保存或放弃后再归档', 'error');
      return false;
    }
    return true;
  };

  const askArchiveSite = () => {
    if (!siteNode || !canArchive()) return;
    const scriptCount = siteNode.projects.reduce(
      (count, project) => count + project.scripts.length,
      0,
    );
    setArchiveTarget({
      kind: 'site',
      id: siteNode.id,
      name: siteNode.name,
      redirect: href.sites(),
      counts: [
        { label: '项目', value: siteNode.projects.length },
        { label: '剧本', value: scriptCount },
      ],
    });
  };

  const askArchiveProject = () => {
    if (!projectNode || !canArchive()) return;
    setArchiveTarget({
      kind: 'project',
      id: projectNode.id,
      name: projectNode.name,
      redirect: siteNode ? href.site(siteNode.id) : href.sites(),
      counts: [{ label: '剧本', value: projectNode.scripts.length }],
    });
  };

  const askArchiveScript = () => {
    if (!scriptRef || !scriptId || !canArchive()) return;
    const stats = script ? scriptStats(script) : scriptRef.script.stats;
    setArchiveTarget({
      kind: 'script',
      id: scriptId,
      name: script?.meta.title || scriptRef.script.title,
      redirect: href.project(scriptRef.project.id),
      counts: [
        { label: '场次', value: stats.scenes },
        { label: '台词', value: stats.dialogue ?? 0 },
        { label: '字数', value: stats.words },
      ],
    });
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    const result = await archiveNode(archiveTarget.kind, archiveTarget.id);
    setArchiving(false);
    if (!result.ok) {
      toast(result.error || '归档失败', 'error');
      return;
    }
    const target = archiveTarget;
    setArchiveTarget(null);
    toast(`「${target.name}」已移入归档`);
    navigate(target.redirect);
  };

  const crumbs: Crumb[] = [{ label: '站点', href: href.sites() }];
  if (route.name === 'trash') {
    crumbs.push({ label: '归档' });
  } else if (route.name === 'lore') {
    crumbs.push({ label: '设定集' });
  } else {
    if (siteNode) crumbs.push({ label: siteNode.name, href: href.site(siteNode.id) });
    if (projectNode) crumbs.push({ label: projectNode.name, href: href.project(projectNode.id) });
    if (route.name === 'project' && route.view === 'characters') {
      crumbs.push({ label: '角色档案' });
    }
    if (scriptRef) {
      crumbs.push({
        label: script?.meta.title || scriptRef.script.title,
        href: href.script(scriptRef.script.id),
      });
    }
  }

  const currentScene =
    route.name === 'script' && route.view === 'scene' && script
      ? script.scenes.find((scene) => scene.id === route.sceneId)
      : undefined;

  // 标签页标题跟着当前站点 / 项目 / 剧本走，不再写死示例名
  useEffect(() => {
    const parts: string[] = [];
    if (route.name === 'trash') {
      parts.push('归档', '剧本工作台');
    } else if (route.name === 'lore') {
      parts.push('设定集', '剧本工作台');
    } else if (route.name === 'project' && route.view === 'characters') {
      parts.push('角色档案', projectNode?.name || '项目');
    } else if (route.name === 'script' && script) {
      if (route.view === 'scene' && currentScene) {
        parts.push(currentScene.title, script.meta.title);
      } else if (route.view === 'characters') {
        parts.push('角色档案', script.meta.title);
      } else if (route.view === 'print') {
        parts.push('打印预览', script.meta.title);
      } else {
        parts.push(script.meta.title);
        if (projectNode) parts.push(projectNode.name);
      }
    } else if (projectNode) {
      parts.push(projectNode.name);
      if (siteNode) parts.push(siteNode.name);
    } else if (siteNode) {
      parts.push(siteNode.name, '剧本工作台');
    } else {
      parts.push('剧本工作台');
    }
    const title = Array.from(new Set(parts.filter(Boolean))).join(' · ');
    document.title = title || '剧本工作台';
  }, [route, script, currentScene, projectNode, siteNode]);

  const createProjectId = projectNode?.id ?? scriptRef?.project.id ?? null;
  const createProjectName = projectNode?.name ?? scriptRef?.project.name;
  const dialogSiteId = siteNode?.id ?? projectRef?.site.id ?? '';

  return (
    <div className="relative z-10 min-h-screen">
      <TopBar
        crumbs={crumbs}
        theme={theme}
        onToggleTheme={onToggleTheme}
        scale={scale}
        onCycleScale={onCycleScale}
        editing={editing}
        onToggleEdit={() => {
          if (editing && dirty) toast('修改尚未保存，可在底部保存', 'info');
          setEditing((value) => !value);
        }}
        onSearch={() => setSearchOpen(true)}
        onImport={() => setImportOpen(true)}
        onOpenExport={() => setExportOpen(true)}
        onOpenExportTables={() => setTablesScope({ kind: 'script' })}
        onOpenHistory={() => setHistoryOpen(true)}
        onArchiveScript={scriptId ? askArchiveScript : undefined}
        onPrint={scriptId ? () => navigate(href.print(scriptId)) : undefined}
        onMoveScript={
          scriptId && createProjectId ? () => setMoveOpen(true) : undefined
        }
        onCopyScript={scriptId ? () => void handleCopy() : undefined}
        onAddScene={scriptId ? () => setAddSceneOpen(true) : undefined}
        onExportBackup={() => void handleBackup()}
        onOpenRestore={() => setRestoreOpen(true)}
        onOpenMenu={() => setMenuOpen(true)}
        onOpenScriptSettings={scriptId ? () => setSettingsOpen(true) : undefined}
        onOpenProjectSettings={
          projectNode ? () => setProjectDialog({ open: true, project: projectNode }) : undefined
        }
        onOpenSiteSettings={
          siteNode ? () => setSiteDialog({ open: true, site: siteNode }) : undefined
        }
      />

      <div className="mx-auto flex max-w-[1540px] items-start">
        <Sidebar route={route} />

        <main className="min-w-0 flex-1 px-4 py-8 sm:px-8 sm:py-10 xl:px-10">
          <DraftBanner />

          {route.name === 'sites' ? (
            <SitesView onCreate={() => setSiteDialog({ open: true, site: null })} />
          ) : null}

          {route.name === 'trash' ? <TrashView /> : null}
          {route.name === 'lore' ? <LoreView entryId={route.entryId} /> : null}

          {route.name === 'site' ? (
            siteNode ? (
              <SiteView
                site={siteNode}
                onCreateProject={() => setProjectDialog({ open: true, project: null })}
                onImportProject={() => setImportProjectOpen(true)}
                onEdit={() => setSiteDialog({ open: true, site: siteNode })}
                onArchive={askArchiveSite}
              />
            ) : (
              <NotFound label="站点" />
            )
          ) : null}

          {route.name === 'project' ? (
            projectNode && siteNode ? (
              route.view === 'characters' ? (
                <ProjectCharactersPage project={projectNode} />
              ) : (
                <ProjectView
                  project={projectNode}
                  site={siteNode}
                  onCreateScript={openCreateScript}
                  onEdit={() => setProjectDialog({ open: true, project: projectNode })}
                  onArchive={askArchiveProject}
                  onExport={() => setExportProjectOpen(true)}
                  onExportTables={() =>
                    setTablesScope({ kind: 'project', projectId: projectNode.id })
                  }
                />
              )
            ) : (
              <NotFound label="项目" />
            )
          ) : null}

          {route.name === 'script' ? (
            scriptPhase === 'loading' ? (
              <div className="mx-auto max-w-[820px] py-20 text-center">
                <div className="mx-auto h-8 w-8 animate-pulse rounded-lg bg-accent/30" />
                <p className="mt-4 font-mono text-[9px] tracking-[0.2em] text-ink-4">
                  LOADING SCRIPT…
                </p>
              </div>
            ) : scriptPhase === 'error' || !script ? (
              <InlineError message={scriptError} onRetry={() => void reload()} />
            ) : (
              <>
                {route.view === 'overview' ? (
                  <Overview
                    onImport={() => setImportOpen(true)}
                    onToggleEdit={startEditing}
                    editing={editing}
                  />
                ) : null}
                {route.view === 'characters' ? (
                  <ScriptCharactersRedirect scriptId={route.scriptId} />
                ) : null}
                {route.view === 'print' ? <PrintView scriptId={route.scriptId} /> : null}
                {route.view === 'scene' && route.sceneId ? (
                  <SceneView
                    sceneId={route.sceneId}
                    beatId={route.beatId}
                    focus={route.focus}
                    editing={editing}
                  />
                ) : null}
              </>
            )
          ) : null}
        </main>

        {route.name === 'script' && route.view === 'scene' && currentScene && scriptId ? (
          <Rail scene={currentScene} scriptId={scriptId} />
        ) : null}
      </div>

      {route.name === 'script' && route.view === 'print' ? null : (
        <EditBar onSave={handleSave} />
      )}

      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      <AddSceneDialog
        open={addSceneOpen}
        afterSceneId={addSceneAnchor?.id}
        afterSceneTitle={addSceneAnchor?.title}
        onClose={() => setAddSceneOpen(false)}
      />
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      <RestoreBackupDialog open={restoreOpen} onClose={() => setRestoreOpen(false)} />
      <ExportTablesDialog
        open={Boolean(tablesScope)}
        scope={tablesScope}
        onClose={() => setTablesScope(null)}
      />
      <HistoryDialog open={historyOpen} onClose={() => setHistoryOpen(false)} />

      {scriptId && createProjectId ? (
        <MoveScriptDialog
          open={moveOpen}
          scriptId={scriptId}
          scriptTitle={script?.meta.title || scriptRef?.script.title || '剧本'}
          currentProjectId={createProjectId}
          onClose={() => setMoveOpen(false)}
          onMoved={(projectName) => void handleMoved(projectName)}
        />
      ) : null}

      {projectNode ? (
        <ProjectExportDialog
          open={exportProjectOpen}
          project={projectNode}
          onClose={() => setExportProjectOpen(false)}
        />
      ) : null}

      {siteNode ? (
        <ProjectImportDialog
          open={importProjectOpen}
          siteId={siteNode.id}
          siteName={siteNode.name}
          onClose={() => setImportProjectOpen(false)}
          onImported={(projectId) => void handleProjectImported(projectId)}
        />
      ) : null}
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={
          archiveTarget
            ? `归档${ARCHIVE_LABEL[archiveTarget.kind]}「${archiveTarget.name}」？`
            : '归档'
        }
        description="归档不会删除数据：它会从工作区隐藏，剧本文件与历史备份都会保留，可以随时在「归档」中恢复。"
        confirmLabel="移到归档"
        busyLabel="归档中…"
        busy={archiving}
        onConfirm={() => void confirmArchive()}
        onClose={() => setArchiveTarget(null)}
      >
        {archiveTarget ? (
          <div className="rounded-xl border border-line bg-surface-2/60 p-3">
            <div className="font-mono text-[9px] tracking-[0.18em] text-ink-4">将一并归档</div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-ink-2">
              {archiveTarget.counts.map((item) => (
                <span key={item.label}>
                  {item.label}
                  <span className="ml-1 font-mono text-ink-4">{item.value}</span>
                </span>
              ))}
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-4">
              归档后可在左侧「归档」页恢复；剧本文件不会被删除。
            </p>
          </div>
        ) : null}
      </ConfirmDialog>

      <SiteDialog
        open={siteDialog.open}
        site={siteDialog.site}
        onClose={() => setSiteDialog({ open: false })}
        onSaved={(siteId, created) => {
          if (created) navigate(href.site(siteId));
        }}
      />

      <ProjectDialog
        open={projectDialog.open}
        project={projectDialog.project}
        siteId={dialogSiteId}
        onClose={() => setProjectDialog({ open: false })}
        onSaved={(projectId, created) => {
          if (created) navigate(href.project(projectId));
        }}
      />

      {createProjectId ? (
        <CreateDialog
          open={createOpen}
          projectId={createProjectId}
          projectName={createProjectName}
          onClose={() => setCreateOpen(false)}
          onCreated={(newScriptId, sceneId) => {
            requestAutoEdit(newScriptId);
            navigate(sceneId ? href.scene(newScriptId, sceneId) : href.script(newScriptId));
          }}
        />
      ) : null}

      {menuOpen && isMobile ? (
        <div className="no-print fixed inset-0 z-[65] lg:hidden">
          <div
            className="anim-in absolute inset-0 bg-[#0b0a08]/45 backdrop-blur-[2px]"
            onClick={() => setMenuOpen(false)}
          />
          <div className="absolute left-0 top-0 h-full w-[286px] border-r border-line bg-paper shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <span className="text-[13px] font-semibold tracking-tight text-ink">剧本工作台</span>
              <IconButton onClick={() => setMenuOpen(false)} aria-label="关闭导航">
                <X size={16} />
              </IconButton>
            </div>
            <div className="h-[calc(100%-3.5rem)]">
              <SidebarInner route={route} onNavigate={() => setMenuOpen(false)} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function WorkspaceShell() {
  const { phase, error, refresh } = useWorkspace();
  const route = useRoute();
  const { theme, toggle } = useTheme();
  const { scale, cycle } = useReadingScale();
  const isMobile = useIsMobile();

  const scriptId = route.name === 'script' ? route.scriptId : null;

  if (phase === 'loading') return <LoadingScreen />;
  if (phase === 'error') {
    return <ErrorScreen message={error} onRetry={() => void refresh()} />;
  }

  return (
    <StoreProvider key={scriptId ?? 'no-script'} scriptId={scriptId}>
      <ToastProvider>
        <Shell
          route={route}
          theme={theme}
          onToggleTheme={toggle}
          scale={scale}
          onCycleScale={cycle}
          isMobile={isMobile}
        />
      </ToastProvider>
    </StoreProvider>
  );
}

function AuthGate() {
  const { status, login } = useAuth();

  useEffect(() => {
    if (status === 'locked') document.title = '登录 · 剧本工作台';
  }, [status]);

  if (status === 'checking') return <LoadingScreen />;
  if (status === 'locked') return <LoginScreen onSubmit={login} />;

  return (
    <WorkspaceProvider>
      <WorkspaceShell />
    </WorkspaceProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
