import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { reportError, safeError } from './errors';
import { pushFrom } from './push';
import { sendReminders } from './reminders';

/** Entry point for Vercel's schedule (D-615): sends the reminders of this hour. */
export default async function handler(_req: IncomingMessage, res: ServerResponse) {
  try {
    const config = loadConfig();
    const database = await createDb(config.DATABASE_URL);
    try {
      const push = pushFrom(config.ALLOWED_ORIGINS[0]!, config.PROXY_SECRET);
      console.log(`Reminders sent: ${await sendReminders(database.db, push)}`);
    } finally {
      await database.close();
    }
    res.writeHead(204).end();
  } catch (err) {
    console.error('Reminders failed', safeError(err));
    await reportError(err, 'The hourly reminders');
    res.writeHead(500).end();
  }
}
