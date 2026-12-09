import { useEffect, useState } from 'react';
import type { CodeIndexSummary } from '@shared/codebase';
import type { CodeExplore, CodeGenerationSummary, CodeIndexPolicy, CodeMode } from '@shared/code-intelligence';
import { bridge } from '@/lib/bridge';

export function hasGeneration(index: CodeIndexSummary): index is CodeGenerationSummary {
  return 'generation' in index;
}

export function indexIdentity(index: CodeIndexSummary) {
  return hasGeneration(index) ? index.generation : index.commit;
}

type Load<T> = () => Promise<T>;

export function useGraphRequest<T>(load: Load<T> | undefined, delay = 0, onError?: () => void) {
  const [result, setResult] = useState<{ load: Load<T>; value?: T; error?: string }>();
  useEffect(() => {
    if (!load) return;
    let live = true;
    const timer = setTimeout(() => {
      load().then(value => {
        if (live) setResult({ load, value });
      }).catch((error: Error) => {
        if (!live) return;
        setResult({ load, error: error.message });
        onError?.();
      });
    }, delay);
    return () => { live = false; clearTimeout(timer); };
  }, [load, delay, onError]);
  return result?.load === load ? result : undefined;
}

export const codebase = {
  status: (sessionId: string, mode: CodeMode) => bridge.call('codebase.status', { sessionId, mode }),
  build: (sessionId: string, mode: CodeMode) => bridge.call('codebase.build', { sessionId, mode }, 150_000),
  configure: (sessionId: string, policy: CodeIndexPolicy) => bridge.call('codebase.configure', { sessionId, policy }),
  cancel: (sessionId: string) => bridge.call('codebase.cancel', { sessionId }),
  clear: (sessionId: string, mode: CodeMode) => bridge.call('codebase.clear', { sessionId, mode, confirm: true }),
  search: (sessionId: string, mode: CodeMode, query: string, limit: number) => bridge.call('codebase.search', { sessionId, mode, query, limit }),
  file: (sessionId: string, mode: CodeMode, path: string) => bridge.call('codebase.file', { sessionId, mode, path }),
  inspect: (sessionId: string, mode: CodeMode, path: string) => bridge.call('codebase.inspect', { sessionId, mode, path }),
  symbol: (sessionId: string, mode: CodeMode, id: string) => bridge.call('codebase.symbol', { sessionId, mode, id }),
  impact: (sessionId: string, mode: CodeMode, options: CodeExplore) => bridge.call('codebase.impact', { sessionId, mode, options }),
  history: (sessionId: string, path: string, limit: number) => bridge.call('codebase.history', { sessionId, path, limit }),
  contextDelivery: (sessionId: string) => bridge.call('codebase.contextDelivery', { sessionId }),
  memory: (sessionId: string, id: string) => bridge.call('intelligence.detail', { sessionId, id }),
  freshness: (sessionId: string, id: string) => bridge.call('intelligence.freshness', { sessionId, id }),
};
