import { MAIL_SENDER, MAILPIT_URL } from './stack.js';

/** The database is wiped at the start of the next run; the shared inbox is tidied here. */
export default async function globalTeardown() {
  const query = encodeURIComponent(`from:${MAIL_SENDER}`);
  await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`, { method: 'DELETE' }).catch(
    () => undefined,
  );
}
