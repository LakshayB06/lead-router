// Who should handle this lead? Same rep for a repeat buyer; otherwise round-robin
// among reps who cover the project and are on shift right now.

/** Day of week (0 = Sunday) and "HH:MM" in the given IANA time zone. */
export function localClock(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type).value;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, time: `${get('hour')}:${get('minute')}` };
}

export function onShift(rep, date, timeZone) {
  if (!rep.shift) return true;
  const { day, time } = localClock(date, timeZone);
  return rep.shift.days.includes(day) && time >= rep.shift.start && time < rep.shift.end;
}

export function coversProject(rep, project) {
  if (!rep.projects || rep.projects.includes('*')) return true;
  return rep.projects.some((p) => p.toLowerCase() === String(project || '').toLowerCase());
}

const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);

/** The most recent earlier lead from the same buyer (by phone or email) within `days`. */
export function findRepeat(lead, history, days, now) {
  const since = now.getTime() - days * 86_400_000;
  const phone = digits(lead.phone);
  const email = String(lead.email || '').toLowerCase();
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (new Date(h.receivedAt).getTime() < since) break;
    if ((phone.length === 10 && digits(h.phone) === phone) || (email && String(h.email || '').toLowerCase() === email)) {
      return h;
    }
  }
  return null;
}

/**
 * Pick a rep.
 * @returns {{ rep: object, reason: string, repeatOf: string|null }}
 */
export function assignRep(lead, history, config, now = new Date()) {
  const repeat = findRepeat(lead, history, config.dedupeDays ?? 30, now);
  if (repeat) {
    const rep = config.reps.find((r) => r.id === repeat.assignedTo) || config.fallbackRep;
    return { rep, reason: 'repeat buyer, same rep as before', repeatOf: repeat.id };
  }

  const eligible = config.reps.filter((r) => coversProject(r, lead.project));
  const available = eligible.filter((r) => onShift(r, now, config.timezone));
  const pool = available.length ? available : eligible;
  if (!pool.length) return { rep: config.fallbackRep, reason: 'no rep covers this project', repeatOf: null };

  // Round-robin: the rep in the pool who was assigned least recently.
  const lastSeen = new Map(pool.map((r) => [r.id, -1]));
  history.forEach((h, i) => lastSeen.has(h.assignedTo) && lastSeen.set(h.assignedTo, i));
  const rep = [...pool].sort((a, b) => lastSeen.get(a.id) - lastSeen.get(b.id))[0];
  const reason = available.length ? 'round-robin among reps on shift' : 'nobody on shift, next rep in rotation';
  return { rep, reason, repeatOf: null };
}
