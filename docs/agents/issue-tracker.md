# Issue tracker

Use [GitHub Issues](https://github.com/Aafff623/windows-island/issues) for requirements, tasks, decisions, and status. Use the linked pull request for the implementation diff, verification evidence, and review. Read the issue and its comments before implementing it.

## Conventions

- Search open and closed issues before publishing a ticket. Use a parent issue for a multi-step effort and link independently deliverable tasks with their dependencies and acceptance criteria.
- Apply the existing GitHub label that matches the triage role in [Triage Labels](triage-labels.md).
- Implement on a dedicated branch and open a Draft PR linked to the issue. Record the tested head SHA, commands and results, and any remaining verification or blockers. Use a non-closing reference while the parent issue is incomplete.
- An independent reviewer checks that head. The owner validates desktop behavior and authorizes merge, tagging, and release separately.
- Keep local experiments, draft plans, and historical Matt Pocock workflow notes under `.scratch/`. Record formal decisions and outcomes on GitHub.

## When a skill says "publish to the issue tracker"

Create or update the relevant GitHub issue.

## When a skill says "fetch the relevant ticket"

Read the GitHub issue by URL or number, including its comments and links.

## Wayfinding operations

For `/wayfinder`, use the parent issue as the map and linked issues as the tickets. Record dependencies using issue references. Select an open, unassigned ticket with resolved dependencies and record the claim on GitHub. Put the answer and its evidence in the ticket, then link the decision from the parent.
