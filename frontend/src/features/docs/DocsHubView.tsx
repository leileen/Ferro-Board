import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Link2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';

import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { DocsRootInfo, DocTreeNode, Project } from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  parseMarkdownToDocument,
  serializeDocumentToMarkdown,
  type ParsedDocument,
} from './markdownSerializer';
import { NotionBlockEditor } from './NotionBlockEditor';

interface DocsHubViewProps {
  project: Project;
}

export function DocsHubView({ project }: DocsHubViewProps) {
  const t = useT();
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const pushToast = useToastStore((s) => s.pushToast);

  const [rootInfo, setRootInfo] = useState<DocsRootInfo | null>(null);
  const [tree, setTree] = useState<DocTreeNode[]>([]);
  const [query, setQuery] = useState('');
  const [activeRelPath, setActiveRelPath] = useState<string | null>(null);
  const [doc, setDoc] = useState<ParsedDocument | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const activePathRef = useRef<string | null>(null);
  const isDirtyRef = useRef(false);

  useEffect(() => {
    activePathRef.current = activeRelPath;
  }, [activeRelPath]);
  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  const loadTree = useCallback(async () => {
    try {
      const info = await api.getProjectDocsRoot(project.id);
      setRootInfo(info);
      const nodes = await api.listProjectDocs(project.id);
      setTree(nodes);
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }, [project.id, pushToast]);

  const openDocument = useCallback(
    async (relPath: string) => {
      try {
        const res = await api.readDoc(project.id, relPath);
        // Dirty-Flag Write Only: opening NEVER writes back to disk.
        setActiveRelPath(res.relPath);
        setDoc(parseMarkdownToDocument(res.content));
        setIsDirty(false);
      } catch (err) {
        pushToast({
          tone: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [project.id, pushToast],
  );

  // Reset buffer cleanly when project or vault changes
  useEffect(() => {
    setActiveRelPath(null);
    setDoc(null);
    setIsDirty(false);
    void loadTree();
  }, [loadTree]);

  useEffect(() => {
    let unlistenVault: (() => void) | undefined;
    let unlistenExternal: (() => void) | undefined;

    void api
      .onVaultSwitched(() => {
        setActiveRelPath(null);
        setDoc(null);
        setIsDirty(false);
        setTree([]);
      })
      .then((fn) => {
        unlistenVault = fn;
      });

    void api
      .onDocExternalChanged((payload) => {
        if (payload.projectId !== project.id) return;
        void loadTree();
        if (payload.relPath === activePathRef.current && !isDirtyRef.current) {
          void openDocument(payload.relPath);
        }
      })
      .then((fn) => {
        unlistenExternal = fn;
      });

    return () => {
      unlistenVault?.();
      unlistenExternal?.();
    };
  }, [project.id, loadTree, openDocument]);

  const flushSave = useCallback(
    async (targetPath: string, targetDoc: ParsedDocument) => {
      setSaving(true);
      try {
        const md = serializeDocumentToMarkdown(targetDoc);
        await api.saveDoc(project.id, targetPath, md);
        setIsDirty(false);
      } catch (err) {
        pushToast({
          tone: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setSaving(false);
      }
    },
    [project.id, pushToast],
  );

  const handleDocChange = useCallback(
    (next: ParsedDocument) => {
      setDoc(next);
      setIsDirty(true);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      if (!activeRelPath) return;
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void flushSave(activeRelPath, next);
      }, 800);
    },
    [activeRelPath, flushSave],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (activeRelPath && doc && isDirty) {
          e.preventDefault();
          void flushSave(activeRelPath, doc);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeRelPath, doc, isDirty, flushSave]);

  const handleCreateDoc = async () => {
    const name = window.prompt(t('docs.newDocPrompt'))?.trim();
    if (!name) return;
    try {
      const created = await api.createDoc(project.id, name);
      await loadTree();
      setActiveRelPath(created.relPath);
      setDoc(parseMarkdownToDocument(created.content));
      setIsDirty(false);
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCreateFolder = async () => {
    const name = window.prompt(t('docs.newFolderPrompt'))?.trim();
    if (!name) return;
    try {
      await api.createDocFolder(project.id, name);
      await loadTree();
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleLinkExternalFolder = async () => {
    if (!api.isTauri()) return;
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked !== 'string' || !picked.trim()) return;
    try {
      await api.setProjectDocsRoot(project.id, picked, true);
      setActiveRelPath(null);
      setDoc(null);
      setIsDirty(false);
      await loadTree();
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteNode = async (node: DocTreeNode) => {
    if (!window.confirm(t('docs.deleteConfirm', { name: node.name }))) return;
    try {
      await api.deleteDoc(project.id, node.relPath);
      if (activeRelPath === node.relPath) {
        setActiveRelPath(null);
        setDoc(null);
        setIsDirty(false);
      }
      await loadTree();
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleExtractTask = useCallback(
    async (title: string): Promise<string | null> => {
      if (!activeRelPath) return null;
      try {
        const res = await api.extractTaskFromDoc({
          projectId: project.id,
          docPath: activeRelPath,
          title,
        });
        await refreshActiveProject();
        pushToast({
          tone: 'success',
          message: t('docs.extractedToast', { code: res.taskCode }),
        });
        return res.taskCode;
      } catch (err) {
        pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
        return null;
      }
    },
    [activeRelPath, project.id, refreshActiveProject, pushToast, t],
  );

  const headings = useMemo(() => {
    if (!doc) return [];
    return doc.blocks.filter(
      (b) => b.type === 'heading1' || b.type === 'heading2' || b.type === 'heading3',
    );
  }, [doc]);

  const filterTree = useCallback((nodes: DocTreeNode[], q: string): DocTreeNode[] => {
    if (!q) return nodes;
    const out: DocTreeNode[] = [];
    for (const node of nodes) {
      if (node.isDir) {
        const children = filterTree(node.children, q);
        if (children.length > 0 || node.name.toLowerCase().includes(q)) {
          out.push({ ...node, children });
        }
      } else if (node.name.toLowerCase().includes(q)) {
        out.push(node);
      }
    }
    return out;
  }, []);

  const visibleTree = useMemo(
    () => filterTree(tree, query.trim().toLowerCase()),
    [tree, query, filterTree],
  );

  const renderTree = (nodes: DocTreeNode[], depth = 0) => (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {nodes.map((node) => {
        const active = !node.isDir && node.relPath === activeRelPath;
        return (
          <li key={node.relPath}>
            <div
              className="group flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs"
              style={{
                paddingLeft: `${8 + depth * 12}px`,
                background: active ? 'var(--fb-nav-active-bg)' : 'transparent',
                color: active ? 'var(--fb-nav-active-fg)' : 'var(--fb-on-surface)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  if (!node.isDir) void openDocument(node.relPath);
                }}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left"
                style={{ color: 'inherit' }}
              >
                {node.isDir ? <Folder size={13} className="shrink-0 opacity-70" /> : <FileText size={13} className="shrink-0 opacity-70" />}
                <span className="truncate">{node.name}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteNode(node)}
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 opacity-0 group-hover:opacity-65 hover:opacity-100"
                style={{ color: 'inherit' }}
                title={t('common.delete')}
              >
                <Trash2 size={11} />
              </button>
            </div>
            {node.isDir && node.children.length > 0 ? renderTree(node.children, depth + 1) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden" data-tour-id="docs.root">
      {/* Left Doc Tree Sidebar */}
      <aside
        className="flex w-64 shrink-0 flex-col border-r"
        style={{
          background: 'rgba(128, 128, 160, 0.06)',
          borderColor: 'var(--fb-divider-color, var(--fb-outline-variant))',
          backdropFilter: 'blur(16px)',
        }}
      >
        <div className="flex flex-col gap-2 p-3">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold">{t('docs.title')}</span>
            <div className="flex items-center gap-0.5">
              <Button variant="ghost" size="icon" className="h-7 w-7" title={t('docs.newDoc')} onClick={() => void handleCreateDoc()}>
                <FilePlus2 size={13} />
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" title={t('docs.newFolder')} onClick={() => void handleCreateFolder()}>
                <FolderPlus size={13} />
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" title={t('docs.linkExternal')} onClick={() => void handleLinkExternalFolder()}>
                <Link2 size={13} />
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" title={t('docs.refresh')} onClick={() => void loadTree()}>
                <RefreshCw size={12} />
              </Button>
            </div>
          </div>

          <div className="relative">
            <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 opacity-55" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('docs.searchPlaceholder')}
              className="fb-input h-8 w-full pl-8 pr-2.5 text-xs"
            />
          </div>

          {rootInfo ? (
            <div className="flex items-center gap-1.5 text-[10px] opacity-70" title={rootInfo.docsDir}>
              <FolderOpen size={11} className="shrink-0" />
              <span className="truncate">{rootInfo.isExternal ? 'External' : 'Vault'}: {rootInfo.docsDir}</span>
            </div>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3">
          {visibleTree.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs opacity-60">{t('docs.empty')}</p>
          ) : (
            renderTree(visibleTree)
          )}
        </div>

        {headings.length > 0 ? (
          <div className="border-t p-3 text-[11px]" style={{ borderColor: 'var(--fb-divider-color)' }}>
            <div className="mb-1 text-[10px] font-semibold uppercase opacity-60">{t('docs.outline')}</div>
            <ul className="m-0 flex max-h-32 list-none flex-col gap-0.5 overflow-y-auto p-0">
              {headings.map((h) => (
                <li
                  key={h.id}
                  className="truncate opacity-80"
                  style={{
                    paddingLeft:
                      h.type === 'heading3' ? 16 : h.type === 'heading2' ? 8 : 0,
                  }}
                >
                  {h.text || 'Untitled'}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </aside>

      {/* Main Editor Pane */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {activeRelPath && doc ? (
          <>
            <div
              className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-5 text-xs"
              style={{ borderColor: 'var(--fb-divider-color, var(--fb-outline-variant))' }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <FileText size={14} className="shrink-0 opacity-70" />
                <span className="truncate font-semibold">{activeRelPath}</span>
                {isDirty ? (
                  <Badge variant="warning" className="text-[10px]">Unsaved</Badge>
                ) : (
                  <Badge variant="success" className="text-[10px]">Saved</Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="tonal"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() =>
                    usePresentationStore.getState().openOverlay({
                      kind: 'ai-architect',
                      projectId: project.id,
                      docRelPath: activeRelPath,
                    })
                  }
                >
                  <Sparkles size={12} />
                  AI Architect
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 text-xs"
                  disabled={!isDirty || saving}
                  onClick={() => void flushSave(activeRelPath, doc)}
                >
                  <Save size={12} />
                  {t('common.save')}
                </Button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              <NotionBlockEditor
                project={project}
                docPath={activeRelPath}
                document={doc}
                onChange={handleDocChange}
                onExtractTask={handleExtractTask}
              />
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <FileText size={32} className="opacity-35" />
            <p className="m-0 max-w-sm text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('docs.selectHint')}
            </p>
            <Button variant="primary" size="sm" onClick={() => void handleCreateDoc()}>
              <FilePlus2 size={13} />
              {t('docs.newDoc')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
