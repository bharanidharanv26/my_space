import { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { Check } from 'lucide-react';
import type { WallpaperData } from '../shared/wallpaper';
import { dateKey, dateLabel, monthCells } from './utils/dates';
import './styles/app.css';
import './styles/wallpaper.css';

declare global {
  interface Window { __wallpaperReady?: boolean }
}

function readData(): WallpaperData | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('data');
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<WallpaperData>;
    if (typeof value.now !== 'string' || typeof value.wallpaperUrl !== 'string' || !Array.isArray(value.tasks)) return null;
    return {
      now: value.now,
      width: typeof value.width === 'number' ? value.width : window.innerWidth,
      height: typeof value.height === 'number' ? value.height : window.innerHeight,
      wallpaperUrl: value.wallpaperUrl,
      accent: typeof value.accent === 'string' ? value.accent : '#c7e3c7',
      clock24: value.clock24 === true,
      tasks: value.tasks.filter(task => task && typeof task.title === 'string').map(task => ({ title: task.title, due_date: typeof task.due_date === 'string' ? task.due_date : null })),
    };
  } catch {
    return null;
  }
}

function Wallpaper({ data }: { data: WallpaperData }) {
  const [imageReady, setImageReady] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const now = new Date(data.now);
  const validNow = Number.isNaN(now.getTime()) ? new Date() : now;
  const today = dateKey(validNow);
  const month = new Date(validNow.getFullYear(), validNow.getMonth(), 1);
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hourCycle: data.clock24 ? 'h23' : 'h12' }).format(validNow);
  const weekday = validNow.toLocaleDateString(undefined, { weekday: 'long' });
  const date = validNow.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  const monthLabel = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const slots = Math.max(2, Math.min(9, Math.floor((data.height - 560) / 48)));
  const visible = data.tasks.slice(0, slots);
  const remaining = data.tasks.length - visible.length;

  useEffect(() => {
    void document.fonts.ready.then(() => setFontsReady(true));
  }, []);

  useEffect(() => {
    if (!imageReady || !fontsReady) return;
    const frame = window.requestAnimationFrame(() => { window.__wallpaperReady = true; });
    return () => window.cancelAnimationFrame(frame);
  }, [imageReady, fontsReady]);

  return (
    <main className="wallpaper-stage" style={{ '--accent': data.accent } as React.CSSProperties}>
      <img className="wallpaper-image" src={data.wallpaperUrl} alt="" draggable={false} onLoad={() => setImageReady(true)} onError={() => setImageReady(true)} />
      <div className="wallpaper-shade" />
      <aside className="side-panel wallpaper-panel" aria-label="Time, calendar and to do">
        <section className="clock-block">
          <div className="clock-weekday">{weekday}</div>
          <div className="clock-time"><span>{time}</span></div>
          <div className="clock-date">{date}</div>
        </section>
        <section className="calendar-block">
          <div className="calendar-header"><h2>{monthLabel}</h2></div>
          <div className="calendar-grid">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <span className="calendar-weekday" key={`${day}-${index}`}>{day}</span>)}
            {monthCells(month).map(day => {
              const key = dateKey(day);
              return <span key={key} className={`calendar-day ${day.getMonth() !== month.getMonth() ? 'outside' : ''} ${key === today ? 'today' : ''}`}>{day.getDate()}</span>;
            })}
          </div>
        </section>
        <section className="todo-block">
          <div className="todo-header">
            <h2>To do</h2>
            <span>{data.tasks.length ? `${data.tasks.length} left` : 'All clear'}</span>
          </div>
          <div className="wallpaper-tasks">
            {visible.length ? visible.map((task, index) => (
              <div className="wallpaper-task" key={`${task.title}-${index}`}>
                <span className="wallpaper-task-check"><Check size={11} /></span>
                <span className="wallpaper-task-text">
                  {task.title}
                  {task.due_date && <small>{dateLabel(task.due_date)}</small>}
                </span>
              </div>
            )) : <p className="todo-empty">Nothing on your list.</p>}
            {remaining > 0 && <p className="wallpaper-more">+{remaining} more in My Space</p>}
          </div>
        </section>
      </aside>
    </main>
  );
}

const data = readData();
if (!data) window.requestAnimationFrame(() => { window.__wallpaperReady = true; });
ReactDOM.createRoot(document.getElementById('root')!).render(
  data ? <Wallpaper data={data} /> : <div className="wallpaper-stage"><div className="wallpaper-shade" /></div>,
);
