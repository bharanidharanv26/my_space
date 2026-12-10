// better-sqlite3 13 ships ABI-stable Node-API binaries. Rebuilding it with
// electron-rebuild is unnecessary and would require Visual Studio Build Tools.
const Database = require('better-sqlite3');
const db = new Database(':memory:');
console.log('SQLite native binary:', db.prepare('select sqlite_version() as version').get().version);
db.close();
