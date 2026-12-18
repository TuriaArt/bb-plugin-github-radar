---
name: github-radar
description: "Discover fresh, early-stage open-source GitHub repositories using the GitHub Radar plugin (`bb github-radar`), respect the user's taste profile (`~/.bb/github-radar/taste.json`) and filter settings (`~/.bb/github-radar/config.json`), and publish curated picks into the GitHub Radar UI."
---

# GitHub Radar Plugin Skill

Use this skill when the user asks to refresh GitHub Radar, find early-stage or low-star open-source repositories, inspect watched GitHub accounts, or curate picks into the GitHub Radar feed.

## CLI commands
```bash
bb github-radar list [--json]
bb github-radar refresh [--json]
bb github-radar config [--json]
```

## Shared local state (`~/.bb/github-radar/`)
- `config.json`: User's filter rules (`days`, `minStars`, `maxStars`, `minForks`, `limit`, `sortBy`, `onlyWithRelease`, `includeTopics`, `excludeTopics`, `watchedUsers`, `saveLabel`, `telegramChannel`, `telegramVaultKey`).
- `taste.json`: Learned preferences from user reactions (`save`, `fork`, `skip`) — read this before curating so picks match the user's interests.
- `feed.json`: Feed displayed in the GitHub Radar panel and Bento widget. When curating picks, add concise `summaryRu` / `description` and `hookIdea`, set `source: "agent-curated"`, and preserve `taste.json`.
