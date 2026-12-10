import { useEffect, useState, type CSSProperties } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, Mountain, X } from 'lucide-react';
import { SidePanel } from './components/SidePanel';
import { useSpace } from './store/useSpace';

export default function App() {
  const loaded = useSpace(state => state.loaded);
  const settings = useSpace(state => state.settings);
  const error = useSpace(state => state.error);
  const message = useSpace(state => state.message);
  const [changingWallpaper, setChangingWallpaper] = useState(false);
  const [refreshingWallpaper, setRefreshingWallpaper] = useState(false);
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
        useSpace.getState().report('Windows desktop and lock screen updated.');
      } else if (result.desktop.ok) {
        useSpace.getState().report('Your Windows desktop now shows this image with the clock, calendar and to-dos. Windows could not change the lock screen automatically; set it in Settings > Personalization > Lock screen.');
      } else {
        useSpace.getState().report('The image was saved, but Windows could not update the desktop wallpaper. Open Settings > Personalization > Background > Picture.');
      }
    } catch (failure) {
      useSpace.getState().fail(failure);
    } finally {
      setChangingWallpaper(false);
    }
  }

  async function refreshWallpaper() {
    if (refreshingWallpaper) return;
    setRefreshingWallpaper(true);
    try {
      const result = await window.space.refreshWallpaper();
      if (result.ok) useSpace.getState().report(result.message);
      else useSpace.getState().fail(result.message);
    } catch (failure) {
      useSpace.getState().fail(failure);
    } finally {
      setRefreshingWallpaper(false);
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
        ) : <p><LoaderCircle className="spin" size={15} /> Preparing your wallpaper...</p>}
      </div>
    );
  }

  return (
    <div className="editor-shell" style={{ '--accent': settings.accent } as CSSProperties}>
      <SidePanel refreshing={refreshingWallpaper} changingWallpaper={changingWallpaper} onRefresh={() => void refreshWallpaper()} onWallpaper={() => void changeWallpaper()} />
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
