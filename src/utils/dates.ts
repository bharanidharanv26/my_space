import type { Task } from '../../shared/types';
export function dateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function dateLabel(value: string) {
  const today = dateKey();
  if (value === today) return 'Today';
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  if (value === dateKey(tomorrow)) return 'Tomorrow';
  return new Date(`${value}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
export function monthCells(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - (first.getDay() + 6) % 7);
  return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
}
export function filterTasks(tasks: Task[], filter: string, search: string, sort: string, today = dateKey()) {
  const ranks = { High: 0, Medium: 1, Low: 2 };
  return tasks.filter(t => {
    const matches = `${t.title} ${t.description}`.toLowerCase().includes(search.toLowerCase());
    if (!matches) return false;
    if (filter === 'Completed') return t.completed;
    if (filter === 'All') return true;
    if (t.completed) return false;
    if (filter === 'Today') return t.due_date === today;
    if (filter === 'Upcoming') return !!t.due_date && t.due_date > today;
    if (filter === 'Overdue') return !!t.due_date && t.due_date < today;
    return true;
  }).sort((a, b) => Number(a.completed) - Number(b.completed) || (sort === 'priority' ? ranks[a.priority] - ranks[b.priority] : (a.due_date || '9999').localeCompare(b.due_date || '9999')) || a.created_at.localeCompare(b.created_at));
}
