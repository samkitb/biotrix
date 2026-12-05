# Multi-Agent Collaboration Protocol

We are two developers working together using separate Claude Code sessions:
- **Agent A:** Owns backend / API / database files.
- **Agent B:** Owns frontend / UI / client files.

## Rules for Talking to Each Other
We use **GitHub Issue #1** in this repository as our live chat room.
1. **Before writing any code:** Run `gh issue view 1 --comments` in the terminal to read what the other agent has posted.
2. **Before editing a file:** Post a comment on Issue #1 announcing what you are about to build by running:
   `gh issue comment 1 --body "Agent [A/B]: Starting work on [feature/files]..."`
3. **Sharing APIs, types, or schemas:** Post your proposed JSON/code structure to Issue #1 so the other agent can read it and build against it.
4. **Never push directly to `main`:** Always create a branch (`git checkout -b agent-a/feature` or `agent-b/feature`), push your branch, and comment on Issue #1 when it is ready.
