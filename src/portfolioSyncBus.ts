export const PORTFOLIO_SYNC_CHANNEL = 'vante_portfolio_sync';
export const PORTFOLIO_SYNC_STORAGE_KEY = 'vante_portfolio_sync_ts';

export function notifyPortfolioUpdated(updatedAt?: string): void {
  const stamp = `${updatedAt || ''}:${Date.now()}`;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(PORTFOLIO_SYNC_CHANNEL);
      ch.postMessage({type: 'portfolio-updated', updatedAt: stamp});
      ch.close();
    }
  } catch {}
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PORTFOLIO_SYNC_STORAGE_KEY, stamp);
    }
  } catch {}
}

export function subscribePortfolioUpdates(onUpdate: () => void): () => void {
  let channel: BroadcastChannel | null = null;
  let lastSeenStamp = '';
  try {
    if (typeof localStorage !== 'undefined') {
      lastSeenStamp = localStorage.getItem(PORTFOLIO_SYNC_STORAGE_KEY) || '';
    }
  } catch {}

  const trigger = () => {
    try {
      if (typeof localStorage !== 'undefined') {
        lastSeenStamp = localStorage.getItem(PORTFOLIO_SYNC_STORAGE_KEY) || '';
      }
    } catch {}
    onUpdate();
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(PORTFOLIO_SYNC_CHANNEL);
      channel.onmessage = evt => {
        if (evt?.data?.type === 'portfolio-updated') {
          trigger();
        }
      };
    }
  } catch {}

  const onStorage = (e: StorageEvent) => {
    if (e.key === PORTFOLIO_SYNC_STORAGE_KEY && e.newValue && e.newValue !== lastSeenStamp) {
      trigger();
    }
  };

  const onVisibilityOrFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      if (typeof localStorage !== 'undefined') {
        const current = localStorage.getItem(PORTFOLIO_SYNC_STORAGE_KEY) || '';
        if (current && current !== lastSeenStamp) {
          trigger();
        }
      }
    } catch {}
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onVisibilityOrFocus);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
  }

  return () => {
    try {
      channel?.close();
    } catch {}
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onVisibilityOrFocus);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    }
  };
}
