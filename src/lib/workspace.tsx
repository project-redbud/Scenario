import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as api from './api';
import type { Library, ProjectNode, ScriptSummary, SiteNode } from '../types';

interface ProjectRef {
  site: SiteNode;
  project: ProjectNode;
}

interface ScriptRef extends ProjectRef {
  script: ScriptSummary;
}

type Result = { ok: boolean; error?: string };

interface WorkspaceValue {
  tree: Library | null;
  phase: 'loading' | 'ready' | 'error';
  error: string;
  refresh: () => Promise<void>;
  findSite: (siteId: string) => SiteNode | null;
  findProject: (projectId: string) => ProjectRef | null;
  findScript: (scriptId: string) => ScriptRef | null;
  createSite: (input: api.SiteInput) => Promise<Result & { site?: SiteNode }>;
  updateSite: (siteId: string, input: Partial<api.SiteInput>) => Promise<Result>;
  createProject: (
    siteId: string,
    input: api.ProjectInput,
  ) => Promise<Result & { project?: ProjectNode }>;
  updateProject: (projectId: string, input: Partial<api.ProjectInput>) => Promise<Result>;
  createScript: (
    projectId: string,
    payload: api.NewScriptPayload,
  ) => Promise<Result & { scriptId?: string; sceneId?: string }>;
  archiveNode: (kind: api.ArchiveKind, id: string) => Promise<Result>;
  restoreNode: (kind: api.ArchiveKind, id: string) => Promise<Result>;
  purgeNode: (
    kind: api.ArchiveKind,
    id: string,
  ) => Promise<Result & { details?: api.PurgeResult }>;
  moveScript: (projectId: string, scriptId: string, dir: -1 | 1) => Promise<Result>;
  syncProjectCharacters: (
    projectId: string,
  ) => Promise<Result & { details?: api.ProjectCharacterSyncResult }>;
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : '操作失败，请稍后重试';

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [tree, setTree] = useState<Library | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setPhase('loading');
    try {
      const data = await api.fetchTree();
      setTree(data);
      setError('');
      setPhase('ready');
    } catch (err) {
      setError(messageOf(err));
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const findSite = useCallback(
    (siteId: string) => tree?.sites.find((site) => site.id === siteId) || null,
    [tree],
  );

  const findProject = useCallback(
    (projectId: string): ProjectRef | null => {
      if (!tree) return null;
      for (const site of tree.sites) {
        const project = site.projects.find((item) => item.id === projectId);
        if (project) return { site, project };
      }
      return null;
    },
    [tree],
  );

  const findScript = useCallback(
    (scriptId: string): ScriptRef | null => {
      if (!tree) return null;
      for (const site of tree.sites) {
        for (const project of site.projects) {
          const script = project.scripts.find((item) => item.id === scriptId);
          if (script) return { site, project, script };
        }
      }
      return null;
    },
    [tree],
  );

  const createSite = useCallback<WorkspaceValue['createSite']>(
    async (input) => {
      try {
        const site = await api.createSite(input);
        await load(true);
        return { ok: true, site };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const updateSite = useCallback<WorkspaceValue['updateSite']>(
    async (siteId, input) => {
      try {
        await api.updateSite(siteId, input);
        await load(true);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const createProject = useCallback<WorkspaceValue['createProject']>(
    async (siteId, input) => {
      try {
        const project = await api.createProject(siteId, input);
        await load(true);
        return { ok: true, project };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const updateProject = useCallback<WorkspaceValue['updateProject']>(
    async (projectId, input) => {
      try {
        await api.updateProject(projectId, input);
        await load(true);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const createScript = useCallback<WorkspaceValue['createScript']>(
    async (projectId, payload) => {
      try {
        const { script, entry } = await api.createScript(projectId, payload);
        await load(true);
        return { ok: true, scriptId: entry.id, sceneId: script.scenes[0]?.id };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const archiveNode = useCallback<WorkspaceValue['archiveNode']>(
    async (kind, id) => {
      try {
        await api.archiveNode(kind, id);
        await load(true);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const restoreNode = useCallback<WorkspaceValue['restoreNode']>(
    async (kind, id) => {
      try {
        await api.restoreNode(kind, id);
        await load(true);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const purgeNode = useCallback<WorkspaceValue['purgeNode']>(
    async (kind, id) => {
      try {
        const details = await api.purgeNode(kind, id);
        await load(true);
        return { ok: true, details };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const moveScript = useCallback<WorkspaceValue['moveScript']>(
    async (projectId, scriptId, dir) => {
      try {
        await api.reorderScript(projectId, scriptId, dir);
        await load(true);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const syncProjectCharacters = useCallback<WorkspaceValue['syncProjectCharacters']>(
    async (projectId) => {
      try {
        const details = await api.syncProjectCharacters(projectId);
        await load(true);
        return { ok: true, details };
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
    [load],
  );

  const value = useMemo<WorkspaceValue>(
    () => ({
      tree,
      phase,
      error,
      refresh: () => load(true),
      findSite,
      findProject,
      findScript,
      createSite,
      updateSite,
      createProject,
      updateProject,
      createScript,
      archiveNode,
      restoreNode,
      purgeNode,
      moveScript,
      syncProjectCharacters,
    }),
    [
      tree,
      phase,
      error,
      load,
      findSite,
      findProject,
      findScript,
      createSite,
      updateSite,
      createProject,
      updateProject,
      createScript,
      archiveNode,
      restoreNode,
      purgeNode,
      moveScript,
      syncProjectCharacters,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace 必须在 WorkspaceProvider 内部使用');
  return value;
}
