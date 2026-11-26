import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Clapperboard, X } from 'lucide-react';
import { AuthProvider, useAuth } from './lib/auth';
import { StoreProvider, useStore } from './lib/store';
import { navigate, useIsMobile, useReadingScale, useRoute, useTheme } from './lib/hooks';
import { CharactersView } from './components/CharactersView';
import { CreateDialog } from './components/CreateDialog';
import { ImportDialog } from './components/ImportDialog';
import { LoginScreen } from './components/Login';
import { Overview } from './components/Overview';
import { Rail } from './components/Rail';
import { SceneView } from './components/SceneView';
import { SearchDialog } from './components/SearchDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { Sidebar, SidebarInner } from './components/Sidebar';
import { TopBar } from './components/TopBar';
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

function EditBar({ onSave }: { onSave: () => Promise<void> }) {
  const { dirty, saving, discard } = useStore();
  if (!dirty) return null;

  return (
    <div className="no-print fixed inset-x-0 bottom-4 z-[60] flex justify-center px-4">
      <div className="flex items-center gap-1.5 rounded-full border border-line bg-surface/95 py-1.5 pl-4 pr-1.5 shadow-[0_18px_44px_-18px_rgba(15,14,10,0.45)] backdrop-blur">
        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#d97706]" />
          未保存的修改
        </span>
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

function Shell() {
  const { script, phase, error, dirty, save, reload } = useStore();
  const route = useRoute();
  const { theme, toggle } = useTheme();
  const { scale, cycle } = useReadingScale();
  const isMobile = useIsMobile();
  const toast = useToast();

  const [editing, setEditing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const handleSave = async () => {
    const result = await save();
    if (result.ok) toast('已保存到 data/script.json');
    else toast(result.error || '保存失败', 'error');
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void handleSave();
      }
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save]);

  useEffect(() => {
    setMenuOpen(false);
  }, [route]);

  useEffect(() => {
    const openImport = () => setImportOpen(true);
    const openCreate = () => setCreateOpen(true);
    window.addEventListener('scenario:import', openImport);
    window.addEventListener('scenario:create', openCreate);
    return () => {
      window.removeEventListener('scenario:import', openImport);
      window.removeEventListener('scenario:create', openCreate);
    };
  }, []);

  useEffect(() => {
    if (route.name !== 'scene') setEditing(false);
  }, [route.name]);

  if (phase === 'loading') return <LoadingScreen />;
  if (phase === 'error' || !script) {
    return <ErrorScreen message={error} onRetry={() => void reload()} />;
  }

  const currentScene =
    route.name === 'scene' ? script.scenes.find((scene) => scene.id === route.id) : undefined;

  const startEditing = () => {
    setEditing(true);
    if (route.name !== 'scene' && script.scenes[0]) {
      navigate(`/scene/${script.scenes[0].id}`);
    }
  };

  const toggleEditing = () => {
    if (editing && dirty) toast('修改尚未保存，可在底部保存', 'info');
    setEditing((value) => !value);
  };

  return (
    <div className="relative z-10 min-h-screen">
      <TopBar
        theme={theme}
        onToggleTheme={toggle}
        scale={scale}
        onCycleScale={cycle}
        editing={editing}
        onToggleEdit={toggleEditing}
        onSearch={() => setSearchOpen(true)}
        onImport={() => setImportOpen(true)}
        onCreate={() => setCreateOpen(true)}
        onOpenMenu={() => setMenuOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <div className="mx-auto flex max-w-[1540px] items-start">
        <Sidebar route={route} />

        <main className="min-w-0 flex-1 px-4 py-8 sm:px-8 sm:py-10 xl:px-10">
          {route.name === 'overview' ? (
            <Overview
              onImport={() => setImportOpen(true)}
              onCreate={() => setCreateOpen(true)}
              onToggleEdit={startEditing}
            />
          ) : null}
          {route.name === 'characters' ? <CharactersView editing={editing} /> : null}
          {route.name === 'scene' ? (
            <SceneView sceneId={route.id} beatId={route.beatId} editing={editing} />
          ) : null}
        </main>

        {currentScene ? <Rail scene={currentScene} /> : null}
      </div>

      <EditBar onSave={handleSave} />
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      <CreateDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(sceneId) => {
          setEditing(true);
          navigate(`/scene/${sceneId}`);
        }}
      />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />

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

function AuthGate() {
  const { status, login } = useAuth();

  if (status === 'checking') return <LoadingScreen />;
  if (status === 'locked') return <LoginScreen onSubmit={login} />;

  return (
    <StoreProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </StoreProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
