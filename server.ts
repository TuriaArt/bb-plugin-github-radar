// bb-plugin-github-radar — Universal configurable GitHub discovery & taste-learning plugin for BB.

import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  createPinnedRadarThread,
  fetchHypeRepos,
  fetchWatchedUsersRepos,
  generateShortsForRepo,
  getShortsJobs,
  getYoutubeJobs,
  loadConfig,
  loadRadarFeed,
  loadTasteProfile,
  openExternalUrl,
  openLocalPath,
  postToTelegramViaBlindVault,
  refreshRadarFeed,
  resetSeenIds,
  resetTasteProfile,
  saveConfig,
  setRadarReaction,
  startRadarChat,
  uploadYoutubeForRepo,
  type RadarConfig,
  type RadarFeedFile,
  type RadarItem,
  type RadarReactionType,
  type RadarTasteProfile,
  type ShortsJobStatus,
  type YoutubeJobStatus,
} from "./radar-engine.js";

export type { RadarConfig, RadarFeedFile, RadarItem, RadarReactionType, RadarTasteProfile, ShortsJobStatus, YoutubeJobStatus };

export const rpcContract = defineRpcContract({
  radar_get_state: {
    input: z.null(),
    output: z.object({
      config: z.any(),
      feed: z.any(),
      taste: z.any(),
      shortsJobs: z.record(z.string(), z.any()).optional(),
      youtubeJobs: z.record(z.string(), z.any()).optional(),
    }),
  },
  radar_save_config: {
    input: z.record(z.string(), z.any()),
    output: z.object({ ok: z.boolean(), config: z.any() }),
  },
  radar_refresh: {
    input: z.null(),
    output: z.object({ ok: z.boolean(), feed: z.any(), error: z.string() }),
  },
  radar_watched_repos: {
    input: z.null(),
    output: z.object({ items: z.array(z.any()), updatedAt: z.string() }),
  },
  radar_hype_repos: {
    input: z.null(),
    output: z.object({ items: z.array(z.any()), updatedAt: z.string() }),
  },
  radar_reset_seen: {
    input: z.null(),
    output: z.object({ ok: z.boolean() }),
  },
  radar_react: {
    input: z.object({
      id: z.string().min(1),
      reaction: z.enum(["save", "fork", "skip", "video"]).nullable(),
      item: z.any().optional(),
      note: z.string().optional(),
    }),
    output: z.object({ ok: z.boolean(), taste: z.any() }),
  },
  radar_reset_taste: {
    input: z.null(),
    output: z.object({ ok: z.boolean(), taste: z.any() }),
  },
  radar_open_url: {
    input: z.object({ url: z.string().min(1) }),
    output: z.object({ ok: z.boolean(), error: z.string() }),
  },
  radar_start_chat: {
    input: z.object({
      fullName: z.string().min(1),
      url: z.string().min(1),
      stars: z.number().optional(),
      language: z.string().optional(),
      description: z.string().optional(),
      summaryRu: z.string().optional(),
      releaseTag: z.string().optional(),
      releaseUrl: z.string().optional(),
      projectId: z.string().optional(),
    }),
    output: z.object({ ok: z.boolean(), threadId: z.string(), error: z.string() }),
  },
  radar_create_pinned_chat: {
    input: z.null(),
    output: z.object({ ok: z.boolean(), threadId: z.string(), config: z.any(), error: z.string() }),
  },
  radar_check_update: {
    input: z.null(),
    output: z.object({
      currentVersion: z.string(),
      latestVersion: z.string(),
      updateAvailable: z.boolean(),
      releaseUrl: z.string(),
      error: z.string(),
    }),
  },
  radar_post_telegram: {
    input: z.object({
      fullName: z.string().min(1),
      url: z.string().min(1),
      stars: z.number().optional(),
      language: z.string().optional(),
      description: z.string().optional(),
      summaryRu: z.string().optional(),
      hookIdea: z.string().optional(),
      releaseTag: z.string().optional(),
      releaseUrl: z.string().optional(),
      hasInstaller: z.boolean().optional(),
    }),
    output: z.object({
      ok: z.boolean(),
      channel: z.string(),
      messageId: z.number(),
      error: z.string(),
    }),
  },
  radar_generate_shorts: {
    input: z.object({
      id: z.string().min(1),
      fullName: z.string().min(1),
      url: z.string().min(1),
    }),
    output: z.object({
      ok: z.boolean(),
      status: z.string(),
      jobDir: z.string(),
      mp4Path: z.string(),
      error: z.string(),
    }),
  },
  radar_open_path: {
    input: z.object({ path: z.string().min(1) }),
    output: z.object({ ok: z.boolean(), error: z.string() }),
  },
  radar_upload_youtube: {
    input: z.object({
      id: z.string().min(1),
      fullName: z.string().min(1),
      url: z.string().min(1),
      summaryRu: z.string().optional(),
      description: z.string().optional(),
      language: z.string().optional(),
      releaseTag: z.string().optional(),
      releaseUrl: z.string().optional(),
    }),
    output: z.object({
      ok: z.boolean(),
      status: z.string(),
      studioUrl: z.string(),
      error: z.string(),
    }),
  },
});

const RADAR_CHANGED = "radar-changed";

export default async function plugin(bb: BbPluginApi) {
  bb.log.info("GitHub Radar loaded");

  const broadcast = () => {
    bb.realtime.publish(RADAR_CHANGED, { at: Date.now() });
  };

  const toPublicConfig = (cfg: RadarConfig): RadarConfig => ({
    ...cfg,
    telegramBotToken: "",
    hasTelegramBotToken: Boolean(cfg.telegramBotToken && cfg.telegramBotToken.trim()),
  });

  bb.rpc.register(rpcContract, {
    radar_get_state: async () => {
      const [config, feed, taste] = await Promise.all([
        loadConfig(),
        loadRadarFeed(),
        loadTasteProfile(),
      ]);
      return {
        config: toPublicConfig(config),
        feed,
        taste,
        shortsJobs: getShortsJobs(),
        youtubeJobs: getYoutubeJobs(),
      };
    },
    radar_save_config: async (partial) => {
      const incoming = { ...(partial as Record<string, unknown>) };
      const clearToken = incoming.clearTelegramBotToken === true;
      delete incoming.clearTelegramBotToken;
      delete incoming.hasTelegramBotToken;
      if (clearToken) {
        incoming.telegramBotToken = "";
      } else if (
        typeof incoming.telegramBotToken !== "string" ||
        !incoming.telegramBotToken.trim()
      ) {
        // Keep previously saved token when the field is left blank
        delete incoming.telegramBotToken;
      } else {
        incoming.telegramBotToken = incoming.telegramBotToken.trim();
      }
      const config = await saveConfig(incoming as Partial<RadarConfig>);
      broadcast();
      return { ok: true, config: toPublicConfig(config) };
    },
    radar_refresh: async () => {
      const res = await refreshRadarFeed();
      broadcast();
      return res;
    },
    radar_watched_repos: async () => fetchWatchedUsersRepos(),
    radar_hype_repos: async () => fetchHypeRepos(),
    radar_reset_seen: async () => resetSeenIds(),
    radar_react: async (input) => {
      const res = await setRadarReaction(input);
      broadcast();
      return res;
    },
    radar_reset_taste: async () => {
      const taste = await resetTasteProfile();
      broadcast();
      return { ok: true, taste };
    },
    radar_open_url: async ({ url }) => openExternalUrl(url),
    radar_start_chat: async (input) => startRadarChat(input, bb.sdk as any),
    radar_create_pinned_chat: async () => {
      const res = await createPinnedRadarThread(bb.sdk as any);
      if (res.ok) broadcast();
      return { ...res, config: toPublicConfig(res.config) };
    },
    radar_check_update: async () => {
      let currentVersion = "0.1.10";
      try {
        const here = dirname(fileURLToPath(import.meta.url));
        const pkgRaw = await readFile(join(here, "package.json"), "utf8");
        const pkg = JSON.parse(pkgRaw) as { version?: string };
        if (pkg.version) currentVersion = pkg.version;
      } catch {
        try {
          const here = dirname(fileURLToPath(import.meta.url));
          const pkgRaw = await readFile(join(here, "..", "package.json"), "utf8");
          const pkg = JSON.parse(pkgRaw) as { version?: string };
          if (pkg.version) currentVersion = pkg.version;
        } catch {}
      }
      const isNewer = (latest: string, current: string) => {
        const a = latest.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
        const b = current.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
          const x = a[i] || 0;
          const y = b[i] || 0;
          if (x > y) return true;
          if (x < y) return false;
        }
        return false;
      };
      try {
        const resp = await fetch(
          "https://api.github.com/repos/TuriaArt/bb-plugin-github-radar/releases/latest",
          {
            headers: {
              Accept: "application/vnd.github+json",
              "User-Agent": "bb-plugin-github-radar",
            },
          },
        );
        if (!resp.ok) {
          return {
            currentVersion,
            latestVersion: currentVersion,
            updateAvailable: false,
            releaseUrl: "https://github.com/TuriaArt/bb-plugin-github-radar/releases",
            error: `GitHub HTTP ${resp.status}`,
          };
        }
        const rel = (await resp.json()) as { tag_name?: string; html_url?: string };
        const latestVersion = String(rel.tag_name || currentVersion).replace(/^v/i, "");
        return {
          currentVersion,
          latestVersion,
          updateAvailable: isNewer(latestVersion, currentVersion),
          releaseUrl:
            rel.html_url || "https://github.com/TuriaArt/bb-plugin-github-radar/releases/latest",
          error: "",
        };
      } catch (err) {
        return {
          currentVersion,
          latestVersion: currentVersion,
          updateAvailable: false,
          releaseUrl: "https://github.com/TuriaArt/bb-plugin-github-radar/releases",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    radar_post_telegram: async (input) => postToTelegramViaBlindVault(input),
    radar_generate_shorts: async (input) => generateShortsForRepo(input, broadcast),
    radar_open_path: async ({ path }) => openLocalPath(path),
    radar_upload_youtube: async (input) => uploadYoutubeForRepo(input, broadcast),
  });

  const usage = [
    "GitHub Radar — Early Open-Source Discovery",
    "",
    "Usage:",
    "  bb github-radar list [--json]",
    "  bb github-radar refresh [--json]",
    "  bb github-radar config [--json]",
  ].join("\n");

  bb.cli.register({
    name: "github-radar",
    summary: "Discover fresh GitHub repositories with customizable filters and taste learning",
    commands: [
      { name: "list", summary: "List current radar feed items", usage: "bb github-radar list [--json]" },
      { name: "refresh", summary: "Fetch fresh repositories using saved rules", usage: "bb github-radar refresh [--json]" },
      { name: "config", summary: "Show current radar filter settings", usage: "bb github-radar config [--json]" },
    ],
    async run(argv) {
      const json = argv.includes("--json");
      const sub = argv.find((a) => !a.startsWith("-"));
      if (!sub || sub === "help") return { exitCode: 0, stdout: usage };

      if (sub === "config") {
        const cfg = await loadConfig();
        return { exitCode: 0, stdout: JSON.stringify(cfg, null, 2) };
      }
      if (sub === "list") {
        const feed = await loadRadarFeed();
        if (json) return { exitCode: 0, stdout: JSON.stringify(feed, null, 2) };
        if (feed.items.length === 0) return { exitCode: 0, stdout: "Radar feed is empty. Run: bb github-radar refresh" };
        return {
          exitCode: 0,
          stdout: feed.items.map((i) => `${i.fullName} (★${i.stars}, ${i.language || "?"}) — ${i.summaryRu || i.description}`).join("\n"),
        };
      }
      if (sub === "refresh") {
        const res = await refreshRadarFeed();
        broadcast();
        if (!res.ok) return { exitCode: 1, stderr: res.error };
        return {
          exitCode: 0,
          stdout: json ? JSON.stringify(res.feed, null, 2) : `Refreshed ${res.feed.items.length} repositories.`,
        };
      }
      return { exitCode: 1, stderr: usage };
    },
  });

  bb.onDispose(() => {
    bb.log.info("GitHub Radar disposed");
  });
}
