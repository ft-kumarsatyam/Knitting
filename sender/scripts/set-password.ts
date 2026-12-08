// `npm run set-password`: sets the owner login and password for the approval page.
// `npm run providers:set-password`: the same for Integrations & Providers.
// Runs as the database administrator (the service's own role cannot change it).
// The password is read without echo and never printed or logged.
import { createInterface } from 'node:readline';

import { hashPassword, MIN_PASSWORD_LENGTH } from '../src/auth/password.ts';
import { connectAdmin, loadAdminSettings } from '../src/db/admin.ts';
import { APP_DATABASE } from '../src/db/paths.ts';
import { PROVIDERS_DATABASE } from '../src/providers/paths.ts';

const ask = (question: string, hidden: boolean): Promise<string> =>
  new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });

    if (hidden && process.stdin.isTTY) {
      const write = (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput;
      (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = (text: string) => {
        if (text.startsWith(question)) write.call(rl, question);
      };
    }

    rl.question(question, (answer) => {
      rl.close();
      if (hidden && process.stdin.isTTY) process.stdout.write('\n');
      resolve(answer);
    });
  });

const providers = process.argv.includes('--providers');
const schema = providers ? 'providers' : 'sender';

const main = async (): Promise<void> => {
  const login = ((await ask('Owner login name [owner]: ', false)).trim() || 'owner');

  if (!/^[A-Za-z0-9._-]{3,64}$/.test(login)) throw new Error('Use 3 to 64 letters, digits, dots, dashes or underscores.');

  const password = await ask(`New password (at least ${MIN_PASSWORD_LENGTH} characters): `, true);
  const repeat = await ask('Repeat the password: ', true);

  if (password !== repeat) throw new Error('The passwords did not match. Nothing was changed.');

  const hash = await hashPassword(password);
  const admin = await connectAdmin(loadAdminSettings(), providers ? PROVIDERS_DATABASE : APP_DATABASE);

  try {
    await admin.query('BEGIN');
    await admin.query(
      `INSERT INTO ${schema}.owner_account (id, login, password_hash, updated_at) VALUES (1, $1, $2, now())
       ON CONFLICT (id) DO UPDATE SET login = $1, password_hash = $2, updated_at = now()`,
      [login, hash],
    );
    // A new password signs out every existing session.
    await admin.query(`DELETE FROM ${schema}.session`);
    await admin.query(`INSERT INTO ${schema}.audit_event (actor, action, details) VALUES ('owner', 'owner.password_set', $1)`, [
      JSON.stringify({ by: login }),
    ]);
    await admin.query('COMMIT');
  } catch (error) {
    await admin.query('ROLLBACK');
    throw error;
  } finally {
    await admin.end();
  }

  console.log(`Password set for "${login}". Existing sessions were signed out. Start it with ${providers ? 'npm run providers' : 'npm start'}.`);
};

main().catch((error: Error) => {
  console.error(`set-password failed: ${error.message}`);
  process.exit(1);
});
