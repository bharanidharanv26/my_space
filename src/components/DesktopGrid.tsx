import { useCallback, useEffect, useRef, useState } from 'react';
import { AppWindow, Folder, LoaderCircle, RefreshCw } from 'lucide-react';
import type { DesktopItem } from '../../shared/types';
import { useSpace } from '../store/useSpace';

export function useDesktopItems() {
  const fail = useSpace(state => state.fail);
  const [items, setItems] = useState<DesktopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(0);

  const load = useCallback(async (showSpinner = false) => {
    const current = ++request.current;
    if (showSpinner) setRefreshing(true);
    try {
      const next = await window.space.desktopItems();
      if (current === request.current) setItems(next);
    } catch (error) {
      if (current === request.current) fail(error);
    } finally {
      if (current === request.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [fail]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [load]);

  return { items, loading, refreshing, refresh: () => void load(true) };
}

export function DesktopGrid({ items, loading, onRefresh }: { items: DesktopItem[]; loading: boolean; onRefresh(): void }) {
  const fail = useSpace(state => state.fail);

  async function open(item: DesktopItem) {
    try {
      await window.space.openDesktopItem(item.id);
      await window.space.window('minimize');
    } catch (error) {
      fail(error);
    }
  }

  return (
    <main className="desktop-area" aria-label="Desktop">
      <h1 className="visually-hidden">Desktop</h1>
      {loading ? (
        <div className="desktop-status" role="status"><LoaderCircle className="spin" size={19} /> Reading your desktop...</div>
      ) : items.length ? (
        <div className="desktop-grid">
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className="desktop-item"
              style={{ '--icon-index': index } as React.CSSProperties}
              title={`Open ${item.name}`}
              aria-label={`Open ${item.name}`}
              onClick={() => void open(item)}
            >
              <span className={`desktop-item-icon ${item.kind}`}>
                {item.icon ? <img src={item.icon} alt="" draggable={false} /> : item.kind === 'folder' ? <Folder size={38} strokeWidth={1.2} /> : <AppWindow size={34} strokeWidth={1.2} />}
              </span>
              <span className="desktop-item-name">{item.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="desktop-empty">
          <AppWindow size={26} strokeWidth={1.4} />
          <p>No desktop apps found.</p>
          <span>Add shortcuts to your Windows desktop, then refresh.</span>
          <button type="button" onClick={onRefresh}><RefreshCw size={14} /> Refresh</button>
        </div>
      )}
    </main>
  );
}
