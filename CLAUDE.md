## Agent skills

### Issue tracker

Issues and specs are tracked as local markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Completed specs

Do not read completed specs (`Status: done`) or their tickets unless I ask, or the current task depends on or changes behavior they define.

### Triage labels

The five default triage roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Ticket workflow

These rules apply to every ticket in `.scratch/`. They override the commit step of the `/implement` skill.

- Implement tickets with `/implement`, one ticket per session. Do not use `/implement-spec`.
- Specs and tickets in `.scratch/` are tracked in Git and pushed with the code, so the mentor can read them in the public repository. Never add `.scratch/` to `.gitignore`. Never put secrets in it.
- After implementing a ticket, do not commit and do not change its `Status:` line. Stop and wait for my review.
- If my review asks for changes, make them and wait for my review again.
- Mark a ticket done only after I say that its review passed. That message is my explicit permission for the commits and the push below, for that reviewed ticket only. This is a project-specific exception. It does not bypass system permission prompts.
- When the review passes:
  1. Commit all uncommitted changes that belong to the ticket. Stage files by path. Never stage unrelated files or secrets.
  2. In the ticket file, set `Status: done` and commit only this change.
  3. Push these commits to the remote of the current branch. If the push fails, stop and report. Never force-push.
- Write commit messages in English, in Conventional Commits format. Use the ticket number and slug as the scope, for example `feat(01-register): add user registration endpoint` and `chore(01-register): mark ticket as done`.
