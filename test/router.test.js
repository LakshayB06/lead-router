import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { monthsFromTimeline, scoreLead } from '../src/score.js';
import { assignRep, localClock, onShift } from '../src/route.js';
import { createApp, normalisePhone, validate } from '../src/server.js';
import { LeadStore } from '../src/store.js';

const config = JSON.parse(await readFile(new URL('../config/config.json', import.meta.url), 'utf8'));
// Thursday 3 Dec 2026, 11:00 IST: Rohit, Sneha and Imran are all on shift.
const THU_11AM = new Date('2026-12-03T05:30:00Z');
// Sunday 6 Dec 2026, 21:00 IST: nobody is on shift.
const SUN_9PM = new Date('2026-12-06T15:30:00Z');

// --- scoring -----------------------------------------------------------------

test('a ready buyer with a fitting budget who wants a visit is hot', () => {
  const r = scoreLead(
    { phone: '+919876543210', email: 'a@b.com', source: 'website form', project: 'Skyline Aurora', budgetInr: 14_000_000, timeline: 'within 3 months', message: 'Can I see the site this weekend?' },
    config.projects,
  );
  assert.equal(r.priority, 'hot');
  assert.ok(r.reasons.includes('+20 wants a site visit'));
});

test('a browser with no budget fit is cold', () => {
  const r = scoreLead(
    { email: 'a@b.com', source: '99acres', project: 'Skyline Meadows', budgetInr: 6_000_000, timeline: 'not decided', message: 'just looking' },
    config.projects,
  );
  assert.equal(r.priority, 'cold');
});

test('score stays between 0 and 100', () => {
  const r = scoreLead({ message: 'just browsing, maybe later' }, config.projects);
  assert.ok(r.score >= 0 && r.score <= 100);
});

test('timeline parsing', () => {
  assert.equal(monthsFromTimeline('ASAP'), 0);
  assert.equal(monthsFromTimeline('in 6 months'), 6);
  assert.equal(monthsFromTimeline('2 years'), 24);
  assert.equal(monthsFromTimeline('next year'), 12);
  assert.equal(monthsFromTimeline(''), null);
});

// --- routing -----------------------------------------------------------------

test('local clock uses the configured time zone', () => {
  assert.deepEqual(localClock(THU_11AM, 'Asia/Kolkata'), { day: 4, time: '11:00' });
});

test('shift check', () => {
  const rohit = config.reps.find((r) => r.id === 'rohit');
  assert.equal(onShift(rohit, THU_11AM, 'Asia/Kolkata'), true);
  assert.equal(onShift(rohit, SUN_9PM, 'Asia/Kolkata'), false);
});

test('project coverage: farmland never goes to Rohit', () => {
  const picks = new Set();
  const history = [];
  for (let i = 0; i < 6; i++) {
    const { rep } = assignRep({ phone: `+9190000000${10 + i}`, project: 'Skyline Greens' }, history, config, THU_11AM);
    picks.add(rep.id);
    history.push({ id: String(i), assignedTo: rep.id, receivedAt: THU_11AM.toISOString(), phone: `+9190000000${10 + i}` });
  }
  assert.deepEqual([...picks].sort(), ['imran', 'sneha']);
});

test('round-robin spreads leads evenly', () => {
  const history = [];
  const counts = {};
  for (let i = 0; i < 6; i++) {
    const { rep } = assignRep({ email: `b${i}@x.com`, project: 'Skyline Aurora' }, history, config, THU_11AM);
    counts[rep.id] = (counts[rep.id] || 0) + 1;
    history.push({ id: String(i), assignedTo: rep.id, receivedAt: THU_11AM.toISOString(), email: `b${i}@x.com` });
  }
  assert.deepEqual(counts, { rohit: 3, sneha: 3 });
});

test('a repeat buyer goes back to the same rep', () => {
  const history = [{ id: 'L1', assignedTo: 'imran', receivedAt: '2026-11-30T10:00:00Z', phone: '+919988776655' }];
  const r = assignRep({ phone: '99887 76655', project: 'Skyline Aurora' }, history, config, THU_11AM);
  assert.equal(r.rep.id, 'imran');
  assert.equal(r.repeatOf, 'L1');
});

test('nobody on shift still assigns someone', () => {
  const r = assignRep({ email: 'late@x.com', project: 'Skyline Aurora' }, [], config, SUN_9PM);
  assert.ok(['rohit', 'sneha'].includes(r.rep.id));
  assert.match(r.reason, /nobody on shift/);
});

// --- validation ----------------------------------------------------------------

test('phone normalisation', () => {
  assert.equal(normalisePhone('98765 43210'), '+919876543210');
  assert.equal(normalisePhone('+91-98765-43210'), '+919876543210');
  assert.equal(normalisePhone('12345'), '');
});

test('validation needs a way to contact the buyer', () => {
  assert.deepEqual(validate({ name: 'X' }).errors, ['give at least a phone or an email']);
  assert.deepEqual(validate({ phone: '123' }).errors, ['phone must be an Indian mobile number', 'give at least a phone or an email']);
});

// --- HTTP ----------------------------------------------------------------------

test('POST /leads scores, assigns, stores and notifies', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lead-router-'));
  const store = await new LeadStore(join(dir, 'leads.jsonl')).load();
  const notified = [];
  const app = createApp({ config, store, notify: async (l) => notified.push(l), now: () => THU_11AM });
  await new Promise((r) => app.listen(0, r));
  const base = `http://localhost:${app.address().port}`;

  try {
    const res = await fetch(`${base}/leads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Arjun', phone: '9876543210', project: 'Skyline Aurora', budgetInr: 14000000, timeline: '3 months', message: 'site visit Saturday?' }),
    });
    assert.equal(res.status, 201);
    const lead = await res.json();
    assert.equal(lead.priority, 'hot');
    assert.equal(lead.phone, '+919876543210');
    assert.equal(notified.length, 1);

    const bad = await fetch(`${base}/leads`, { method: 'POST', body: '{nope' });
    assert.equal(bad.status, 400);

    const stats = await (await fetch(`${base}/stats`)).json();
    assert.equal(stats.total, 1);

    const saved = (await readFile(join(dir, 'leads.jsonl'), 'utf8')).trim().split('\n');
    assert.equal(saved.length, 1);
  } finally {
    app.close();
  }
});
