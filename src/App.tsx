import { useEffect, useState, type CSSProperties } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, Mountain, X } from 'lucide-react';
import { DesktopGrid, useDesktopItems } from './components/DesktopGrid';
import { SidePanel } from './components/SidePanel';
import { useSpace } from './store/useSpace';

export default function App() {
  const loaded = useSpace(state => state.loaded);
  const settings = useSpace(state => state.settings);
  const wallpapers = useSpace(state => state.wallpapers);
  const error = useSpace(state => state.error);
  const message = useSpace(state => state.message);
  const { items, loading, refreshing, refresh } = useDesktopItems();
  const [changingWallpaper, setChangingWallpaper] = useState(false);
  const current = wallpapers.find(wallpaper => wallpaper.id === settings.wallpaperId) || wallpapers[0];
  const notice = error || message;

  useEffect(() => { void useSpace.getState().reload(); }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => useSpace.getState().dismiss(), 9000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function changeWallpaper() {
    if (changingWallpaper) return;
    setChangingWallpaper(true);
    try {
      const result = await useSpace.getState().changeWallpaper();
      if (!result) return;
      if (result.desktop.ok && result.lockscreen.ok) {
        useSpace.getState().report('Wallpaper updated here, on your Windows desktop and lock screen.');
      } else if (result.desktop.ok) {
        useSpace.getState().report('Wallpaper updated here and on your Windows desktop. Windows could not change the lock screen automatically; set it in Settings > Personalization > Lock screen.');
      } else {
        useSpace.getState().report('Wallpaper updated here. Windows could not change the desktop wallpaper; use Settings > Personalization > Background.');
      }
    } catch (failure) {
      useSpace.getState().fail(failure);
    } finally {
      setChangingWallpaper(false);
    }
  }

  if (!loaded) {
    return (
      <div className="loading-screen">
        <Mountain size={38} strokeWidth={1.3} />
        <h1>My Space</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <div className="loading-actions">
              <button type="button" onClick={() => void useSpace.getState().reload()}>Try again</button>
              <button type="button" onClick={() => void window.space.window('quit')}>Exit</button>
            </div>
          </>
        ) : <p><LoaderCircle className="spin" size={15} /> Opening your desktop...</p>}
      </div>
    );
  }

  return (
    <div className="desktop-shell" style={{ '--accent': settings.accent } as CSSProperties}>
      <div className="wallpaper" data-testid="wallpaper" style={current ? { backgroundImage: `url("${current.url}")` } : undefined} />
      <div className="wallpaper-shade" />
      <DesktopGrid items={items} loading={loading} onRefresh={refresh} />
      <SidePanel refreshing={refreshing} changingWallpaper={changingWallpaper} onRefresh={refresh} onWallpaper={() => void changeWallpaper()} />
      {notice && (
        <div className={`notice ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}>
          {error ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => useSpace.getState().dismiss()}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}
