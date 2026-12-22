# Evidence

## On a real Atlassian site

Run on 22 December 2026 on a Forge demo site with Jira, Confluence and Rovo, signed in as the producer, using the development environment and the practice production.

| Check | Result |
| --- | --- |
| Load the practice production | 20 lines, 6 languages, 96 recorded language-lines, 12 behind the master |
| Teams from Teamwork Graph | Routing reported "Teams come from Teamwork Graph" and offered the person's teams |
| Edit HC-012, "forty" to "thirty" | 4 of 6 languages already recorded, EUR 375.62 to record them again, matching a hand calculation |
| Save and create pickups | CS-2 with 1 line and 6 language-lines |
| Agent review of CS-2 for French in Rovo Chat | One proposal: re-record, "Arrêtez le travail quand le vent dépasse trente kilomètres à l'heure.", because the wind limit changed |
| Approve the French proposal | The line moved to approved, with a confirmed cost of EUR 85.14 |
| Send pickups to French | One Jira parent with one sub-task, one Confluence pickup script page and the spreadsheet |

The deployed version was reported by the Forge CLI as eligible for the Runs on Atlassian program.

## Found and fixed during that run

- Rovo Chat did not open from the standalone page. Pickups now also has a page inside Jira, where it opens.
- On a phone, the line editor opened out of view. It now fills the screen.
- On a phone, the routing table was too narrow to read. It now stacks.

## In a local browser, with stand-ins for Atlassian

| Check | Result |
| --- | --- |
| Import 1,000 lines | Read in 0.3 to 0.4 s, saved in 0.5 to 0.7 s |
| Import again, shuffled, with IDs removed and a few edits | 996 unchanged, 1 changed, 1 new, 1 removed, 1 moved, 1 left as unclear for a person |
| Approve a draft over its duration limit | Refused until it was shortened |
| Unsupported file | Refused with a message |

## Automated tests

61 tests cover matching, changes, cost, pinning, imports, sending, teams, personal data and the practice data. CI runs lint, types, tests and the build on every push to `main`.
