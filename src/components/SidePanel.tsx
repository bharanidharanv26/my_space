import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Image, LoaderCircle, Minus, Plus, Power, RefreshCw, X } from 'lucide-react';
import { dateKey, dateLabel, monthCells } from '../utils/dates';
import { run, useSpace } from '../store/useSpace';

function Clock() {
  const clock24 = useSpace(state => state.settings.clock24);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: !clock24 }).format(now);
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const weekday = now.toLocaleDateString(undefined, { weekday: 'long' });
  const date = now.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

  return (
    <section className="clock-block" aria-label="Current time and date">
      <div className="clock-weekday">{weekday}</div>
      <div className="clock-time">
        <span data-testid="clock-time">{time}</span>
        <span className="clock-seconds" data-testid="clock-seconds">{seconds}</span>
      </div>
      <div className="clock-date">{date}</div>
    </section>
  );
}

function Calendar() {
  const [month, setMonth] = useState(() => new Date());
  const today = dateKey();
  const monthLabel = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <section className="calendar-block" aria-label="Calendar">
      <div className="calendar-header">
        <h2 data-testid="calendar-month">{monthLabel}</h2>
        <div className="calendar-buttons">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={16} /></button>
          <button type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={16} /></button>
        </div>
      </div>
      <div className="calendar-grid" role="grid" aria-label={monthLabel}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <span className="calendar-weekday" role="columnheader" key={`${day}-${index}`}>{day}</span>)}
        {monthCells(month).map(day => {
          const key = dateKey(day);
          return (
            <span
              key={key}
              role="gridcell"
              aria-label={day.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
              aria-current={key === today ? 'date' : undefined}
              className={`calendar-day ${day.getMonth() !== month.getMonth() ? 'outside' : ''} ${key === today ? 'today' : ''}`}
            >
              {day.getDate()}
            </span>
          );
        })}
      </div>
    </section>
  );
}

function TodoList() {
  const tasks = useSpace(state => state.tasks);
  const addTask = useSpace(state => state.addTask);
  const toggleTask = useSpace(state => state.toggleTask);
  const removeTask = useSpace(state => state.removeTask);
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const active = tasks.filter(task => !task.completed);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || adding) return;
    setAdding(true);
    try {
      await addTask(title);
      setTitle('');
    } catch (error) {
      useSpace.getState().fail(error);
    } finally {
      setAdding(false);
    }
  }

  return (
    <section className="todo-block" aria-label="To do">
      <div className="todo-header">
        <h2>To do</h2>
        <span>{active.length ? `${active.length} left` : 'All clear'}</span>
      </div>
      <form className="todo-form" onSubmit={event => void submit(event)}>
        <input aria-label="Add a task" placeholder="Add something to do..." maxLength={250} value={title} onChange={event => setTitle(event.target.value)} />
        <button type="submit" aria-label="Add task" disabled={!title.trim() || adding}>{adding ? <LoaderCircle className="spin" size={16} /> : <Plus size={17} />}</button>
      </form>
      <div className="todo-list" role="list">
        {active.length ? active.map(task => (
          <div className="todo-row" role="listitem" key={task.id}>
            <button type="button" className="todo-check" aria-label={`Complete ${task.title}`} aria-pressed={false} onClick={() => run(() => toggleTask(task))}><Check size={12} /></button>
            <div className="todo-text">
              <span>{task.title}</span>
              {task.due_date && <small>{dateLabel(task.due_date)}</small>}
            </div>
            <button type="button" className="todo-delete" aria-label={`Delete ${task.title}`} onClick={() => run(() => removeTask(task.id))}><X size={14} /></button>
          </div>
        )) : <p className="todo-empty">Nothing on your list.</p>}
      </div>
    </section>
  );
}

export function SidePanel({ refreshing, changingWallpaper, onRefresh, onWallpaper }: { refreshing: boolean; changingWallpaper: boolean; onRefresh(): void; onWallpaper(): void }) {
  return (
    <aside className="side-panel" aria-label="Time, calendar and to do">
      <Clock />
      <Calendar />
      <TodoList />
      <div className="side-actions">
        <button type="button" className="wallpaper-action" onClick={onWallpaper} disabled={changingWallpaper}>
          {changingWallpaper ? <LoaderCircle className="spin" size={15} /> : <Image size={15} />}
          <span>{changingWallpaper ? 'Applying...' : 'Change wallpaper'}</span>
        </button>
        <button type="button" className="side-icon" aria-label="Apply wallpaper now" title="Apply wallpaper now" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw className={refreshing ? 'spin' : ''} size={15} />
        </button>
        <button type="button" className="side-icon" aria-label="Hide My Space" title="Hide My Space" onClick={() => run(() => window.space.window('hide'))}>
          <Minus size={16} />
        </button>
        <button type="button" className="side-icon" aria-label="Exit My Space" title="Exit My Space" onClick={() => run(() => window.space.window('quit'))}>
          <Power size={15} />
        </button>
      </div>
    </aside>
  );
}
