# lead-router

![tests](https://github.com/LakshayB06/lead-router/actions/workflows/tests.yml/badge.svg)
![node](https://img.shields.io/badge/node-%3E%3D20-339933)
![dependencies](https://img.shields.io/badge/dependencies-none-brightgreen)

A small HTTP service that takes a new sales lead, **scores it**, and **assigns it to the right sales rep**: the rep who covers that project, is on shift right now, and is next in the rotation. A repeat buyer always goes back to the rep they spoke to before.

It is built for real estate (projects, budgets in rupees, Indian mobile numbers), but the routing logic works for any team that handles inbound leads. It uses only the Node.js standard library, with no frameworks and no database.

```mermaid
flowchart LR
    A[Website form / portal / n8n] -->|POST /leads| B[Validate and normalise]
    B --> C[Score 0-100 with reasons]
    C --> D{Seen this buyer<br/>in the last 30 days?}
    D -- yes --> E[Same rep as before]
    D -- no --> F[Reps covering the project<br/>and on shift now]
    F --> G[Least recently assigned]
    E --> H[(leads.jsonl)]
    G --> H
    H --> I[Webhook: Slack / n8n / Zapier]
```

## Example

```bash
curl -X POST localhost:3000/leads -H 'content-type: application/json' -d '{
  "name": "Arjun Mehta", "phone": "98765 43210", "email": "arjun@example.com",
  "source": "99acres", "project": "Skyline Aurora", "budgetInr": 14000000,
  "timeline": "within 3 months", "message": "Can I visit the site this Saturday?"
}'
```

```json
{
  "phone": "+919876543210",
  "score": 96,
  "priority": "hot",
  "reasons": [
    "+15 phone and email given",
    "+6 source: 99acres",
    "+20 buying within 3 months",
    "+15 budget fits the project",
    "+20 wants a site visit"
  ],
  "assignedTo": "rohit",
  "assignReason": "round-robin among reps on shift",
  "repeatOf": null
}
```

Every score comes with its **reasons**, so a rep can see why a lead is marked hot instead of trusting a black box.

## Features

- **Explainable scoring:** contactability, source, timeline ("ASAP", "6 months", "next year"), budget fit against each project's price range, and intent phrases (site visit, price, home loan, "just browsing"). The result is hot (70+), warm (40+) or cold.
- **Shift-aware round-robin:** each rep has working days and hours in the team's time zone (`Asia/Kolkata` by default). When nobody is on shift, the lead still goes to the next rep in the rotation.
- **Project coverage:** a rep can own specific projects or `*` for everything.
- **Repeat-buyer detection:** the same phone or email within 30 days goes to the same rep.
- **Input hygiene:** phone numbers are normalised to `+91XXXXXXXXXX`, requests are capped at 64 KB, malformed JSON is rejected, and a lead needs at least one way to contact the buyer.
- **Storage and alerts:** leads are written to append-only JSON Lines, and an optional webhook (`NOTIFY_URL`) receives each new lead for Slack, n8n or Zapier.

## Run it

```bash
git clone https://github.com/LakshayB06/lead-router.git
cd lead-router
npm start                       # http://localhost:3000
NOTIFY_URL=https://hooks.slack.com/... npm start   # with alerts
```

Edit `config/config.json` to set your projects, price ranges, reps and their shifts.

| Endpoint | Description |
| --- | --- |
| `POST /leads` | Add a lead; returns the scored, assigned record (`201`), or `422` with errors |
| `GET /leads?limit=20` | Most recent leads |
| `GET /stats` | Counts by priority, rep and source |
| `GET /health` | Liveness check |

## Tests

```bash
npm test
```

13 tests (built-in `node:test`) cover scoring, time-zone shift logic, project coverage, round-robin balance, repeat buyers, validation, and the full HTTP flow. They run on Node 20 and 22 with GitHub Actions.

## License

MIT © Lakshay B
