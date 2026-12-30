---
"@zx-vibes/toolkit": patch
"zx-vibes": patch
---

`zxs setup --agent omp` (aliases `oh-my-pi`, `ohmy-pi`) installs the knowledge pack for
oh-my-pi: merges `.omp/mcp.json`, installs the native skill under
`.omp/skills/zx-vibes/`, and appends the pack pointer to `AGENTS.md`. `doctor`'s
`mcp-command` check reads `.omp/mcp.json` too.
