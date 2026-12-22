import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';

/** So many crashes within this time mean that starting again doesn't help. */
const MAX_CRASHES = 5;
const CRASH_WINDOW_MS = 10 * 60_000;
const PATIENCE_MS = 10_000;

export interface SupervisedOptions {
  /** A Node program that ends by itself when its channel to this process closes. */
  script: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** File descriptor for everything it prints. */
  output: number;
  /** Before it is started again after a crash. */
  pauseMs?: number;
  onNote: (text: string) => void;
  /** It crashed too often and stays down. */
  onGiveUp: () => void;
}

export interface Supervised {
  stop: () => Promise<void>;
}

/** Keeps a program running: a crash ends the rounds in progress, not the evening. */
export function keepRunning(options: SupervisedOptions): Supervised {
  const { script, cwd, env, output, pauseMs = 1000, onNote, onGiveUp } = options;
  let crashes: number[] = [];
  let child: ChildProcess | undefined;
  let pause: NodeJS.Timeout | undefined;
  let stopping = false;

  function launch() {
    child = fork(script, [], {
      ...{ cwd, env, execArgv: [] },
      stdio: ['ignore', output, output, 'ipc'],
    });
    child.once('error', (error) => onNote(String(error)));
    child.once('exit', (code, signal) => {
      child = undefined;
      if (stopping) return;
      const now = Date.now();
      crashes = [...crashes.filter((time) => time > now - CRASH_WINDOW_MS), now];
      if (crashes.length > MAX_CRASHES) {
        stopping = true;
        onGiveUp();
        return;
      }
      onNote(`crashed (${signal ?? `code ${code}`}), starting it again`);
      pause = setTimeout(launch, pauseMs);
    });
  }
  launch();

  return {
    stop: async () => {
      stopping = true;
      clearTimeout(pause);
      if (!child) return;
      const gone = once(child, 'exit');
      const force = setTimeout(() => child?.kill('SIGKILL'), PATIENCE_MS);
      if (child.connected) child.disconnect();
      await gone;
      clearTimeout(force);
    },
  };
}
