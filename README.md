<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-🇬🇧%20English-10b981?style=for-the-badge" alt="English"></a>
  <a href="README.ru.md"><img src="https://img.shields.io/badge/Язык-🇷🇺%20Русский-2563eb?style=for-the-badge" alt="Русский"></a>
</p>

# GitHub Radar (`bb-plugin-github-radar`)

**Configurable early-stage open-source GitHub discovery & taste-learning plugin for [BB](https://getbb.app).**

Spot promising open-source projects **before they go viral** — tailored to your own filters and taste.

![GitHub Radar — Discovery Grid](screenshots/radar-grid.jpg)

## Features

- **Custom Filter Rules (built-in Settings tab):** star range (`minStars`–`maxStars`), minimum forks, freshness window (`days`), max items, sort order (`Taste + Freshness`, `Updated`, `Stars`, `Forks`), release-only toggle, include topics, and exclude keywords.
- **Taste Learning:** Bookmark, Fork/Idea, and Skip reactions build a local preference profile (`~/.bb/github-radar/taste.json`).
- **Watched GitHub Accounts:** track new repos, forks, and releases from your own account or favorite developers in one tab.
- **1-Click AI Deep Dive (`💬 Chat`):** spawn a new BB thread on any repository to inspect its architecture or mechanics.
- **Telegram Integration:** instant Telegram Share fallback, or 1-click zero-knowledge channel publishing when paired with [`bb-plugin-blind-vault`](https://github.com/TuriaArt/bb-plugin-blind-vault).
- **Bilingual UI (EN / RU)** · Sidebar Panel + Bento Widget + CLI (`bb github-radar`).

## Screenshots

| Settings & Discovery Rules | Watched Accounts |
|---|---|
| ![Settings](screenshots/radar-settings.jpg) | ![Watched Accounts](screenshots/radar-watched.jpg) |

## Installation

```bash
bb plugin install git:https://github.com/TuriaArt/bb-plugin-github-radar.git
```

## Update Safety Rules (GG / BB Desktop)

- Never hardcode `Programs\bb\...\bb.cmd` or `Programs\GG\...\bb.cmd`. Always resolve the CLI via `resolveBbCmd()` (`BB_CLI` → `Programs\GG` → `Programs\bb` → `PATH`).
- Keep Telegram publishing zero-knowledge via `blind-vault` (`SVOYAGENT`), and keep all local fixes committed and pushed so `bb plugin update github-radar` stays in sync.
- Remember: image attachments require a vision-capable model in chat; the plugin's **✈️ В канал** button sends text-only posts directly via `send.py`.

## License

MIT © 2026 [TuriaArt](https://github.com/TuriaArt)
