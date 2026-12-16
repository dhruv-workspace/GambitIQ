import { useState, type FormEvent } from 'react';
import { ArrowRight, Cpu, ShieldCheck, Sparkles, Target } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface HomeScreenProps {
  initialUsername: string;
  onSubmitUsername: (username: string) => void;
  errorMessage?: string | null;
  isLoading?: boolean;
}

export function HomeScreen({
  initialUsername,
  onSubmitUsername,
  errorMessage,
  isLoading = false,
}: HomeScreenProps) {
  const [username, setUsername] = useState(initialUsername);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    onSubmitUsername(username.trim());
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-4xl flex-col justify-between px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex items-center justify-between">
        <BrandLogo size="md" />
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900/80 px-3 py-1 text-xs font-medium text-slate-400">
          <Cpu className="h-3.5 w-3.5 text-sky-400" />
          Runs in your browser
        </span>
      </header>

      <main className="my-12 flex flex-col items-center text-center sm:my-16">
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-sky-500/25 bg-sky-500/10 px-3.5 py-1 text-xs font-semibold text-sky-300">
          <Sparkles className="h-3.5 w-3.5" />
          Stockfish 19 WASM · No account needed
        </div>

        <h1 className="max-w-2xl text-4xl font-extrabold tracking-tight text-white sm:text-5xl md:text-6xl">
          Learn from every move you <span className="text-sky-400">played</span>
        </h1>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-400 sm:text-lg">
          Enter your Chess.com username, pick a standard game, and get a private, full-depth
          Stockfish review with accuracy scores, plain-English explanations, and mistake practice.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mt-8 w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-2 shadow-2xl shadow-slate-950/60 backdrop-blur"
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="username-input" className="sr-only">
              Chess.com username
            </label>
            <input
              id="username-input"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="e.g. hikaru or your username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={isLoading}
              className="w-full flex-1 rounded-xl border border-transparent bg-slate-950/80 px-4 py-3 text-base text-slate-100 placeholder-slate-500 outline-none transition focus:border-sky-500/60 focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isLoading || !username.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-950/30 border-t-slate-950" />
              ) : (
                <>
                  <span>Find games</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
          {errorMessage && (
            <p className="mt-2 px-2 pb-1 text-left text-xs font-medium text-rose-400" role="alert">
              {errorMessage}
            </p>
          )}
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
          <span>Try:</span>
          {['MagnusCarlsen', 'Hikaru', 'GothamChess'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setUsername(sample);
                onSubmitUsername(sample);
              }}
              className="rounded-full border border-slate-800 bg-slate-900/60 px-2.5 py-1 font-medium text-slate-300 transition hover:border-slate-700 hover:bg-slate-800 hover:text-white"
            >
              {sample}
            </button>
          ))}
        </div>

        <section className="mt-14 grid w-full grid-cols-1 gap-4 text-left sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4">
            <Cpu className="mb-2.5 h-5 w-5 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">Private local engine</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Analysis runs locally in a Web Worker using lite Stockfish WASM. Finished games are
              cached in IndexedDB.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4">
            <ShieldCheck className="mb-2.5 h-5 w-5 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">Verifiable feedback</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Every mistake gets one clear label and a short reason only when verified—hung pieces,
              missed captures, forks, or mates.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4">
            <Target className="mb-2.5 h-5 w-5 text-orange-400" />
            <h2 className="text-sm font-semibold text-slate-100">Practice your mistakes</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Jump straight into the positions where you slipped and find the stronger move with
              optional hints and reveals.
            </p>
          </div>
        </section>
      </main>

      <footer className="text-center text-xs text-slate-500">
        GambitIQ is an independent learning tool and is not affiliated with Chess.com.
      </footer>
    </div>
  );
}
