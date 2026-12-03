# Domain Docs

This repo uses a single domain context.

## Before Exploring

- Read `docs/GLOSSARY.md` for domain vocabulary, when present.
- Read decisions under `docs/adr/` relevant to the area being explored.

If these files are absent, proceed silently. Create the glossary only
when the first term is resolved, and an ADR only when a decision merits
recording.

## Layout

- Glossary: `docs/GLOSSARY.md`.
- Architecture decision records: `docs/adr/NNNN-<slug>.md`.

These locations override skills’ default root-level glossary paths.

## Vocabulary

Use the glossary’s canonical terms when naming domain concepts in
discussion, tickets, and code.

If a needed concept is missing, reconsider the term or raise the gap
during domain modeling.

## Decision Conflicts

Explicitly flag proposals that contradict an existing ADR, identifying
the decision and explaining why it should be reconsidered.
