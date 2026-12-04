// Lead scoring: a 0-100 score plus the reasons behind it, so a sales rep can see
// *why* a lead is marked hot instead of trusting a black box.

const HOT = 70;
const WARM = 40;

const INTENT = [
  [/site visit|visit (the )?site|see the (flat|site|property)|this weekend|tomorrow/i, 20, 'wants a site visit'],
  [/price|cost|breakup|quote|emi/i, 8, 'asked about price'],
  [/ready to move|immediate|urgent|asap/i, 10, 'needs it soon'],
  [/loan|bank/i, 4, 'asked about a home loan'],
  [/just (checking|looking|browsing)|not sure|maybe later/i, -15, 'just browsing'],
];

const SOURCE_WEIGHT = {
  'website form': 10, // came to *your* site: highest intent
  '99acres': 6,
  magicbricks: 6,
  'housing.com': 6,
  nobroker: 4,
  email: 5,
};

/** Months until the buyer wants to buy, from free text like "within 3 months" or "next year". */
export function monthsFromTimeline(text = '') {
  const t = String(text).toLowerCase();
  if (!t.trim()) return null;
  if (/immediate|asap|this month|ready to move|urgent/.test(t)) return 0;
  const m = t.match(/(\d+)\s*(month|months|mo)\b/);
  if (m) return Number(m[1]);
  const y = t.match(/(\d+)\s*(year|years|yr)\b/);
  if (y) return Number(y[1]) * 12;
  if (/next year/.test(t)) return 12;
  if (/exploring|not decided|someday/.test(t)) return 24;
  return null;
}

export function scoreLead(lead, projects = []) {
  let score = 20;
  const reasons = [];
  const add = (points, why) => {
    score += points;
    reasons.push(`${points > 0 ? '+' : ''}${points} ${why}`);
  };

  if (lead.phone && lead.email) add(15, 'phone and email given');
  else if (lead.phone) add(10, 'phone given');
  else if (lead.email) add(5, 'email only');
  else add(-30, 'no way to contact');

  const src = SOURCE_WEIGHT[String(lead.source || '').toLowerCase()];
  if (src) add(src, `source: ${lead.source}`);

  const months = monthsFromTimeline(lead.timeline);
  if (months !== null) {
    if (months <= 3) add(20, 'buying within 3 months');
    else if (months <= 6) add(10, 'buying within 6 months');
    else if (months > 12) add(-10, 'more than a year away');
  }

  const project = projects.find((p) => p.name.toLowerCase() === String(lead.project || '').toLowerCase());
  if (project && lead.budgetInr) {
    if (lead.budgetInr >= project.minBudgetInr && lead.budgetInr <= project.maxBudgetInr * 1.1) {
      add(15, 'budget fits the project');
    } else if (lead.budgetInr < project.minBudgetInr * 0.8) {
      add(-15, 'budget well below the project');
    }
  }

  const text = `${lead.message || ''} ${lead.timeline || ''}`;
  for (const [re, points, why] of INTENT) if (re.test(text)) add(points, why);

  score = Math.max(0, Math.min(100, score));
  const priority = score >= HOT ? 'hot' : score >= WARM ? 'warm' : 'cold';
  return { score, priority, reasons };
}
