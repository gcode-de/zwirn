// podman exec -it stilkompass node src/server/add-user.ts <name>
// Creates an account, or gives an existing one a new one-time password.
import { randomBytes } from 'node:crypto';
import { createUser, hashPassword } from './auth.ts';
import { config } from './config.ts';
import { Db } from './db.ts';

const name = process.argv[2]?.trim();
if (!name || name.length > 40) {
  console.error('Aufruf: node src/server/add-user.ts <name>');
  process.exit(1);
}
const db = new Db(config.dataDir);
const password = randomBytes(9).toString('base64url');
const old = db.get<{ id: string }>('SELECT id FROM users WHERE name = ?', name);
if (old) {
  db.run('UPDATE users SET password = ?, must_change = 1 WHERE id = ?', await hashPassword(password), old.id);
  db.run('DELETE FROM sessions WHERE user_id = ?', old.id);
} else {
  await createUser(db, name, password, true);
}
console.log(`${old ? 'Neues' : 'Konto angelegt.'} Einmalpasswort für "${name}": ${password}`);
