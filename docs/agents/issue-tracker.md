# Issue Tracker: Local Markdown

Specs, tickets, and work maps live under `docs/work/`.
Use these paths when a skill refers to `.scratch/`.

## Conventions

- One feature per directory: `docs/work/<feature-slug>/`.
- Spec: `docs/work/<feature-slug>/spec.md`.
- Implementation tickets: `docs/work/<feature-slug>/issues/<NN>-<slug>.md`,
  numbered from `01`, with one file per ticket.
- Triage state: a `Status:` line near the top of each ticket, using the
  role strings in `triage-labels.md`.
- Comments and conversation history: append under `## Comments`.

## Publishing and Fetching

When a skill says “publish to the issue tracker,” create the appropriate
file under `docs/work/<feature-slug>/`.

When a skill says “fetch the relevant ticket,” read the referenced file.
Resolve ticket numbers within the relevant feature directory.

## Wayfinding Operations

- Map: `docs/work/<effort>/map.md`, with Notes, Decisions-so-far,
  and Fog sections.
- Child ticket: `docs/work/<effort>/issues/NN-<slug>.md`.
- Type: a `Type:` line containing `research`, `prototype`, `grilling`,
  or `task`.
- Lifecycle state: a `Status:` line containing `open`, `claimed`,
  or `resolved`. These are wayfinding states, distinct from triage roles.
- Blocking: a `Blocked by: NN, NN` line near the top. A ticket is
  unblocked when every listed ticket is resolved.
- Frontier: scan for open, unblocked, unclaimed tickets. Lowest number
  comes first.
- Claim: set `Status: claimed` and save before starting work.
- Resolve: append the answer under `## Answer`, set `Status: resolved`,
  then add a summary and link to the map’s Decisions-so-far section.
