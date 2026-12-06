# usage-buddy

A Claude Code mod: a ray-marched 3D critter plus 5h / 7d / ctx usage bars in the
corner beside the prompt (`BesidePrompt`), and a settings band (`AbovePrompt`)
that `/buddy` pops up. Published at https://github.com/ArnavParmaj/usage-buddy.

## Checks (run all three before committing)

The local `claude` may be older than the mod API; use the pinned release:

```bash
npx -y @anthropic-ai/claude-code@2.1.335 plugin validate .
npx -y @anthropic-ai/claude-code@2.1.335 plugin test .
rm -rf .claude-plugin/types   # validate/test leave generated types here; they're gitignored
```

`bun scripts/snapshot.ts` regenerates the icon and README images after any look change.

## Shipping a change

1. Bump `version` in `.claude-plugin/plugin.json`: Claude Code only updates an
   installed plugin when the version string changes.
2. Commit, then push (ask first: the repo is public).
3. Update the installed copy, then restart Claude Code:
   ```bash
   claude plugin marketplace update usage-buddy
   claude plugin update usage-buddy@usage-buddy
   ```

## Rules

- Never add Co-Authored-By Claude, "Generated with Claude Code" or any Claude
  attribution to commits, PRs or files.
- Commits use the repo-local noreply email (already set in `.git/config`).
- Work one step at a time and get approval before each step.

## Layout notes

- `hooks/render.ts` is pure: `trace` (slow, cached per frame) then `compose`
  (terminal glyphs) or `pixels` (desktop rectangles; Text rows leave gaps on desktop).
- Desktop window background is `#191919`; edges blend toward `look.bg`.
- Sextant glyphs (U+1FB00) don't render on this Mac's fonts: don't use them.
- The desktop app puts `$.ui.open` panes in its side panel and ignores
  `placement: 'widget'`, which is why settings live in the `AbovePrompt` band.
