// HTTP API (Node standard library only).
//   POST /leads   -> validate, score, assign, store, notify
//   GET  /leads   -> recent leads
//   GET  /stats   -> counts by priority, rep and source
//   GET  /health

import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { assignRep } from './route.js';
import { scoreLead } from './score.js';

const MAX_BODY = 64 * 1024;

export function normalisePhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d;
  return /^[6-9]\d{9}$/.test(ten) ? `+91${ten}` : '';
}

export function validate(body) {
  const errors = [];
  if (!body || typeof body !== 'object') return { errors: ['body must be a JSON object'] };
  const lead = {
    name: String(body.name || '').trim().slice(0, 120),
    email: String(body.email || '').trim().toLowerCase().slice(0, 200),
    phone: normalisePhone(body.phone),
    source: String(body.source || 'website form').trim(),
    project: String(body.project || '').trim(),
    budgetInr: Number.isFinite(Number(body.budgetInr)) && Number(body.budgetInr) > 0 ? Math.round(Number(body.budgetInr)) : null,
    timeline: String(body.timeline || '').trim().slice(0, 120),
    message: String(body.message || '').trim().slice(0, 2000),
  };
  if (lead.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email)) errors.push('email is not valid');
  if (body.phone && !lead.phone) errors.push('phone must be an Indian mobile number');
  if (!lead.email && !lead.phone) errors.push('give at least a phone or an email');
  return { lead, errors };
}

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data, null, 2));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('body too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('body is not valid JSON'), { status: 400 });
  }
}

export function createApp({ config, store, notify = async () => {}, now = () => new Date() }) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      if (req.method === 'GET' && url.pathname === '/stats') return send(res, 200, store.stats());
      if (req.method === 'GET' && url.pathname === '/leads') {
        const limit = Math.min(Number(url.searchParams.get('limit')) || 20, 200);
        return send(res, 200, store.leads.slice(-limit).reverse());
      }

      if (req.method === 'POST' && url.pathname === '/leads') {
        const { lead, errors } = validate(await readJson(req));
        if (errors.length) return send(res, 422, { errors });

        const at = now();
        const { score, priority, reasons } = scoreLead(lead, config.projects);
        const { rep, reason, repeatOf } = assignRep(lead, store.leads, config, at);
        const record = {
          id: randomUUID(),
          receivedAt: at.toISOString(),
          ...lead,
          score,
          priority,
          reasons,
          assignedTo: rep.id,
          assignedName: rep.name,
          assignReason: reason,
          repeatOf,
        };
        await store.add(record);
        await notify(record).catch((err) => console.error('notify failed:', err.message));
        return send(res, 201, record);
      }

      return send(res, 404, { error: 'not found' });
    } catch (err) {
      return send(res, err.status || 500, { error: err.status ? err.message : 'internal error' });
    }
  });
}
