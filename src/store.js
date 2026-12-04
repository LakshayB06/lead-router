// Append-only JSON Lines store. One line per lead: easy to grep, easy to load
// into a spreadsheet, and nothing to install.

import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export class LeadStore {
  constructor(path) {
    this.path = path;
    this.leads = [];
  }

  async load() {
    try {
      const text = await readFile(this.path, 'utf8');
      this.leads = text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      this.leads = [];
    }
    return this;
  }

  async add(lead) {
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(lead)}\n`);
    this.leads.push(lead);
    return lead;
  }

  stats() {
    const by = (key) =>
      this.leads.reduce((acc, l) => ((acc[l[key]] = (acc[l[key]] || 0) + 1), acc), {});
    return { total: this.leads.length, byPriority: by('priority'), byRep: by('assignedTo'), bySource: by('source') };
  }
}
