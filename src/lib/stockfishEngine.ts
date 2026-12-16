import { Chess } from 'chess.js';
import { ANALYSIS_CONFIG } from '../config/analysis';
import type { PlayerColor, PositionEval, PvLine } from '../types/chess';
import { terminalEvalToWhite } from './scoring';
import { parseUciInfoLine } from './uciParser';

export interface EngineProgress {
  current: number;
  total: number;
  currentDepth: number;
  targetDepth: number;
  fen: string;
}

const DEFAULT_SCRIPT_FALLBACK = 'stockfish-19-lite-single.js';

async function resolveWorkerScriptUrl(): Promise<string> {
  const base = import.meta.env.BASE_URL ?? '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  try {
    const res = await fetch(`${normalizedBase}stockfish/manifest.json`);
    if (res.ok) {
      const data = (await res.json()) as { js?: string };
      if (data.js) {
        return `${normalizedBase}stockfish/${data.js}`;
      }
    }
  } catch {
    // Fallback to known filename
  }
  return `${normalizedBase}stockfish/${DEFAULT_SCRIPT_FALLBACK}`;
}

function getSideToMove(fen: string): PlayerColor {
  const parts = fen.split(' ');
  return parts[1] === 'b' ? 'b' : 'w';
}

function getTerminalEval(fen: string, ply: number, targetDepth: number): PositionEval | null {
  try {
    const chess = new Chess(fen);
    if (!chess.isGameOver()) return null;
    const outcome: 'checkmate' | 'draw' = chess.isCheckmate() ? 'checkmate' : 'draw';
    const sideToMove = chess.turn() as PlayerColor;
    return {
      fen,
      ply,
      depth: targetDepth,
      isTerminal: true,
      terminalOutcome: outcome,
      lines: [
        {
          multipv: 1,
          score: terminalEvalToWhite(outcome, sideToMove),
          pv: [],
          depth: targetDepth,
        },
      ],
    };
  } catch {
    return null;
  }
}

export class StockfishAnalyzer {
  private worker: Worker | null = null;
  private ready = false;
  private engineVersion = 'Stockfish 19 Lite';
  private lineListeners = new Set<(line: string) => void>();
  private aborted = false;

  get version(): string {
    return this.engineVersion;
  }

  private emit(line: string): void {
    for (const listener of this.lineListeners) {
      listener(line);
    }
  }

  private send(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  private waitFor(predicate: (line: string) => boolean, timeoutMs = 20000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.lineListeners.delete(handler);
        reject(new Error('Stockfish timed out waiting for response.'));
      }, timeoutMs);

      const handler = (line: string) => {
        if (predicate(line)) {
          clearTimeout(timer);
          this.lineListeners.delete(handler);
          resolve(line);
        }
      };

      this.lineListeners.add(handler);
    });
  }

  async init(): Promise<void> {
    if (this.ready && this.worker) return;
    this.aborted = false;

    const scriptUrl = await resolveWorkerScriptUrl();
    const worker = new Worker(scriptUrl);
    this.worker = worker;

    await new Promise<void>((resolve, reject) => {
      const onError = (ev: ErrorEvent) => {
        cleanup();
        reject(new Error(ev.message || 'Failed to start Stockfish Web Worker.'));
      };
      const onMessage = (ev: MessageEvent) => {
        const raw = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
        for (const part of raw.split(/\r?\n/)) {
          const trimmed = part.trim();
          if (!trimmed) continue;
          if (trimmed.startsWith('id name ')) {
            this.engineVersion = trimmed.slice('id name '.length).trim();
          }
          this.emit(trimmed);
        }
      };
      const cleanup = () => {
        worker.removeEventListener('error', onError);
      };

      worker.addEventListener('error', onError);
      worker.addEventListener('message', onMessage);

      this.waitFor((l) => l === 'uciok', 30000)
        .then(() => {
          this.send(`setoption name MultiPV value ${ANALYSIS_CONFIG.multiPv}`);
          this.send('setoption name Threads value 1');
          this.send('setoption name Hash value 32');
          this.send('isready');
          return this.waitFor((l) => l === 'readyok', 30000);
        })
        .then(() => {
          cleanup();
          this.ready = true;
          resolve();
        })
        .catch((err) => {
          cleanup();
          reject(err);
        });

      this.send('uci');
    });
  }

  cancel(): void {
    this.aborted = true;
    if (this.worker) {
      try {
        this.worker.postMessage('stop');
      } catch {
        // ignore
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.ready = false;
    this.lineListeners.clear();
  }

  dispose(): void {
    this.cancel();
  }

  async evaluatePosition(
    fen: string,
    ply: number,
    targetDepth: number,
    onDepthUpdate?: (depth: number) => void,
  ): Promise<PositionEval> {
    if (this.aborted) {
      throw new DOMException('Analysis cancelled', 'AbortError');
    }

    const terminal = getTerminalEval(fen, ply, targetDepth);
    if (terminal) return terminal;

    if (!this.worker || !this.ready) {
      await this.init();
    }

    const linesByPv = new Map<number, PvLine>();
    let maxDepthSeen = 0;

    return await new Promise<PositionEval>((resolve, reject) => {
      const handler = (line: string) => {
        if (this.aborted) {
          this.lineListeners.delete(handler);
          reject(new DOMException('Analysis cancelled', 'AbortError'));
          return;
        }
        if (line.startsWith('info ')) {
          const parsed = parseUciInfoLine(line, getSideToMove(fen));
          if (parsed) {
            const existing = linesByPv.get(parsed.multipv);
            if (!existing || parsed.depth >= existing.depth) {
              linesByPv.set(parsed.multipv, parsed);
            }
            if (parsed.depth > maxDepthSeen) {
              maxDepthSeen = parsed.depth;
              onDepthUpdate?.(maxDepthSeen);
            }
          }
        } else if (line.startsWith('bestmove ')) {
          this.lineListeners.delete(handler);
          const sorted = Array.from(linesByPv.values()).sort((a, b) => a.multipv - b.multipv);
          resolve({
            fen,
            ply,
            depth: maxDepthSeen || targetDepth,
            lines: sorted,
          });
        }
      };

      this.lineListeners.add(handler);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${targetDepth}`);
    });
  }

  async analyzePositions(
    fens: string[],
    targetDepth: number,
    onProgress?: (progress: EngineProgress) => void,
  ): Promise<PositionEval[]> {
    this.aborted = false;
    await this.init();
    this.send('ucinewgame');
    this.send('isready');
    await this.waitFor((l) => l === 'readyok', 15000);

    const results: PositionEval[] = [];
    const total = fens.length;

    for (let i = 0; i < total; i++) {
      if (this.aborted) {
        throw new DOMException('Analysis cancelled', 'AbortError');
      }
      const fen = fens[i]!;
      onProgress?.({
        current: i,
        total,
        currentDepth: 0,
        targetDepth,
        fen,
      });

      const evalResult = await this.evaluatePosition(fen, i, targetDepth, (d) => {
        onProgress?.({
          current: i,
          total,
          currentDepth: d,
          targetDepth,
          fen,
        });
      });

      results.push(evalResult);
      onProgress?.({
        current: i + 1,
        total,
        currentDepth: targetDepth,
        targetDepth,
        fen,
      });
    }

    return results;
  }
}

export interface LiveSearchCallbacks {
  onUpdate?: (result: PositionEval) => void;
  onComplete: (result: PositionEval) => void;
  onError?: (err: Error) => void;
}

/**
 * Reusable live Stockfish 19 worker for interactive "what if" analysis.
 * Strictly cancels stale searches and ignores late results via request IDs.
 */
export class LiveStockfishEngine {
  private worker: Worker | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private activeRequestId = 0;
  private activeHandler: ((line: string) => void) | null = null;

  private ensureInit(): Promise<void> {
    if (this.ready && this.worker) return Promise.resolve();
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const scriptUrl = await resolveWorkerScriptUrl();
      const worker = new Worker(scriptUrl);
      this.worker = worker;

      await new Promise<void>((resolve, reject) => {
        let stage: 'uci' | 'ready' | 'done' = 'uci';

        const onError = (ev: ErrorEvent) => {
          cleanup();
          reject(new Error(ev.message || 'Failed to start live Stockfish worker.'));
        };

        const onMessage = (ev: MessageEvent) => {
          const raw = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
          for (const part of raw.split(/\r?\n/)) {
            const line = part.trim();
            if (!line) continue;

            if (stage === 'uci' && line === 'uciok') {
              stage = 'ready';
              worker.postMessage(`setoption name MultiPV value ${ANALYSIS_CONFIG.multiPv}`);
              worker.postMessage('setoption name Threads value 1');
              worker.postMessage('setoption name Hash value 32');
              worker.postMessage('isready');
              continue;
            }
            if (stage === 'ready' && line === 'readyok') {
              stage = 'done';
              this.ready = true;
              cleanup();
              resolve();
              continue;
            }

            if (this.activeHandler) {
              this.activeHandler(line);
            }
          }
        };

        const cleanup = () => {
          worker.removeEventListener('error', onError);
        };

        worker.addEventListener('error', onError);
        worker.addEventListener('message', onMessage);
        worker.postMessage('uci');
      });
    })();

    return this.initPromise;
  }

  /**
   * Immediately stops the current search and invalidates any late results from it.
   */
  stop(): void {
    this.activeRequestId += 1;
    this.activeHandler = null;
    if (this.worker && this.ready) {
      try {
        this.worker.postMessage('stop');
      } catch {
        // ignore
      }
    }
  }

  /**
   * Starts a new live search for `fen`. Cancels any prior search and guarantees
   * that stale results from older searches are never delivered.
   */
  search(
    fen: string,
    ply: number,
    targetDepth: number,
    callbacks: LiveSearchCallbacks,
  ): number {
    const requestId = ++this.activeRequestId;
    this.activeHandler = null;

    // Handle terminal positions immediately
    const terminal = getTerminalEval(fen, ply, targetDepth);
    if (terminal) {
      if (this.worker && this.ready) {
        try {
          this.worker.postMessage('stop');
        } catch {
          // ignore
        }
      }
      queueMicrotask(() => {
        if (this.activeRequestId === requestId) {
          callbacks.onComplete(terminal);
        }
      });
      return requestId;
    }

    this.ensureInit()
      .then(() => {
        // Abort if another search was started while initializing
        if (this.activeRequestId !== requestId || !this.worker) return;

        // Tell engine to abort any previous search before starting the new one
        this.worker.postMessage('stop');

        const sideToMove = getSideToMove(fen);
        const linesByPv = new Map<number, PvLine>();
        let maxDepthSeen = 0;

        this.activeHandler = (line: string) => {
          // Strictly ignore anything from a superseded request
          if (this.activeRequestId !== requestId) return;

          if (line.startsWith('info ')) {
            const parsed = parseUciInfoLine(line, sideToMove);
            if (parsed) {
              const existing = linesByPv.get(parsed.multipv);
              if (!existing || parsed.depth >= existing.depth) {
                linesByPv.set(parsed.multipv, parsed);
              }
              if (parsed.depth >= maxDepthSeen) {
                maxDepthSeen = parsed.depth;
                const sorted = Array.from(linesByPv.values()).sort((a, b) => a.multipv - b.multipv);
                callbacks.onUpdate?.({
                  fen,
                  ply,
                  depth: maxDepthSeen,
                  lines: sorted,
                });
              }
            }
          } else if (line.startsWith('bestmove ')) {
            this.activeHandler = null;
            const sorted = Array.from(linesByPv.values()).sort((a, b) => a.multipv - b.multipv);
            callbacks.onComplete({
              fen,
              ply,
              depth: maxDepthSeen || targetDepth,
              lines: sorted,
            });
          }
        };

        this.worker.postMessage(`position fen ${fen}`);
        this.worker.postMessage(`go depth ${targetDepth}`);
      })
      .catch((err) => {
        if (this.activeRequestId === requestId) {
          callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      });

    return requestId;
  }

  dispose(): void {
    this.stop();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.ready = false;
    this.initPromise = null;
  }
}
