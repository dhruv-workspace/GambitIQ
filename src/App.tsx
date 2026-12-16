import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ANALYSIS_CONFIG } from './config/analysis';
import { GameListScreen } from './components/GameListScreen';
import { HomeScreen } from './components/HomeScreen';
import { PracticeScreen } from './components/PracticeScreen';
import { ReviewScreen } from './components/ReviewScreen';
import { SummaryScreen } from './components/SummaryScreen';
import { buildGameAnalysis } from './lib/analyzeGame';
import { getCachedAnalysis, listCachedGameIds, saveCachedAnalysis } from './lib/cache';
import { ChessComApiError, fetchArchiveMonth, fetchArchives } from './lib/chessComApi';
import { parsePgnGame, type ParsedGame } from './lib/pgn';
import { StockfishAnalyzer, type EngineProgress } from './lib/stockfishEngine';
import type { GameAnalysis, GameSummaryItem, TimeClass } from './types/chess';

type Screen = 'home' | 'games' | 'summary' | 'review' | 'practice';

const LAST_USER_KEY = 'gambitiq:lastUsername';

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [username, setUsername] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST_USER_KEY) ?? '';
    } catch {
      return '';
    }
  });

  // Archive & games state
  const [archives, setArchives] = useState<string[]>([]);
  const [nextArchiveIndex, setNextArchiveIndex] = useState(0);
  const [games, setGames] = useState<GameSummaryItem[]>([]);
  const [cachedIds, setCachedIds] = useState<Set<string>>(() => new Set());
  const [selectedFilter, setSelectedFilter] = useState<TimeClass | 'all'>('all');
  const [isLoadingInitial, setIsLoadingInitial] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiErrorKind, setApiErrorKind] = useState<string | null>(null);

  // Selected game & replay state
  const [selectedGame, setSelectedGame] = useState<GameSummaryItem | null>(null);
  const [parsedGame, setParsedGame] = useState<ParsedGame | null>(null);
  const [currentPly, setCurrentPly] = useState(0);

  // Stockfish analysis state
  const [depth, setDepth] = useState<number>(ANALYSIS_CONFIG.depth.default);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<EngineProgress | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const analyzerRef = useRef<StockfishAnalyzer | null>(null);

  // Load list of cached game IDs on mount
  useEffect(() => {
    listCachedGameIds().then(setCachedIds).catch(() => {});
    return () => {
      analyzerRef.current?.dispose();
    };
  }, []);

  const stopRunningAnalysis = useCallback(() => {
    if (analyzerRef.current) {
      analyzerRef.current.cancel();
      analyzerRef.current = null;
    }
    setIsAnalyzing(false);
    setProgress(null);
  }, []);

  const loadUsernameGames = useCallback(async (rawUser: string) => {
    const clean = rawUser.trim();
    if (!clean) return;
    setUsername(clean);
    setApiError(null);
    setApiErrorKind(null);
    setIsLoadingInitial(true);

    try {
      const archiveList = await fetchArchives(clean);
      try {
        localStorage.setItem(LAST_USER_KEY, clean);
      } catch {
        // ignore storage restrictions
      }
      setArchives(archiveList);
      setGames([]);
      setNextArchiveIndex(0);
      setSelectedFilter('all');
      setScreen('games');

      // Sequential single request: load newest month first
      const firstMonth = archiveList[0]!;
      const monthGames = await fetchArchiveMonth(firstMonth, clean);
      setGames(monthGames);
      setNextArchiveIndex(1);

      // Refresh cache badges
      listCachedGameIds().then(setCachedIds).catch(() => {});
    } catch (err) {
      if (err instanceof ChessComApiError) {
        setApiError(err.message);
        setApiErrorKind(err.kind);
      } else {
        setApiError('Something went wrong while fetching games.');
        setApiErrorKind('network');
      }
    } finally {
      setIsLoadingInitial(false);
    }
  }, []);

  const loadOlderGames = useCallback(async () => {
    if (isLoadingMore || nextArchiveIndex >= archives.length) return;
    const url = archives[nextArchiveIndex];
    if (!url) return;

    setIsLoadingMore(true);
    setApiError(null);
    setApiErrorKind(null);
    try {
      const monthGames = await fetchArchiveMonth(url, username);
      setGames((prev) => {
        const seen = new Set(prev.map((g) => g.id));
        const unique = monthGames.filter((g) => !seen.has(g.id));
        return [...prev, ...unique];
      });
      setNextArchiveIndex((idx) => idx + 1);
    } catch (err) {
      if (err instanceof ChessComApiError) {
        setApiError(err.message);
        setApiErrorKind(err.kind);
      } else {
        setApiError('Could not load older games.');
        setApiErrorKind('network');
      }
    } finally {
      setIsLoadingMore(false);
    }
  }, [archives, isLoadingMore, nextArchiveIndex, username]);

  const handleSelectGame = useCallback(
    async (game: GameSummaryItem) => {
      stopRunningAnalysis();
      setAnalysisError(null);
      setSelectedGame(game);
      setCurrentPly(0);

      let parsed: ParsedGame;
      try {
        parsed = parsePgnGame(game.pgn);
      } catch {
        setApiError('Could not parse this game PGN.');
        return;
      }
      setParsedGame(parsed);

      // Check IndexedDB cache for current depth first
      const cached = await getCachedAnalysis(game.id, depth);
      if (cached) {
        setAnalysis(cached);
        setScreen('summary');
      } else {
        setAnalysis(null);
        setScreen('review');
      }
    },
    [depth, stopRunningAnalysis],
  );

  const runAnalysis = useCallback(
    async (overrideDepth?: number) => {
      if (!selectedGame || !parsedGame) return;
      const targetDepth = overrideDepth ?? depth;
      if (overrideDepth !== undefined) {
        setDepth(overrideDepth);
      }

      stopRunningAnalysis();
      setAnalysisError(null);

      // Check IndexedDB cache first
      const cached = await getCachedAnalysis(selectedGame.id, targetDepth);
      if (cached) {
        setAnalysis(cached);
        setScreen('summary');
        return;
      }

      setIsAnalyzing(true);
      setProgress({
        current: 0,
        total: parsedGame.fens.length,
        currentDepth: 0,
        targetDepth,
        fen: parsedGame.initialFen,
      });

      const engine = new StockfishAnalyzer();
      analyzerRef.current = engine;

      try {
        const positionEvals = await engine.analyzePositions(
          parsedGame.fens,
          targetDepth,
          (p) => setProgress(p),
        );

        const result = buildGameAnalysis(
          selectedGame,
          parsedGame,
          positionEvals,
          targetDepth,
          engine.version,
        );

        await saveCachedAnalysis(result);
        setCachedIds((prev) => {
          const next = new Set(prev);
          next.add(selectedGame.id);
          return next;
        });

        setAnalysis(result);
        setIsAnalyzing(false);
        setProgress(null);
        setScreen('summary');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          // User cancelled cleanly
          return;
        }
        setIsAnalyzing(false);
        setProgress(null);
        setAnalysisError(
          err instanceof Error ? err.message : 'Stockfish analysis failed. Please try again.',
        );
      } finally {
        if (analyzerRef.current === engine) {
          engine.dispose();
          analyzerRef.current = null;
        }
      }
    },
    [depth, parsedGame, selectedGame, stopRunningAnalysis],
  );

  const myMistakes = useMemo(() => {
    if (!analysis || !selectedGame) return [];
    const practiceSet = new Set(ANALYSIS_CONFIG.special.practiceLabels);
    return analysis.moves.filter(
      (m) => m.color === selectedGame.myColor && practiceSet.has(m.label) && Boolean(m.bestMoveUci),
    );
  }, [analysis, selectedGame]);

  if (screen === 'home') {
    return (
      <HomeScreen
        initialUsername={username}
        onSubmitUsername={loadUsernameGames}
        errorMessage={apiError}
        isLoading={isLoadingInitial}
      />
    );
  }

  if (screen === 'games') {
    return (
      <GameListScreen
        username={username}
        games={games}
        cachedIds={cachedIds}
        selectedFilter={selectedFilter}
        onFilterChange={setSelectedFilter}
        hasMoreArchives={nextArchiveIndex < archives.length}
        nextArchiveUrl={archives[nextArchiveIndex]}
        isLoadingInitial={isLoadingInitial}
        isLoadingMore={isLoadingMore}
        errorMessage={apiError}
        errorKind={apiErrorKind}
        onLoadMore={loadOlderGames}
        onRetry={() => {
          if (games.length === 0) {
            loadUsernameGames(username);
          } else {
            loadOlderGames();
          }
        }}
        onSelectGame={handleSelectGame}
        onChangeUser={() => {
          stopRunningAnalysis();
          setApiError(null);
          setScreen('home');
        }}
      />
    );
  }

  if (screen === 'summary' && selectedGame && analysis) {
    return (
      <SummaryScreen
        game={selectedGame}
        analysis={analysis}
        mistakeCount={myMistakes.length}
        onStartReview={() => {
          setCurrentPly(0);
          setScreen('review');
        }}
        onStartPractice={() => setScreen('practice')}
        onBackToGames={() => {
          stopRunningAnalysis();
          setScreen('games');
        }}
        onReanalyze={(newDepth) => {
          setScreen('review');
          runAnalysis(newDepth);
        }}
        isAnalyzing={isAnalyzing}
      />
    );
  }

  if (screen === 'practice' && selectedGame && analysis) {
    return (
      <PracticeScreen
        game={selectedGame}
        mistakes={myMistakes}
        onExit={() => setScreen('review')}
        onShowSummary={() => setScreen('summary')}
      />
    );
  }

  if (screen === 'review' && selectedGame && parsedGame) {
    return (
      <ReviewScreen
        game={selectedGame}
        parsed={parsedGame}
        analysis={analysis}
        currentPly={currentPly}
        onSelectPly={setCurrentPly}
        depth={depth}
        onDepthChange={setDepth}
        isAnalyzing={isAnalyzing}
        progress={progress}
        analysisError={analysisError}
        onStartAnalysis={() => runAnalysis()}
        onCancelAnalysis={stopRunningAnalysis}
        onShowSummary={() => setScreen('summary')}
        onStartPractice={() => setScreen('practice')}
        onBackToGames={() => {
          stopRunningAnalysis();
          setScreen('games');
        }}
        mistakeCount={myMistakes.length}
      />
    );
  }

  return null;
}

export default App;
