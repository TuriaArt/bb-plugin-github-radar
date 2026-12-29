import { execFile, spawn } from "node:child_process";
import { createWriteStream, existsSync, readdirSync, statSync } from "node:fs";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type RadarMaturity = "ready" | "prototype";
export type RadarReactionType = "save" | "fork" | "skip" | "video";
export type RadarSortBy = "taste" | "stars" | "updated" | "forks";

export interface RadarRelease {
  tag: string;
  name: string;
  publishedAt: string;
  url: string;
  hasInstaller: boolean;
}

export interface RadarItem {
  id: string;
  fullName: string;
  name: string;
  owner: string;
  url: string;
  description: string;
  summaryRu: string;
  hookIdea: string;
  language: string;
  stars: number;
  forks: number;
  topics: string[];
  createdAt: string;
  pushedAt: string;
  latestRelease: RadarRelease | null;
  maturity: RadarMaturity;
  source: "radar-fetch" | "agent-curated";
  score: number;
}

export interface RadarReactionEntry {
  reaction: "save" | "fork" | "skip";
  at: string;
  note: string;
  fullName: string;
  url: string;
  language: string;
  topics: string[];
  description: string;
  summaryRu: string;
  hookIdea: string;
  stars: number;
  maturity: RadarMaturity;
  latestRelease: RadarRelease | null;
}

export interface RadarTasteProfile {
  updatedAt: string;
  reactions: Record<string, RadarReactionEntry>;
  preferredTopics: Record<string, number>;
  preferredLanguages: Record<string, number>;
  avoidTopics: Record<string, number>;
}

export interface RadarFeedFile {
  updatedAt: string;
  mode: string;
  items: RadarItem[];
}

export interface RadarConfig {
  days: number;
  minStars: number;
  maxStars: number;
  minForks: number;
  limit: number;
  sortBy: RadarSortBy;
  onlyWithRelease: boolean;
  hideSeen: boolean;
  includeTopics: string[];
  excludeTopics: string[];
  watchedUsers: string[];
  saveLabel: string;
  language: "auto" | "ru" | "en" | "es" | "de" | "fr" | "zh";
  pinnedChatThreadId: string;
  telegramChannel: string;
  telegramVaultKey: string;
  telegramBotToken?: string;
  hasTelegramBotToken?: boolean;
  reelsStudioDir?: string;
  reelsMusicPath?: string;
  youtubeStudioUrl?: string;
  protoFilterLabel?: string;
}

export const DEFAULT_RADAR_CONFIG: RadarConfig = {
  days: 14,
  minStars: 5,
  maxStars: 1500,
  minForks: 0,
  limit: 18,
  sortBy: "taste",
  onlyWithRelease: false,
  hideSeen: true,
  includeTopics: [],
  excludeTopics: [],
  watchedUsers: [],
  saveLabel: "",
  language: "auto",
  pinnedChatThreadId: "",
  telegramChannel: "",
  telegramVaultKey: "",
  telegramBotToken: "",
  reelsStudioDir: "",
  reelsMusicPath: "",
  youtubeStudioUrl: "",
  protoFilterLabel: "",
};

const RADAR_DIR = path.join(os.homedir(), ".bb", "github-radar");
const CONFIG_PATH = path.join(RADAR_DIR, "config.json");
const FEED_PATH = path.join(RADAR_DIR, "feed.json");
const TASTE_PATH = path.join(RADAR_DIR, "taste.json");
const SEEN_PATH = path.join(RADAR_DIR, "seen.json");
const TRANSLATIONS_PATH = path.join(RADAR_DIR, "translations.json");

const DEFAULT_NOISE_RE =
  /(^(awesome-|dotfiles|leetcode|advent-of-code|homework|bootcamp|tutorial|cheatsheet|interview|roadmap|curated-list)|cheat|aimbot|wallhack|spoofer|skin-changer|crack|keygen)/i;

async function ensureDir(): Promise<void> {
  await mkdir(RADAR_DIR, { recursive: true });
}

function normalizeReaction(r: string): "save" | "fork" | "skip" {
  if (r === "video" || r === "save") return "save";
  if (r === "fork") return "fork";
  return "skip";
}

function resolveBbCmd(): { cmd: string; prefixArgs: string[] } {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const envCli = process.env.BB_CLI?.trim();
  const candidates: string[] = [];
  if (envCli) {
    if (!envCli.toLowerCase().endsWith(".cmd")) candidates.push(`${envCli}.cmd`);
    candidates.push(envCli);
  }
  for (const appDir of ["GG", "bb"]) {
    candidates.push(
      path.join(
        localAppData,
        "Programs",
        appDir,
        "resources",
        "app.asar.unpacked",
        "node_modules",
        "bb-app",
        "host-daemon",
        "dist",
        "bb.cmd",
      ),
    );
  }
  const bbCmd = candidates.find((p) => existsSync(p));
  if (process.platform === "win32") {
    return bbCmd ? { cmd: "cmd.exe", prefixArgs: ["/c", bbCmd] } : { cmd: "bb", prefixArgs: [] };
  }
  return { cmd: "bb", prefixArgs: [] };
}

export async function loadConfig(): Promise<RadarConfig> {
  try {
    const raw = (await readFile(CONFIG_PATH, "utf8")).replace(/^\uFEFF/, "");
    const p = JSON.parse(raw);
    return {
      days: Math.max(1, Math.min(365, Number(p?.days ?? DEFAULT_RADAR_CONFIG.days) || 14)),
      minStars: Math.max(0, Number(p?.minStars ?? DEFAULT_RADAR_CONFIG.minStars) || 0),
      maxStars: Math.max(1, Number(p?.maxStars ?? DEFAULT_RADAR_CONFIG.maxStars) || 3000),
      minForks: Math.max(0, Number(p?.minForks ?? DEFAULT_RADAR_CONFIG.minForks) || 0),
      limit: Math.max(4, Math.min(40, Number(p?.limit ?? DEFAULT_RADAR_CONFIG.limit) || 18)),
      sortBy: ["taste", "stars", "updated", "forks"].includes(p?.sortBy)
        ? (p.sortBy as RadarSortBy)
        : "taste",
      onlyWithRelease: Boolean(p?.onlyWithRelease),
      hideSeen: p?.hideSeen === undefined ? true : Boolean(p.hideSeen),
      includeTopics: Array.isArray(p?.includeTopics)
        ? p.includeTopics.map((x: unknown) => String(x).trim()).filter(Boolean)
        : [],
      excludeTopics: Array.isArray(p?.excludeTopics)
        ? p.excludeTopics.map((x: unknown) => String(x).trim()).filter(Boolean)
        : [],
      watchedUsers: Array.isArray(p?.watchedUsers)
        ? p.watchedUsers.map((x: unknown) => String(x).trim()).filter(Boolean)
        : [],
      saveLabel: typeof p?.saveLabel === "string" ? p.saveLabel.trim() : "",
      language: ["auto", "ru", "en", "es", "de", "fr", "zh"].includes(p?.language)
        ? (p.language as RadarConfig["language"])
        : "auto",
      pinnedChatThreadId:
        typeof p?.pinnedChatThreadId === "string" ? p.pinnedChatThreadId.trim() : "",
      telegramChannel: typeof p?.telegramChannel === "string" ? p.telegramChannel.trim() : "",
      telegramVaultKey: typeof p?.telegramVaultKey === "string" ? p.telegramVaultKey.trim() : "",
      telegramBotToken: typeof p?.telegramBotToken === "string" ? p.telegramBotToken.trim() : "",
      reelsStudioDir: typeof p?.reelsStudioDir === "string" ? p.reelsStudioDir.trim() : "",
      reelsMusicPath: typeof p?.reelsMusicPath === "string" ? p.reelsMusicPath.trim() : "",
      youtubeStudioUrl: typeof p?.youtubeStudioUrl === "string" ? p.youtubeStudioUrl.trim() : "",
      protoFilterLabel: typeof p?.protoFilterLabel === "string" ? p.protoFilterLabel.trim() : "",
    };
  } catch {
    return { ...DEFAULT_RADAR_CONFIG };
  }
}

export async function saveConfig(partial: Partial<RadarConfig>): Promise<RadarConfig> {
  const current = await loadConfig();
  const merged: RadarConfig = {
    ...current,
    ...partial,
    days: Math.max(1, Math.min(365, Number(partial.days ?? current.days) || 14)),
    minStars: Math.max(0, Number(partial.minStars ?? current.minStars) || 0),
    maxStars: Math.max(1, Number(partial.maxStars ?? current.maxStars) || 3000),
    minForks: Math.max(0, Number(partial.minForks ?? current.minForks) || 0),
    limit: Math.max(4, Math.min(40, Number(partial.limit ?? current.limit) || 18)),
  };
  await ensureDir();
  await writeFile(CONFIG_PATH, JSON.stringify(merged, null, 2), { encoding: "utf8", mode: 0o600 });
  return merged;
}

function emptyTaste(): RadarTasteProfile {
  return {
    updatedAt: new Date().toISOString(),
    reactions: {},
    preferredTopics: {},
    preferredLanguages: {},
    avoidTopics: {},
  };
}

function recomputeWeights(taste: RadarTasteProfile): RadarTasteProfile {
  const preferredTopics: Record<string, number> = {};
  const preferredLanguages: Record<string, number> = {};
  const avoidTopics: Record<string, number> = {};

  for (const entry of Object.values(taste.reactions)) {
    const lang = (entry.language || "").trim().toLowerCase();
    const topics = Array.isArray(entry.topics) ? entry.topics : [];
    const kind = normalizeReaction(entry.reaction);
    if (kind === "save" || kind === "fork") {
      if (lang) preferredLanguages[lang] = (preferredLanguages[lang] || 0) + 1;
      for (const t of topics) {
        const k = t.trim().toLowerCase();
        if (k) preferredTopics[k] = (preferredTopics[k] || 0) + 1;
      }
    } else if (kind === "skip") {
      for (const t of topics) {
        const k = t.trim().toLowerCase();
        if (k) avoidTopics[k] = (avoidTopics[k] || 0) + 1;
      }
    }
  }

  return {
    ...taste,
    updatedAt: new Date().toISOString(),
    preferredTopics,
    preferredLanguages,
    avoidTopics,
  };
}

export async function loadTasteProfile(): Promise<RadarTasteProfile> {
  try {
    const raw = (await readFile(TASTE_PATH, "utf8")).replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    const rawReactions = parsed?.reactions && typeof parsed.reactions === "object" ? parsed.reactions : {};
    const reactions: Record<string, RadarReactionEntry> = {};
    for (const [k, v] of Object.entries<any>(rawReactions)) {
      if (!v || typeof v !== "object") continue;
      reactions[k] = {
        reaction: normalizeReaction(String(v.reaction || "skip")),
        at: String(v.at || ""),
        note: String(v.note || ""),
        fullName: String(v.fullName || k),
        url: String(v.url || `https://github.com/${k}`),
        language: String(v.language || ""),
        topics: Array.isArray(v.topics) ? v.topics.map(String) : [],
        description: String(v.description || ""),
        summaryRu: String(v.summaryRu || ""),
        hookIdea: String(v.hookIdea || ""),
        stars: Number(v.stars || 0),
        maturity: v.maturity === "ready" ? "ready" : "prototype",
        latestRelease: v.latestRelease ?? null,
      };
    }
    return recomputeWeights({
      updatedAt: String(parsed?.updatedAt || new Date().toISOString()),
      reactions,
      preferredTopics: {},
      preferredLanguages: {},
      avoidTopics: {},
    });
  } catch {
    return emptyTaste();
  }
}

export async function resetTasteProfile(): Promise<RadarTasteProfile> {
  const fresh = emptyTaste();
  await ensureDir();
  await writeFile(TASTE_PATH, JSON.stringify(fresh, null, 2), "utf8");
  return fresh;
}

export async function setRadarReaction(input: {
  id: string;
  reaction: RadarReactionType | null;
  item?: Partial<RadarItem>;
  note?: string;
}): Promise<{ ok: boolean; taste: RadarTasteProfile }> {
  const taste = await loadTasteProfile();
  if (input.reaction === null) {
    delete taste.reactions[input.id];
  } else {
    const existing = taste.reactions[input.id];
    const src = input.item;
    taste.reactions[input.id] = {
      reaction: normalizeReaction(input.reaction),
      at: new Date().toISOString(),
      note: input.note ?? existing?.note ?? "",
      fullName: src?.fullName || existing?.fullName || input.id,
      url: src?.url || existing?.url || `https://github.com/${input.id}`,
      language: src?.language || existing?.language || "",
      topics: Array.isArray(src?.topics) ? src.topics.map(String) : existing?.topics || [],
      description: src?.description || existing?.description || "",
      summaryRu: src?.summaryRu || existing?.summaryRu || "",
      hookIdea: src?.hookIdea || existing?.hookIdea || "",
      stars: typeof src?.stars === "number" ? src.stars : existing?.stars || 0,
      maturity: src?.maturity === "ready" ? "ready" : existing?.maturity || "prototype",
      latestRelease: src?.latestRelease ?? existing?.latestRelease ?? null,
    };
  }
  const updated = recomputeWeights(taste);
  await ensureDir();
  await writeFile(TASTE_PATH, JSON.stringify(updated, null, 2), "utf8");
  return { ok: true, taste: updated };
}

export async function loadRadarFeed(): Promise<RadarFeedFile> {
  try {
    const raw = (await readFile(FEED_PATH, "utf8")).replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    const items: RadarItem[] = Array.isArray(parsed?.items)
      ? parsed.items.map((r: any) => ({
          id: String(r.id || r.fullName || ""),
          fullName: String(r.fullName || r.id || ""),
          name: String(r.name || ""),
          owner: String(r.owner || ""),
          url: String(r.url || ""),
          description: String(r.description || ""),
          summaryRu: String(r.summaryRu || ""),
          hookIdea: String(r.hookIdea || ""),
          language: String(r.language || ""),
          stars: Number(r.stars || 0),
          forks: Number(r.forks || 0),
          topics: Array.isArray(r.topics) ? r.topics.map(String) : [],
          createdAt: String(r.createdAt || ""),
          pushedAt: String(r.pushedAt || ""),
          latestRelease: r.latestRelease ?? null,
          maturity: r.maturity === "ready" ? "ready" : "prototype",
          source: r.source === "agent-curated" ? "agent-curated" : "radar-fetch",
          score: Number(r.score || 0),
        }))
      : [];
    return {
      updatedAt: String(parsed?.updatedAt || ""),
      mode: String(parsed?.mode || "radar-fetch"),
      items,
    };
  } catch {
    return { updatedAt: "", mode: "empty", items: [] };
  }
}

async function fetchLatestRelease(
  fullName: string,
  headers: Record<string, string>,
): Promise<RadarRelease | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${fullName}/releases/latest`, { headers });
    if (!res.ok) return null;
    const rel = (await res.json()) as any;
    if (!rel?.tag_name) return null;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const hasInstaller = assets.some((a: any) =>
      /\.(exe|msi|msix|dmg|appimage|deb|zip|7z)$/i.test(String(a?.name || "")),
    );
    return {
      tag: String(rel.tag_name),
      name: String(rel.name || rel.tag_name),
      publishedAt: String(rel.published_at || ""),
      url: String(rel.html_url || ""),
      hasInstaller,
    };
  } catch {
    return null;
  }
}

function resolveGhToken(): Promise<string> {
  if (process.env.GH_TOKEN) return Promise.resolve(process.env.GH_TOKEN.trim());
  if (process.env.GITHUB_TOKEN) return Promise.resolve(process.env.GITHUB_TOKEN.trim());
  return new Promise((resolve) => {
    execFile("gh", ["auth", "token"], { timeout: 3_000, windowsHide: true }, (err, stdout) => {
      if (err) resolve("");
      else resolve(String(stdout ?? "").trim());
    });
  });
}

async function buildGithubHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "bb-plugin-github-radar/0.1.2",
  };
  const token = await resolveGhToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function loadSeenIds(): Promise<Set<string>> {
  try {
    const raw = (await readFile(SEEN_PATH, "utf8")).replace(/^\uFEFF/, "");
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    // Seed from existing feed once so already-displayed repos aren't immediately repeated
    try {
      const feed = await loadRadarFeed();
      return new Set(feed.items.map((i) => i.id));
    } catch {
      return new Set();
    }
  }
}

async function saveSeenIds(ids: Set<string>): Promise<void> {
  await ensureDir();
  const trimmed = [...ids].slice(-600);
  await writeFile(SEEN_PATH, JSON.stringify(trimmed, null, 2), "utf8");
}

export async function resetSeenIds(): Promise<{ ok: boolean }> {
  await ensureDir();
  await writeFile(SEEN_PATH, "[]", "utf8");
  return { ok: true };
}

function resolveTargetLang(cfg: RadarConfig): "ru" | "en" | "es" | "de" | "fr" | "zh" {
  if (cfg.language && cfg.language !== "auto") return cfg.language;
  const sysLocale =
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().locale || "en" : "en";
  if (/^ru\b/i.test(sysLocale)) return "ru";
  if (/^es\b/i.test(sysLocale)) return "es";
  if (/^de\b/i.test(sysLocale)) return "de";
  if (/^fr\b/i.test(sysLocale)) return "fr";
  if (/^zh\b/i.test(sysLocale)) return "zh";
  return "en";
}

async function loadTranslationCache(): Promise<Record<string, string>> {
  try {
    const raw = (await readFile(TRANSLATIONS_PATH, "utf8")).replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function saveTranslationCache(cache: Record<string, string>): Promise<void> {
  try {
    const keys = Object.keys(cache);
    const trimmed: Record<string, string> = {};
    for (const k of keys.slice(-800)) {
      trimmed[k] = cache[k]!;
    }
    await ensureDir();
    await writeFile(TRANSLATIONS_PATH, JSON.stringify(trimmed, null, 2), "utf8");
  } catch {
    // ignore cache write errors
  }
}

function needsTranslation(text: string, targetLang: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (targetLang === "ru") {
    const cyr = (clean.match(/[а-яёА-ЯЁ]/g) || []).length;
    const latOrCjk = (clean.match(/[a-zA-Z\u4e00-\u9fff]/g) || []).length;
    // Skip if already predominantly Russian
    if (cyr > 10 && cyr >= latOrCjk) return false;
    return true;
  }
  if (targetLang === "en") {
    const nonAscii = (clean.match(/[\u0400-\u04ff\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    return nonAscii > 2;
  }
  return true;
}

async function translateSingle(
  text: string,
  targetLang: string,
  cache: Record<string, string>,
): Promise<string> {
  const clean = text.trim();
  if (!needsTranslation(clean, targetLang)) return "";
  const cacheKey = `${targetLang}:${clean.slice(0, 260)}`;
  if (cache[cacheKey]) return cache[cacheKey]!;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const url =
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(clean.slice(0, 600))}`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return "";
    const json = (await resp.json()) as unknown[];
    if (!Array.isArray(json?.[0])) return "";
    const translated = (json[0] as unknown[][])
      .map((part) => (Array.isArray(part) && typeof part[0] === "string" ? part[0] : ""))
      .join("")
      .trim();
    if (translated && translated.toLowerCase() !== clean.toLowerCase()) {
      cache[cacheKey] = translated;
      return translated;
    }
    return "";
  } catch {
    return "";
  }
}

async function translateItems(items: RadarItem[], cfg: RadarConfig): Promise<void> {
  const targetLang = resolveTargetLang(cfg);
  const targets = items.filter((it) => !it.summaryRu && it.description);
  if (targets.length === 0) return;

  const cache = await loadTranslationCache();
  let changed = false;
  const BATCH = 5;
  for (let i = 0; i < targets.length; i += BATCH) {
    const slice = targets.slice(i, i + BATCH);
    await Promise.all(
      slice.map(async (item) => {
        const before = Object.keys(cache).length;
        const translated = await translateSingle(item.description, targetLang, cache);
        if (translated) {
          item.summaryRu = translated;
          if (Object.keys(cache).length !== before) changed = true;
        }
      }),
    );
  }
  if (changed) {
    await saveTranslationCache(cache);
  }
}

/**
 * Extracts a normalized cluster key when a repo looks like a clone/alternative
 * of a trending product (e.g. "openSkydive", "open-skydive", "localdive", "opensky").
 * Keeps only the single highest-starred repo per cluster.
 */
function detectClusterKey(item: RadarItem): string {
  const hay = `${item.name} ${item.description}`.toLowerCase();
  const altMatch = hay.match(
    /(?:alternative\s+to|clone\s+of|inspired\s+by|replacement\s+for)\s+(?:openai\s+|google\s+|microsoft\s+|meta\s+|apple\s+|anthropic\s+)?([a-z][a-z0-9-]{3,24})/i,
  );
  if (altMatch && altMatch[1]) {
    return `alt:${altMatch[1].replace(/[^a-z0-9]/g, "")}`;
  }
  const cleanName = item.name.toLowerCase().replace(/^(open|local|star|my|mini|lite|free|nano)[-_]?/, "");
  const normName = cleanName.replace(/[^a-z0-9]/g, "");
  if (normName.length >= 5) {
    return `name:${normName}`;
  }
  return `repo:${item.id.toLowerCase()}`;
}

function dedupeByTopicCluster(items: RadarItem[]): RadarItem[] {
  const byCluster = new Map<string, RadarItem>();
  for (const item of items) {
    const key = detectClusterKey(item);
    const prev = byCluster.get(key);
    if (!prev) {
      byCluster.set(key, item);
      continue;
    }
    // Keep the strongest candidate (higher stars, then higher score)
    if (item.stars > prev.stars || (item.stars === prev.stars && item.score > prev.score)) {
      byCluster.set(key, item);
    }
  }
  return [...byCluster.values()];
}

export async function refreshRadarFeed(): Promise<{ ok: boolean; feed: RadarFeedFile; error: string }> {
  const [cfg, taste, seenHistory, headers] = await Promise.all([
    loadConfig(),
    loadTasteProfile(),
    loadSeenIds(),
    buildGithubHeaders(),
  ]);

  const sinceDate = new Date(Date.now() - cfg.days * 86_400_000).toISOString().slice(0, 10);
  const starRange = `${cfg.minStars}..${Math.max(cfg.minStars, cfg.maxStars)}`;
  const forkClause = cfg.minForks > 0 ? ` forks:>=${cfg.minForks}` : "";

  const queries: string[] = [];
  if (cfg.includeTopics.length > 0) {
    for (const topic of cfg.includeTopics.slice(0, 3)) {
      queries.push(`created:>${sinceDate} stars:${starRange}${forkClause} topic:${topic} fork:false archived:false`);
    }
  } else {
    const mid = Math.min(250, Math.max(cfg.minStars + 1, Math.floor(cfg.maxStars / 4)));
    if (cfg.minStars < mid && cfg.maxStars > mid) {
      queries.push(`created:>${sinceDate} stars:${cfg.minStars}..${mid}${forkClause} fork:false archived:false`);
      queries.push(`created:>${sinceDate} stars:${mid}..${cfg.maxStars}${forkClause} fork:false archived:false`);
    } else {
      queries.push(`created:>${sinceDate} stars:${starRange}${forkClause} fork:false archived:false`);
    }
  }

  const ghSort = cfg.sortBy === "stars" ? "stars" : cfg.sortBy === "forks" ? "forks" : "updated";
  const excludeLower = cfg.excludeTopics.map((x) => x.toLowerCase());
  const seen = new Set<string>();
  const rawList: RadarItem[] = [];

  try {
    for (const q of queries) {
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=${ghSort}&order=desc&per_page=25`;
      const resp = await fetch(url, { headers });
      if (!resp.ok) {
        if (resp.status === 403) {
          throw new Error("GitHub API rate limit reached. Try again in a minute.");
        }
        continue;
      }
      const data = (await resp.json()) as any;
      const items = Array.isArray(data?.items) ? data.items : [];
      for (const r of items) {
        const id = String(r.full_name || "");
        if (!id || seen.has(id)) continue;
        if (taste.reactions[id]?.reaction) continue;
        if (cfg.hideSeen && seenHistory.has(id)) continue;
        const desc = String(r.description || "").trim();
        if (desc.length < 12 || Number(r.size || 0) < 20) continue;
        if (DEFAULT_NOISE_RE.test(String(r.name || ""))) continue;

        const topics: string[] = Array.isArray(r.topics) ? r.topics.map(String) : [];
        const hay = `${id} ${desc} ${topics.join(" ")}`.toLowerCase();
        if (excludeLower.some((ex) => ex && hay.includes(ex))) continue;

        seen.add(id);
        const lang = String(r.language || "");
        let score = 10;
        if (lang && taste.preferredLanguages[lang.toLowerCase()]) {
          score += Math.min(taste.preferredLanguages[lang.toLowerCase()] * 4, 20);
        }
        for (const t of topics) {
          const tl = t.toLowerCase();
          if (taste.preferredTopics[tl]) score += Math.min(taste.preferredTopics[tl] * 5, 25);
          if (taste.avoidTopics[tl]) score -= Math.min(taste.avoidTopics[tl] * 5, 25);
        }
        if (r.homepage) score += 3;
        const stars = Number(r.stargazers_count || 0);
        // Favor genuinely fresh, low-star gems in the main Radar feed
        if (stars <= 150) score += 8;
        else if (stars <= 500) score += 3;
        else if (stars > 1200) score -= 4;

        rawList.push({
          id,
          fullName: id,
          name: String(r.name || ""),
          owner: String(r.owner?.login || ""),
          url: String(r.html_url || ""),
          description: desc,
          summaryRu: "",
          hookIdea: "",
          language: lang,
          stars,
          forks: Number(r.forks_count || 0),
          topics,
          createdAt: String(r.created_at || ""),
          pushedAt: String(r.pushed_at || ""),
          latestRelease: null,
          maturity: "prototype",
          source: "radar-fetch",
          score,
        });
      }
    }

    const dedupedList = dedupeByTopicCluster(rawList);
    dedupedList.sort((a, b) => {
      if (cfg.sortBy === "stars") return b.stars - a.stars;
      if (cfg.sortBy === "forks") return b.forks - a.forks;
      if (cfg.sortBy === "updated") return b.pushedAt.localeCompare(a.pushedAt);
      if (b.score !== a.score) return b.score - a.score;
      return b.pushedAt.localeCompare(a.pushedAt);
    });

    const selected = dedupedList.slice(
      0,
      cfg.onlyWithRelease ? Math.min(dedupedList.length, cfg.limit * 2) : cfg.limit,
    );
    const enriched: RadarItem[] = [];
    for (const item of selected) {
      const rel = await fetchLatestRelease(item.fullName, headers);
      if (rel) {
        item.latestRelease = rel;
        item.maturity = "ready";
      }
      if (cfg.onlyWithRelease && item.maturity !== "ready") continue;
      enriched.push(item);
      if (enriched.length >= cfg.limit) break;
    }

    if (enriched.length === 0) {
      const existing = await loadRadarFeed();
      return {
        ok: false,
        feed: existing,
        error:
          "No new unique repositories matched current filters (try clearing seen history or relaxing filters in Settings).",
      };
    }

    // Translate descriptions to user's configured language (cached locally)
    await translateItems(enriched, cfg);

    // Record newly shown repos so they don't repeat on future refreshes
    for (const item of enriched) {
      seenHistory.add(item.id);
    }
    await saveSeenIds(seenHistory);

    const feed: RadarFeedFile = {
      updatedAt: new Date().toISOString(),
      mode: "radar-fetch",
      items: enriched,
    };
    await ensureDir();
    await writeFile(FEED_PATH, JSON.stringify(feed, null, 2), "utf8");
    return { ok: true, feed, error: "" };
  } catch (err) {
    const existing = await loadRadarFeed();
    return {
      ok: false,
      feed: existing,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchHypeRepos(): Promise<{ items: RadarItem[]; updatedAt: string }> {
  const [cfg, headers] = await Promise.all([loadConfig(), buildGithubHeaders()]);
  const sinceDate = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const excludeLower = cfg.excludeTopics.map((x) => x.toLowerCase());
  const q = `created:>${sinceDate} stars:>=100 fork:false archived:false`;
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=30`;
  const collected: RadarItem[] = [];
  try {
    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      return { items: [], updatedAt: new Date().toISOString() };
    }
    const data = (await resp.json()) as any;
    const items = Array.isArray(data?.items) ? data.items : [];
    for (const r of items) {
      const id = String(r.full_name || "");
      const desc = String(r.description || "").trim();
      if (!id || desc.length < 10) continue;
      if (DEFAULT_NOISE_RE.test(String(r.name || ""))) continue;
      const topics: string[] = Array.isArray(r.topics) ? r.topics.map(String) : [];
      const hay = `${id} ${desc} ${topics.join(" ")}`.toLowerCase();
      if (excludeLower.some((ex) => ex && hay.includes(ex))) continue;
      collected.push({
        id,
        fullName: id,
        name: String(r.name || ""),
        owner: String(r.owner?.login || ""),
        url: String(r.html_url || ""),
        description: desc,
        summaryRu: "",
        hookIdea: "",
        language: String(r.language || ""),
        stars: Number(r.stargazers_count || 0),
        forks: Number(r.forks_count || 0),
        topics,
        createdAt: String(r.created_at || ""),
        pushedAt: String(r.pushed_at || ""),
        latestRelease: null,
        maturity: "prototype",
        source: "radar-fetch",
        score: Number(r.stargazers_count || 0),
      });
    }
  } catch {}
  const deduped = dedupeByTopicCluster(collected)
    .sort((a, b) => b.stars - a.stars)
    .slice(0, 18);
  await translateItems(deduped, cfg);
  return { items: deduped, updatedAt: new Date().toISOString() };
}

export async function fetchWatchedUsersRepos(): Promise<{ items: RadarItem[]; updatedAt: string }> {
  const cfg = await loadConfig();
  if (cfg.watchedUsers.length === 0) {
    return { items: [], updatedAt: new Date().toISOString() };
  }
  const headers = await buildGithubHeaders();
  const collected: RadarItem[] = [];
  const seenWatched = new Set<string>();

  for (const user of cfg.watchedUsers) {
    try {
      const resp = await fetch(
        `https://api.github.com/users/${encodeURIComponent(user)}/repos?type=all&sort=pushed&per_page=15`,
        { headers },
      );
      if (!resp.ok) continue;
      const repos = (await resp.json()) as any[];
      if (!Array.isArray(repos)) continue;
      let relChecked = 0;
      for (const r of repos) {
        const rid = String(r.full_name || "");
        if (!rid || seenWatched.has(rid)) continue;
        seenWatched.add(rid);
        const topics: string[] = Array.isArray(r.topics) ? r.topics.map(String) : [];
        if (r.fork && !topics.includes("fork")) topics.unshift("fork");
        let latestRelease: RadarRelease | null = null;
        let maturity: RadarMaturity = "prototype";
        if (!r.fork && relChecked < 6) {
          relChecked++;
          latestRelease = await fetchLatestRelease(String(r.full_name), headers);
          if (latestRelease) maturity = "ready";
        }
        collected.push({
          id: String(r.full_name),
          fullName: String(r.full_name),
          name: String(r.name),
          owner: String(r.owner?.login || user),
          url: String(r.html_url),
          description: String(r.description || ""),
          summaryRu: "",
          hookIdea: "",
          language: String(r.language || ""),
          stars: Number(r.stargazers_count || 0),
          forks: Number(r.forks_count || 0),
          topics,
          createdAt: String(r.created_at || ""),
          pushedAt: String(r.pushed_at || ""),
          latestRelease,
          maturity,
          source: "radar-fetch",
          score: 0,
        });
      }
    } catch {
      // ignore per-user network error
    }
  }

  collected.sort((a, b) => b.pushedAt.localeCompare(a.pushedAt));
  await translateItems(collected, cfg);
  return { items: collected, updatedAt: new Date().toISOString() };
}

export function openExternalUrl(url: string): Promise<{ ok: boolean; error: string }> {
  if (!/^https?:\/\//i.test(url)) {
    return Promise.resolve({ ok: false, error: "Invalid URL" });
  }
  return new Promise((resolve) => {
    const cmd = process.platform === "win32" ? "cmd.exe" : process.platform === "darwin" ? "open" : "xdg-open";
    const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
    execFile(cmd, args, { windowsHide: true, timeout: 8_000 }, (err) => {
      if (err) resolve({ ok: false, error: err.message });
      else resolve({ ok: true, error: "" });
    });
  });
}

export async function startRadarChat(
  input: {
    fullName: string;
    url: string;
    stars?: number;
    language?: string;
    description?: string;
    summaryRu?: string;
    releaseTag?: string;
    releaseUrl?: string;
    projectId?: string;
  },
  bbSdk?: {
    projects?: { list(opts?: { includePersonal?: boolean }): Promise<Array<{ id: string }>> };
    threads?: {
      spawn(args: {
        projectId: string;
        environment: { type: "project-default" };
        input: Array<{ type: "text"; text: string; mentions: [] }>;
        title?: string;
      }): Promise<{ id: string }>;
      send?(args: {
        threadId: string;
        mode?: "auto" | "queue" | "steer";
        input: Array<{ type: "text"; text: string; mentions: [] }>;
      }): Promise<unknown>;
    };
  },
): Promise<{ ok: boolean; threadId: string; error: string }> {
  const cfg = await loadConfig();
  const sysLocale =
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().locale || "en" : "en";
  const resolvedLang =
    cfg.language && cfg.language !== "auto"
      ? cfg.language
      : /^ru\b/i.test(sysLocale)
        ? "ru"
        : /^es\b/i.test(sysLocale)
          ? "es"
          : /^de\b/i.test(sysLocale)
            ? "de"
            : /^fr\b/i.test(sysLocale)
              ? "fr"
              : /^zh\b/i.test(sysLocale)
                ? "zh"
                : "en";

  const langNames: Record<string, string> = {
    ru: "Russian",
    en: "English",
    es: "Spanish",
    de: "German",
    fr: "French",
    zh: "Chinese",
  };

  const promptLines =
    resolvedLang === "ru"
      ? [
          `Разбери этот репозиторий из GitHub Radar: **${input.fullName}** (${input.url})`,
          `★ ${input.stars ?? 0}${input.language ? ` · ${input.language}` : ""}${input.releaseTag ? ` · релиз ${input.releaseTag}` : " · ранний прототип"}`,
          input.summaryRu || input.description
            ? `Описание: ${input.summaryRu || input.description}`
            : "",
          input.releaseUrl ? `Релиз: ${input.releaseUrl}` : "",
          "",
          "Ответь на русском языке. Кратко разбери:",
          "1) Ключевые идеи/механики, которые стоит позаимствовать или форкнуть",
          "2) Готов ли проект к установке/тесту и какие есть нюансы",
          "3) Короткий хук/описание, если делиться проектом с другими",
        ].filter(Boolean)
      : [
          `Analyze this repository from GitHub Radar: **${input.fullName}** (${input.url})`,
          `★ ${input.stars ?? 0}${input.language ? ` · ${input.language}` : ""}${input.releaseTag ? ` · release ${input.releaseTag}` : " · early prototype"}`,
          input.summaryRu || input.description
            ? `Description: ${input.summaryRu || input.description}`
            : "",
          input.releaseUrl ? `Release: ${input.releaseUrl}` : "",
          "",
          `Please respond in ${langNames[resolvedLang] || "English"} and cover:`,
          "1) Key ideas/mechanics worth borrowing or forking",
          "2) Whether it is ready to try/install and any caveats",
          "3) A short pitch/hook if sharing this project with others",
        ].filter(Boolean);
  const promptText = promptLines.join("\n");
  const title = `Radar: ${input.fullName}`.slice(0, 72);

  // If a dedicated pinned chat thread is configured, append the repo card straight into it
  const pinnedId = (cfg.pinnedChatThreadId || "").trim();
  if (pinnedId && bbSdk?.threads?.send) {
    try {
      await bbSdk.threads.send({
        threadId: pinnedId,
        mode: "auto",
        input: [{ type: "text", text: promptText, mentions: [] }],
      });
      return { ok: true, threadId: pinnedId, error: "" };
    } catch (err) {
      return {
        ok: false,
        threadId: "",
        error:
          err instanceof Error
            ? `Pinned chat error: ${err.message}`
            : `Pinned chat error: ${String(err)}`,
      };
    }
  }

  // Preferred path: use native BB SDK directly (works on every OS and user account, no `spawn bb` ENOENT)
  if (bbSdk?.threads?.spawn) {
    try {
      let targetProjectId =
        input.projectId && /^[a-zA-Z0-9_-]+$/.test(input.projectId) ? input.projectId : "";
      if (bbSdk.projects?.list) {
        const projects = await bbSdk.projects.list({ includePersonal: true });
        if (projects.length > 0) {
          const exists = targetProjectId && projects.some((p) => p.id === targetProjectId);
          if (!exists) {
            targetProjectId = projects[0]!.id;
          }
        }
      }
      if (!targetProjectId) {
        return { ok: false, threadId: "", error: "No available BB project found to start a chat." };
      }
      const spawned = await bbSdk.threads.spawn({
        projectId: targetProjectId,
        environment: { type: "project-default" },
        input: [{ type: "text", text: promptText, mentions: [] }],
        title,
      });
      if (spawned?.id) {
        return { ok: true, threadId: String(spawned.id), error: "" };
      }
      return { ok: false, threadId: "", error: "No thread ID returned" };
    } catch (err) {
      return {
        ok: false,
        threadId: "",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const tmpPromptPath = path.join(os.tmpdir(), `bb-radar-prompt-${Date.now()}.txt`);
  await writeFile(tmpPromptPath, promptText, "utf8");

  const { cmd, prefixArgs } = resolveBbCmd();
  const project =
    input.projectId && /^[a-zA-Z0-9_-]+$/.test(input.projectId) ? input.projectId : "proj_personal";

  return new Promise((resolve) => {
    execFile(
      cmd,
      [
        ...prefixArgs,
        "thread",
        "spawn",
        "--project",
        project,
        "--title",
        title,
        "--prompt-file",
        tmpPromptPath,
        "--json",
      ],
      { timeout: 25_000, maxBuffer: 1024 * 1024, windowsHide: true },
      async (error, stdout, stderr) => {
        try {
          await unlink(tmpPromptPath);
        } catch {}
        if (error) {
          resolve({
            ok: false,
            threadId: "",
            error: String(stderr || error.message || "Failed to spawn thread").trim(),
          });
          return;
        }
        try {
          const text = String(stdout ?? "");
          const idx = text.indexOf("{");
          const parsed = JSON.parse(idx >= 0 ? text.slice(idx) : text);
          if (parsed?.id) {
            resolve({ ok: true, threadId: String(parsed.id), error: "" });
          } else {
            resolve({ ok: false, threadId: "", error: parsed?.error?.message || "No thread ID returned" });
          }
        } catch (err) {
          resolve({ ok: false, threadId: "", error: String(err) });
        }
      },
    );
  });
}

export async function createPinnedRadarThread(bbSdk?: {
  projects?: { list(opts?: { includePersonal?: boolean }): Promise<Array<{ id: string }>> };
  threads?: {
    spawn(args: {
      projectId: string;
      environment: { type: "project-default" };
      input: Array<{ type: "text"; text: string; mentions: [] }>;
      title?: string;
    }): Promise<{ id: string }>;
  };
}): Promise<{ ok: boolean; threadId: string; config: RadarConfig; error: string }> {
  const cfg = await loadConfig();
  if (!bbSdk?.threads?.spawn) {
    return { ok: false, threadId: "", config: cfg, error: "BB SDK threads.spawn is unavailable." };
  }
  try {
    let targetProjectId = "";
    if (bbSdk.projects?.list) {
      const projects = await bbSdk.projects.list({ includePersonal: true });
      if (projects.length > 0) targetProjectId = projects[0]!.id;
    }
    if (!targetProjectId) {
      return { ok: false, threadId: "", config: cfg, error: "No available BB project found." };
    }
    const lang = resolveTargetLang(cfg);
    const title = "Open Source · GitHub Radar";
    const intro =
      lang === "ru"
        ? "Это закреплённый чат для разбора open-source приложений из **GitHub Radar**. Все карточки по кнопке «В чат» будут прилетать сюда — здесь удобно обсуждать, как они работают, чем полезны и стоит ли их ставить или форкать."
        : "This is your dedicated thread for analyzing open-source apps from **GitHub Radar**. Every repo sent via the Chat button will land here.";
    const spawned = await bbSdk.threads.spawn({
      projectId: targetProjectId,
      environment: { type: "project-default" },
      input: [{ type: "text", text: intro, mentions: [] }],
      title,
    });
    if (!spawned?.id) {
      return { ok: false, threadId: "", config: cfg, error: "No thread ID returned." };
    }
    const updated = await saveConfig({ pinnedChatThreadId: String(spawned.id) });
    return { ok: true, threadId: String(spawned.id), config: updated, error: "" };
  } catch (err) {
    return {
      ok: false,
      threadId: "",
      config: cfg,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Posts a formatted repository card to Telegram using Blind Vault zero-knowledge runner
 * (`bb blind-vault run --with <KEY> -- node -e ...`). Never reads raw tokens!
 */
export async function postToTelegramViaBlindVault(input: {
  fullName: string;
  url: string;
  stars?: number;
  language?: string;
  description?: string;
  summaryRu?: string;
  hookIdea?: string;
  releaseTag?: string;
  releaseUrl?: string;
  hasInstaller?: boolean;
}): Promise<{ ok: boolean; channel: string; messageId: number; error: string }> {
  const cfg = await loadConfig();
  const channel = cfg.telegramChannel.trim();
  const directToken = (cfg.telegramBotToken || "").trim();
  const vaultKey = cfg.telegramVaultKey.trim();

  if (!channel || (!directToken && !vaultKey)) {
    return {
      ok: false,
      channel: channel || "",
      messageId: 0,
      error: "Configure Telegram channel/chat_id and Bot Token (or Blind Vault key) in GitHub Radar Settings first.",
    };
  }

  const lines: string[] = [
    `🔥 <b>${escapeHtml(input.fullName)}</b>  (★ ${input.stars ?? 0}${input.language ? ` · ${escapeHtml(input.language)}` : ""})`,
    input.releaseTag
      ? `📦 Release: <code>${escapeHtml(input.releaseTag)}</code>${input.hasInstaller ? " · installer available" : ""}`
      : "🧪 Early prototype / idea",
    "",
    escapeHtml(input.summaryRu || input.description || ""),
  ];
  if (input.hookIdea) {
    lines.push("", `🎬 <i>${escapeHtml(input.hookIdea)}</i>`);
  }
  lines.push("", `🔗 <a href="${escapeHtml(input.url)}">GitHub</a>`);
  if (input.releaseUrl) {
    lines.push(`⬇️ <a href="${escapeHtml(input.releaseUrl)}">Latest Release</a>`);
  }
  lines.push("", `#opensource #github ${channel.startsWith("@") ? channel : ""}`.trim());
  const htmlText = lines.join("\n");

  // Direct Bot API mode (no Blind Vault required)
  if (directToken) {
    try {
      const resp = await fetch(`https://api.telegram.org/bot${directToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: channel, text: htmlText, parse_mode: "HTML" }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        description?: string;
        result?: { message_id?: number };
      };
      if (json?.ok) {
        return { ok: true, channel, messageId: Number(json.result?.message_id || 0), error: "" };
      }
      return {
        ok: false,
        channel,
        messageId: 0,
        error: String(json?.description || `Telegram HTTP ${resp.status}`),
      };
    } catch (err) {
      return {
        ok: false,
        channel,
        messageId: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const tmpText = path.join(os.tmpdir(), `bb-radar-tg-${Date.now()}.html`);
  await writeFile(tmpText, htmlText, "utf8");

  const nodeCode = `
const fs = require("fs");
const token = process.env[${JSON.stringify(vaultKey)}] || "";
if (!token) { console.log(JSON.stringify({ ok: false, error: "Secret env missing" })); process.exit(1); }
const text = fs.readFileSync(${JSON.stringify(tmpText)}, "utf8");
fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ chat_id: ${JSON.stringify(channel)}, text, parse_mode: "HTML" })
}).then(r => r.json()).then(j => {
  if (j.ok) console.log(JSON.stringify({ ok: true, messageId: j.result?.message_id || 0 }));
  else { console.log(JSON.stringify({ ok: false, error: j.description || "Telegram error" })); process.exit(1); }
}).catch(e => { console.log(JSON.stringify({ ok: false, error: String(e) })); process.exit(1); });
`;
  const tmpScript = path.join(os.tmpdir(), `bb-radar-tg-${Date.now()}.cjs`);
  await writeFile(tmpScript, nodeCode, "utf8");

  const { cmd, prefixArgs } = resolveBbCmd();
  return new Promise((resolve) => {
    execFile(
      cmd,
      [...prefixArgs, "blind-vault", "run", "--with", vaultKey, "--", process.execPath, tmpScript],
      { timeout: 25_000, maxBuffer: 512 * 1024, windowsHide: true },
      async (error, stdout, stderr) => {
        try {
          await unlink(tmpText);
          await unlink(tmpScript);
        } catch {}
        const raw = String(stdout ?? "").trim();
        try {
          const idx = raw.indexOf("{");
          const parsed = JSON.parse(idx >= 0 ? raw.slice(idx) : raw);
          if (parsed?.ok) {
            resolve({ ok: true, channel, messageId: Number(parsed.messageId || 0), error: "" });
            return;
          }
          resolve({
            ok: false,
            channel,
            messageId: 0,
            error: String(parsed?.error || stderr || error?.message || "Telegram send failed"),
          });
        } catch {
          resolve({
            ok: false,
            channel,
            messageId: 0,
            error: String(stderr || raw || error?.message || "Telegram send failed"),
          });
        }
      },
    );
  });
}

// ---------------------------------------------------------------------------
// GitHub Reels Studio (Shorts / Reels generation)
// ---------------------------------------------------------------------------

export interface ShortsJobStatus {
  status: "running" | "done" | "error";
  repoId: string;
  fullName: string;
  jobDir: string;
  mp4Path?: string;
  logPath?: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

export interface YoutubeJobStatus {
  status: "running" | "done" | "error";
  repoId: string;
  fullName: string;
  studioUrl?: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

const shortsJobs = new Map<string, ShortsJobStatus>();
const youtubeJobs = new Map<string, YoutubeJobStatus>();

export function getShortsJobs(): Record<string, ShortsJobStatus> {
  return Object.fromEntries(shortsJobs.entries());
}

export function getYoutubeJobs(): Record<string, YoutubeJobStatus> {
  return Object.fromEntries(youtubeJobs.entries());
}

function resolveReelsStudioDir(configured?: string): string | null {
  const candidates: string[] = [];
  if (configured && configured.trim()) {
    candidates.push(configured.trim());
  }
  const home = os.homedir();
  candidates.push(path.join(home, "github-reels-studio"));
  const wsRoot = path.join(home, ".bb", "plugins", "environment-personal-workspace", "host-data", "workspaces");
  if (existsSync(wsRoot)) {
    try {
      for (const entry of readdirSync(wsRoot)) {
        candidates.push(path.join(wsRoot, entry, "github-reels-studio"));
      }
    } catch {}
  }
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "generate.py"))) {
      return dir;
    }
  }
  return null;
}

function resolveMusicTrack(musicPath?: string): string | null {
  const raw = (musicPath || "").trim();
  if (!raw) return null;
  const entries = raw
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  const MIN_BYTES = 1 * 1024 * 1024;
  const MAX_BYTES = 80 * 1024 * 1024;
  const pool: string[] = [];

  for (const entry of entries) {
    if (!existsSync(entry)) continue;
    try {
      const st = statSync(entry);
      if (st.isFile()) {
        pool.push(entry);
        continue;
      }
      if (st.isDirectory()) {
        for (const f of readdirSync(entry)) {
          if (!/\.(mp3|wav|flac|m4a|ogg)$/i.test(f)) continue;
          const full = path.join(entry, f);
          try {
            const sz = statSync(full).size;
            if (sz >= MIN_BYTES && sz <= MAX_BYTES) pool.push(full);
          } catch {}
        }
      }
    } catch {}
  }

  if (pool.length > 0) {
    return pool[Math.floor(Math.random() * pool.length)];
  }
  return null;
}

export function openLocalPath(targetPath: string): Promise<{ ok: boolean; error: string }> {
  const clean = (targetPath || "").trim();
  if (!clean || !existsSync(clean)) {
    return Promise.resolve({ ok: false, error: "File or folder not found" });
  }
  return new Promise((resolve) => {
    const cmd = process.platform === "win32" ? "cmd.exe" : process.platform === "darwin" ? "open" : "xdg-open";
    const args = process.platform === "win32" ? ["/c", "start", "", clean] : [clean];
    execFile(cmd, args, { windowsHide: true, timeout: 8_000 }, (err) => {
      if (err) resolve({ ok: false, error: err.message });
      else resolve({ ok: true, error: "" });
    });
  });
}

export async function generateShortsForRepo(
  input: { id: string; fullName: string; url: string },
  onUpdate: () => void,
): Promise<{ ok: boolean; status: string; jobDir: string; mp4Path: string; error: string }> {
  const existing = shortsJobs.get(input.id);
  if (existing?.status === "running") {
    return { ok: true, status: "running", jobDir: existing.jobDir, mp4Path: "", error: "" };
  }

  const cfg = await loadConfig();
  const studioDir = resolveReelsStudioDir(cfg.reelsStudioDir);
  if (!studioDir) {
    return {
      ok: false,
      status: "error",
      jobDir: "",
      mp4Path: "",
      error: "github-reels-studio not found. Set its folder path in Settings.",
    };
  }

  const venvPyWin = path.join(studioDir, ".venv", "Scripts", "python.exe");
  const venvPyPosix = path.join(studioDir, ".venv", "bin", "python");
  const pythonExe = existsSync(venvPyWin)
    ? venvPyWin
    : existsSync(venvPyPosix)
      ? venvPyPosix
      : "python";

  const repoSlug = (input.fullName.split("/")[1] || input.fullName).toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  const jobDir = path.join(studioDir, "jobs", repoSlug);
  const mp4Path = path.join(jobDir, `${repoSlug}.mp4`);
  const logPath = path.join(jobDir, "studio.log");
  await mkdir(jobDir, { recursive: true });

  const args = [
    path.join(studioDir, "generate.py"),
    input.url,
    "--job",
    `jobs/${repoSlug}`,
    "--theme",
    "obsidian-wine",
    "--fps",
    "30",
  ];
  const musicTrack = resolveMusicTrack(cfg.reelsMusicPath);
  if (musicTrack) {
    args.push("--music", musicTrack);
  }

  shortsJobs.set(input.id, {
    status: "running",
    repoId: input.id,
    fullName: input.fullName,
    jobDir,
    logPath,
    startedAt: new Date().toISOString(),
  });
  onUpdate();

  const logStream = createWriteStream(logPath, { flags: "w" });
  const child = spawn(pythonExe, args, {
    cwd: studioDir,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let tailErr = "";
  child.stdout?.on("data", (chunk) => {
    logStream.write(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    logStream.write(chunk);
    tailErr = (tailErr + String(chunk)).slice(-600);
  });

  child.on("error", (err) => {
    logStream.end();
    shortsJobs.set(input.id, {
      status: "error",
      repoId: input.id,
      fullName: input.fullName,
      jobDir,
      logPath,
      error: err.message,
      startedAt: shortsJobs.get(input.id)?.startedAt || new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    });
    onUpdate();
  });

  child.on("close", (code) => {
    logStream.end();
    if (code === 0 && existsSync(mp4Path)) {
      shortsJobs.set(input.id, {
        status: "done",
        repoId: input.id,
        fullName: input.fullName,
        jobDir,
        mp4Path,
        logPath,
        startedAt: shortsJobs.get(input.id)?.startedAt || new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
    } else {
      shortsJobs.set(input.id, {
        status: "error",
        repoId: input.id,
        fullName: input.fullName,
        jobDir,
        logPath,
        error: tailErr.trim() || `Exit code ${code}`,
        startedAt: shortsJobs.get(input.id)?.startedAt || new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
    }
    onUpdate();
  });

  return { ok: true, status: "running", jobDir, mp4Path: "", error: "" };
}

export async function uploadYoutubeForRepo(
  input: {
    id: string;
    fullName: string;
    url: string;
    summaryRu?: string;
    description?: string;
    language?: string;
    releaseTag?: string;
    releaseUrl?: string;
  },
  onUpdate: () => void,
): Promise<{ ok: boolean; status: string; studioUrl: string; error: string }> {
  const existing = youtubeJobs.get(input.id);
  if (existing?.status === "running") {
    return { ok: true, status: "running", studioUrl: "", error: "" };
  }

  const cfg = await loadConfig();
  const studioDir = resolveReelsStudioDir(cfg.reelsStudioDir);
  if (!studioDir) {
    return { ok: false, status: "error", studioUrl: "", error: "github-reels-studio not found" };
  }

  const repoSlug = (input.fullName.split("/")[1] || input.fullName).toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  const jobDir = path.join(studioDir, "jobs", repoSlug);
  const namedMp4 = path.join(jobDir, `${repoSlug}.mp4`);
  const legacyMp4 = path.join(jobDir, "final.mp4");
  const mp4Path = shortsJobs.get(input.id)?.mp4Path || (existsSync(namedMp4) ? namedMp4 : legacyMp4);
  if (!existsSync(mp4Path)) {
    return { ok: false, status: "error", studioUrl: "", error: "Generate Shorts MP4 first" };
  }

  const uploadScript = path.join(os.homedir(), ".bb", "youtube-hub", "youtube_upload.py");
  if (!existsSync(uploadScript)) {
    return { ok: false, status: "error", studioUrl: "", error: "youtube_upload.py not found in ~/.bb/youtube-hub" };
  }

  const venvPyWin = path.join(studioDir, ".venv", "Scripts", "python.exe");
  const venvPyPosix = path.join(studioDir, ".venv", "bin", "python");
  const pythonExe = existsSync(venvPyWin) ? venvPyWin : existsSync(venvPyPosix) ? venvPyPosix : "python";

  const repoName = input.fullName.split("/")[1] || input.fullName;
  const summary = (input.summaryRu || input.description || "").trim();
  const titleBase = summary ? `${repoName} — ${summary.split(/[.!?]/)[0]}` : `${input.fullName} — Open Source обзор`;
  const title = `${titleBase.slice(0, 90)} #shorts`;

  const tgChannel = (cfg.telegramChannel || "").trim();
  const tgUrl = tgChannel.startsWith("@")
    ? `https://t.me/${tgChannel.slice(1)}`
    : tgChannel.startsWith("http")
      ? tgChannel
      : "";

  const descLines = [
    summary || `${input.fullName} — open-source project on GitHub.`,
    "",
    `🔗 GitHub: ${input.url}`,
    input.releaseUrl ? `📦 Release ${input.releaseTag || ""}: ${input.releaseUrl}` : "",
    tgUrl ? `✈️ Telegram: ${tgUrl}` : "",
    "",
    `#opensource #github ${input.language ? `#${input.language.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, "")}` : ""} #shorts`.trim(),
  ].filter(Boolean);

  const descPath = path.join(jobDir, "yt_desc.txt");
  await writeFile(descPath, descLines.join("\n"), "utf8");

  youtubeJobs.set(input.id, {
    status: "running",
    repoId: input.id,
    fullName: input.fullName,
    startedAt: new Date().toISOString(),
  });
  onUpdate();

  const child = spawn(
    pythonExe,
    [
      uploadScript,
      "--video",
      mp4Path,
      "--title",
      title,
      "--description-file",
      descPath,
      "--privacy",
      "private",
      "--visible",
    ],
    { cwd: path.dirname(uploadScript), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );

  let outBuf = "";
  let errBuf = "";
  child.stdout?.on("data", (c) => {
    outBuf += String(c);
  });
  child.stderr?.on("data", (c) => {
    errBuf = (errBuf + String(c)).slice(-600);
  });

  child.on("error", (err) => {
    youtubeJobs.set(input.id, {
      status: "error",
      repoId: input.id,
      fullName: input.fullName,
      error: err.message,
      startedAt: youtubeJobs.get(input.id)?.startedAt || new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    });
    onUpdate();
  });

  child.on("close", (code) => {
    const defaultStudioUrl = (cfg.youtubeStudioUrl || "").trim() || "https://studio.youtube.com";
    let parsedOk = code === 0;
    let studioUrl = defaultStudioUrl;
    let errMsg = errBuf.trim() || `Exit code ${code}`;
    try {
      const idx = outBuf.lastIndexOf("{");
      if (idx >= 0) {
        const j = JSON.parse(outBuf.slice(idx));
        parsedOk = Boolean(j?.ok);
        if (j?.url) studioUrl = String(j.url);
        if (j?.error) errMsg = String(j.error);
      }
    } catch {}

    if (parsedOk) {
      youtubeJobs.set(input.id, {
        status: "done",
        repoId: input.id,
        fullName: input.fullName,
        studioUrl,
        startedAt: youtubeJobs.get(input.id)?.startedAt || new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
    } else {
      youtubeJobs.set(input.id, {
        status: "error",
        repoId: input.id,
        fullName: input.fullName,
        error: errMsg,
        startedAt: youtubeJobs.get(input.id)?.startedAt || new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
    }
    onUpdate();
  });

  return { ok: true, status: "running", studioUrl: "", error: "" };
}
