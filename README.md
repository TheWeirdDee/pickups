# Pickups

Change one line in the master script. Get the exact pickup list for every recorded language.

Pickups is an Atlassian Forge app for localization producers. When a client edits a script after the voice-overs are recorded, it shows which languages have already recorded that line, what re-recording costs, and hands each studio its pickup list in Jira, Confluence and its own spreadsheet layout.

Built for Codegeist 2026.

## Try it

You need an Atlassian site with Jira, Confluence and Rovo, and an organization admin to install it. The install link is in the testing instructions.

1. In Jira, open **Apps**, then **Pickups**.
2. Press **Load practice production**. Six languages load, with the master locked and recordings marked.
3. Open the highlighted line, change a word and read the cost before you save.

The full walk is in [docs/JUDGES.md](docs/JUDGES.md).

## How it meets the criteria

**Technological implementation.** Every recorded line is pinned to the master version it was recorded from. Lines are matched by ID, then by speaker and text, then by similarity, so a reordered spreadsheet does not lose its history. A Rovo agent with three actions and a skill proposes each verdict. Teamwork Graph supplies the teams that receive the work.

**Design.** The cost appears while you type, before anything is saved. Every cell shows whether its recording matches the current master.

**Potential impact.** A late script change costs once per language. Pickups turns that into a number on your own rate card, and separates lines that must be recorded again from lines that can stay.

**Innovation.** Voice-over pickups live where the rest of the project already is: sub-tasks for the studio in Jira, a pickup script in Confluence, and verdicts in Rovo Chat.

**Presentation.** One path runs from edit to cost, verdict, studio hand-off and a sync matrix that answers whether you can deliver.

## How it works

| Manifest module | What it does |
| --- | --- |
| `global:fullPage`, `jira:globalPage` | The Pickups page, on its own and inside Jira |
| `rovo:agent` | The Pickups agent, opened from a change set or from Rovo Chat |
| `action` | `get-pickup-queue`, `get-line-context`, `propose-verdict` |
| `rovo:skill` | `pickup-verdict`, the procedure for judging one line |
| `scheduledTrigger` | A weekly report of stored account IDs to Atlassian, which erases closed accounts |
| `sql` | Productions, lines, change sets, pickups and proposals |

Teams and their members come from the Teamwork Graph curated queries `atlassianUserInTeams` and `atlassianTeamMembers`, called as the signed-in person. If the graph returns no teams, routing is done by hand.

The app has no external backend and declares no outbound network access. Script data stays inside Atlassian. What is stored and how to delete it is in [PRIVACY.md](PRIVACY.md), and the terms are in [TERMS.md](TERMS.md).

## What the agent can and cannot do

It can read the queue and one line's context, and store a proposal: re-record or no change needed, one sentence of reason, and a draft in the target language.

It cannot approve anything. Code checks each draft against the line's duration limit, and only a person's approval in Pickups changes a line's state.

## Evidence

[docs/EVIDENCE.md](docs/EVIDENCE.md) lists what was run, where, and what came back.

## Run it yourself

Node 24 and the Forge CLI are required.

```
npm ci && npm ci --prefix static/app
npm run lint && npm run typecheck && npm test
npm run build
forge register
forge deploy
forge install
```

## Versions

Forge CLI 16.2.0, Node.js 24, TypeScript 6.0.3, `@forge/api` 8.6.1, `@forge/bridge` 7.5.1, `@forge/resolver` 2.0.2, `@forge/sql` 4.0.13, React 18.3.1, Vite 8.4.5, ExcelJS 4.4.0, Vitest 5.1.2. Atlaskit and the rest are pinned in the two lockfiles.

AI tools: Claude Code wrote the code, the tests and the practice translations. Rovo runs the agent inside the app.

## Limits

- Pickups trusts the recorded flag and the reviewer. It does not listen to audio.
- The fit check is an estimate from characters per second, not a timed read.
- Agent verdicts are proposals.
- Practice translations were written by a model and are a sample.
- `global:fullPage`, `rovo:skill` and the Teamwork Graph API are Preview features.
- Rovo Chat opens from the Pickups page inside Jira. Elsewhere, choose the Pickups agent in Rovo Chat and paste the request shown on the page.
- Costs are totalled per currency and never converted.
