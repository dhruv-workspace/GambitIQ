import { useEffect, useRef } from 'react';
import { CornerDownRight, Trash2 } from 'lucide-react';
import type { MoveNode, MoveTree } from '../lib/moveTree';
import { LabelIcon } from './LabelBadge';

interface MoveTreeListProps {
  tree: MoveTree;
  activeNodeId: string;
  pgnResult: string;
  onSelectNode: (nodeId: string) => void;
  onDeleteBranch: (branchRootId: string) => void;
}

interface VariationBlockProps {
  tree: MoveTree;
  startNodeId: string;
  activeNodeId: string;
  activeRef: React.RefObject<HTMLButtonElement>;
  depth: number;
  onSelectNode: (nodeId: string) => void;
  onDeleteBranch: (branchRootId: string) => void;
}

/**
 * Renders a linear variation sequence starting at `startNodeId`,
 * recursively nesting any sub-branches indented underneath.
 */
function VariationBlock({
  tree,
  startNodeId,
  activeNodeId,
  activeRef,
  depth,
  onSelectNode,
  onDeleteBranch,
}: VariationBlockProps) {
  const linearNodes: MoveNode[] = [];
  let currId: string | null = startNodeId;

  while (currId) {
    const node: MoveNode | undefined = tree.nodes[currId];
    if (!node) break;
    linearNodes.push(node);
    currId = node.childrenIds[0] ?? null;
  }

  if (linearNodes.length === 0) return null;

  return (
    <div
      className="my-1 rounded-lg border border-slate-700/70 bg-slate-950/75 px-2 py-1.5"
      style={{ marginLeft: `${Math.min(depth * 10, 28)}px` }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
          <CornerDownRight className="mr-0.5 h-3 w-3 shrink-0 text-amber-400" />
          {linearNodes.map((n, idx) => {
            if (!n.move) return null;
            const isActive = n.id === activeNodeId;
            const showNumber = idx === 0 || n.move.color === 'w';
            const numPrefix = showNumber
              ? `${n.move.moveNumber}.${n.move.color === 'b' ? '..' : ''}`
              : null;

            return (
              <span key={n.id} className="inline-flex items-center gap-0.5">
                {numPrefix && (
                  <span className="font-mono text-[10px] text-slate-500">{numPrefix}</span>
                )}
                <button
                  ref={isActive ? activeRef : undefined}
                  type="button"
                  onClick={() => onSelectNode(n.id)}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-xs transition ${
                    isActive
                      ? 'bg-amber-500/25 font-bold text-amber-200 ring-1 ring-amber-400/50'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span>{n.move.san}</span>
                  {n.analyzed &&
                    n.analyzed.label !== 'good' &&
                    n.analyzed.label !== 'excellent' && (
                      <LabelIcon label={n.analyzed.label} size="xs" />
                    )}
                </button>
              </span>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onDeleteBranch(startNodeId)}
          className="shrink-0 rounded p-1 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
          title="Delete branch"
          aria-label="Delete branch"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Nested sub-branches inside this variation */}
      {linearNodes.map((n) => {
        const subBranches = n.childrenIds.slice(1);
        if (subBranches.length === 0) return null;
        return (
          <div key={`sub-${n.id}`} className="mt-1">
            {subBranches.map((subId) => (
              <VariationBlock
                key={subId}
                tree={tree}
                startNodeId={subId}
                activeNodeId={activeNodeId}
                activeRef={activeRef}
                depth={depth + 1}
                onSelectNode={onSelectNode}
                onDeleteBranch={onDeleteBranch}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function MoveTreeList({
  tree,
  activeNodeId,
  pgnResult,
  onSelectNode,
  onDeleteBranch,
}: MoveTreeListProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    const el = activeRef.current;
    if (!container || !el) return;

    // Scroll ONLY the move list container, never the page/window (fixes mobile auto-scroll)
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const relTop = eRect.top - cRect.top + container.scrollTop;
    const relBottom = eRect.bottom - cRect.top + container.scrollTop;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;

    if (relTop < viewTop) {
      container.scrollTo({ top: Math.max(0, relTop - 8), behavior: 'smooth' });
    } else if (relBottom > viewBottom) {
      container.scrollTo({ top: relBottom - container.clientHeight + 8, behavior: 'smooth' });
    }
  }, [activeNodeId]);

  // Build mainline rows with variations branching off either White's or Black's move (or root)
  const rootNode = tree.nodes[tree.rootId];
  const rootVariations = rootNode
    ? rootNode.childrenIds.filter((cid) => !tree.nodes[cid]?.isMainline)
    : [];

  const mainlineMoves: MoveNode[] = [];
  let curr: string | undefined = rootNode?.childrenIds.find(
    (cid) => tree.nodes[cid]?.isMainline,
  );
  while (curr) {
    const node: MoveNode | undefined = tree.nodes[curr];
    if (!node) break;
    mainlineMoves.push(node);
    curr = node.childrenIds.find((cid) => tree.nodes[cid]?.isMainline);
  }

  const rows: Array<{
    moveNumber: number;
    white?: MoveNode;
    black?: MoveNode;
  }> = [];

  for (let i = 0; i < mainlineMoves.length; i += 2) {
    const wm = mainlineMoves[i];
    const bm = mainlineMoves[i + 1];
    rows.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: wm,
      black: bm,
    });
  }

  const renderVariationsAfter = (node: MoveNode | undefined) => {
    if (!node) return null;
    const varIds = node.childrenIds.filter((cid) => !tree.nodes[cid]?.isMainline);
    if (varIds.length === 0) return null;
    return varIds.map((vid) => (
      <VariationBlock
        key={vid}
        tree={tree}
        startNodeId={vid}
        activeNodeId={activeNodeId}
        activeRef={activeRef}
        depth={1}
        onSelectNode={onSelectNode}
        onDeleteBranch={onDeleteBranch}
      />
    ));
  };

  return (
    <div className="flex max-h-80 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 lg:max-h-[380px]">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        <span>Moves</span>
        <span>{pgnResult}</span>
      </div>
      <div ref={scrollContainerRef} className="overflow-y-auto p-1.5">
        {rootVariations.map((vid) => (
          <VariationBlock
            key={vid}
            tree={tree}
            startNodeId={vid}
            activeNodeId={activeNodeId}
            activeRef={activeRef}
            depth={1}
            onSelectNode={onSelectNode}
            onDeleteBranch={onDeleteBranch}
          />
        ))}

        {rows.map((row) => (
          <div key={row.moveNumber}>
            <div className="grid grid-cols-[2.25rem_1fr_1fr] items-center gap-1 text-sm">
              <span className="pl-1.5 font-mono text-xs text-slate-500">{row.moveNumber}.</span>
              {row.white ? (
                <button
                  ref={activeNodeId === row.white.id ? activeRef : undefined}
                  type="button"
                  onClick={() => onSelectNode(row.white!.id)}
                  className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-left font-mono text-xs transition sm:text-sm ${
                    activeNodeId === row.white.id
                      ? 'bg-sky-500/20 font-bold text-sky-200 ring-1 ring-sky-500/40'
                      : 'text-slate-200 hover:bg-slate-800/70'
                  }`}
                >
                  <span>{row.white.move?.san}</span>
                  {row.white.analyzed &&
                    row.white.analyzed.label !== 'good' &&
                    row.white.analyzed.label !== 'excellent' && (
                      <LabelIcon label={row.white.analyzed.label} size="xs" />
                    )}
                </button>
              ) : (
                <span />
              )}
              {row.black ? (
                <button
                  ref={activeNodeId === row.black.id ? activeRef : undefined}
                  type="button"
                  onClick={() => onSelectNode(row.black!.id)}
                  className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-left font-mono text-xs transition sm:text-sm ${
                    activeNodeId === row.black.id
                      ? 'bg-sky-500/20 font-bold text-sky-200 ring-1 ring-sky-500/40'
                      : 'text-slate-200 hover:bg-slate-800/70'
                  }`}
                >
                  <span>{row.black.move?.san}</span>
                  {row.black.analyzed &&
                    row.black.analyzed.label !== 'good' &&
                    row.black.analyzed.label !== 'excellent' && (
                      <LabelIcon label={row.black.analyzed.label} size="xs" />
                    )}
                </button>
              ) : (
                <span />
              )}
            </div>

            {renderVariationsAfter(row.white)}
            {renderVariationsAfter(row.black)}
          </div>
        ))}
      </div>
    </div>
  );
}
