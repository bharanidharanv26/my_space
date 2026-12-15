const { DatabaseSync } = require('node:sqlite');

function createDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      title TEXT NOT NULL,
      time TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS todos (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      position INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_date_idx ON events(date);
  `);

  function loadData() {
    const events = {};
    for (const row of db.prepare('SELECT id, date, title, time FROM events ORDER BY time').all()) {
      (events[row.date] ||= []).push({ id: row.id, title: row.title, time: row.time || '' });
    }
    const todos = db.prepare('SELECT id, text, done FROM todos ORDER BY position').all()
      .map(row => ({ id: row.id, text: row.text, done: !!row.done }));
    return { events, todos };
  }

  function saveData(data) {
    const events = data && typeof data.events === 'object' && data.events ? data.events : {};
    const todos = data && Array.isArray(data.todos) ? data.todos : [];
    const insertEvent = db.prepare('INSERT INTO events (id, date, title, time) VALUES (?, ?, ?, ?)');
    const insertTodo = db.prepare('INSERT INTO todos (id, text, done, position) VALUES (?, ?, ?, ?)');
    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM events; DELETE FROM todos;');
      for (const [date, list] of Object.entries(events)) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (!item || typeof item.title !== 'string') continue;
          insertEvent.run(String(item.id || ''), date, item.title, String(item.time || ''));
        }
      }
      todos.forEach((item, index) => {
        if (!item || typeof item.text !== 'string') return;
        insertTodo.run(String(item.id || ''), item.text, item.done ? 1 : 0, index);
      });
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return true;
  }

  return { file, loadData, saveData, close: () => db.close() };
}

module.exports = { createDatabase };
