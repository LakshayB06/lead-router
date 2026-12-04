// Entry point: `npm start` (PORT, DATA_FILE and NOTIFY_URL are optional env vars).

import { readFile } from 'node:fs/promises';
import { createApp } from './server.js';
import { LeadStore } from './store.js';

const config = JSON.parse(await readFile(new URL('../config/config.json', import.meta.url), 'utf8'));
const store = await new LeadStore(process.env.DATA_FILE || 'data/leads.jsonl').load();

// Optional: POST every new lead to a webhook (Slack, n8n, Zapier...).
const notify = process.env.NOTIFY_URL
  ? (lead) =>
      fetch(process.env.NOTIFY_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text: `${lead.priority.toUpperCase()} lead (${lead.score}) for ${lead.assignedName}: ${lead.name || 'unknown'} ${lead.phone || lead.email} – ${lead.project || 'no project'}`,
          lead,
        }),
      })
  : undefined;

const port = Number(process.env.PORT) || 3000;
createApp({ config, store, notify }).listen(port, () => {
  console.log(`lead-router listening on http://localhost:${port} (${store.leads.length} leads loaded)`);
});
