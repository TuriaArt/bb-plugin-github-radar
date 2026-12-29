// bb-plugin-github-radar — Bilingual (RU/EN) Frontend UI (Nav Panel + Bento Widget).
// Fully configurable discovery rules, taste-learning reactions, watched GitHub accounts,
// 1-click AI thread creation, and optional zero-knowledge Telegram publishing via Blind Vault.

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { definePluginApp, useBbNavigate, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type {
  RadarConfig,
  RadarFeedFile,
  RadarItem,
  RadarReactionType,
  RadarTasteProfile,
  ShortsJobStatus,
  YoutubeJobStatus,
  rpcContract,
} from "./server";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type RadarTab = "radar" | "hype" | "watched" | "save" | "fork" | "all" | "settings";
type QuickFilter = "all" | "ready" | "prototype" | "low-stars";

const IS_RU =
  typeof navigator !== "undefined" && /^ru\b/i.test(navigator.language || "");

const T = IS_RU
  ? {
      radar: "Радар",
      hype: "🔥 На хайпе",
      watched: "👤 Свои",
      defaultSave: "В контент",
      fork: "🔧 Механика",
      all: "Все",
      settings: "⚙️ Настройки",
      refresh: "↻ Обновить",
      refreshing: "Ищу...",
      filterAll: "Все",
      filterReady: "Есть релиз",
      filterProto: "⚡ Свежачок",
      searchPlaceholder: "Поиск...",
      tastePrefix: "Твой вкус:",
      release: "Релиз",
      installer: "установщик",
      prototype: "Прототип / идея",
      skip: "👎 Мимо",
      toChannel: "✈️ В канал",
      sending: "Шлю...",
      toChat: "💬 В чат",
      creating: "Создаю...",
      shorts: "🎬 Shorts",
      shortsRunning: "⏳ Рендер...",
      shortsReady: "▶ Shorts MP4",
      shortsError: "⚠ Shorts",
      ytUpload: "📤 YouTube",
      ytRunning: "⏳ YouTube...",
      ytReady: "📺 В Studio",
      ytError: "⚠ YouTube",
      releaseLink: "Релиз ↗",
      emptyRadar: "Лента пуста. Нажмите «↻ Обновить» или настройте фильтры во вкладке ⚙️ Настройки.",
      emptyWatched: "Добавьте аккаунты GitHub во вкладке ⚙️ Настройки (поле «Отслеживаемые аккаунты»).",
      emptyFilter: "Ничего не найдено под текущий фильтр.",
      loading: "Загружаю радар...",
      saveSettings: "Сохранить и обновить",
      resetTaste: "Сбросить вкус",
      savedToast: "Настройки сохранены!",
      postedToast: "Опубликовано в",
      shareManual: "✈️ Переслать вручную в Telegram",
      copyAndOpen: "📋 Пост в буфер + открыть канал",
      openGithub: "🔗 Открыть на GitHub",
      discussChat: "💬 Разобрать в чате BB",
      postToChannel: "🚀 Опубликовать в канал",
    }
  : {
      radar: "Radar",
      hype: "🔥 Trending",
      watched: "👤 Watched",
      defaultSave: "Content",
      fork: "🔧 Fork / Idea",
      all: "All",
      settings: "⚙️ Settings",
      refresh: "↻ Refresh",
      refreshing: "Fetching...",
      filterAll: "All",
      filterReady: "Has release",
      filterProto: "⚡ Fresh",
      searchPlaceholder: "Search...",
      tastePrefix: "Your taste:",
      release: "Release",
      installer: "installer",
      prototype: "Prototype / idea",
      skip: "👎 Skip",
      toChannel: "✈️ Post",
      sending: "Sending...",
      toChat: "💬 Chat",
      creating: "Opening...",
      shorts: "🎬 Shorts",
      shortsRunning: "⏳ Rendering...",
      shortsReady: "▶ Shorts MP4",
      shortsError: "⚠ Shorts",
      ytUpload: "📤 YouTube",
      ytRunning: "⏳ YouTube...",
      ytReady: "📺 Studio",
      ytError: "⚠ YouTube",
      releaseLink: "Release ↗",
      emptyRadar: "Feed is empty. Click Refresh or adjust your rules in ⚙️ Settings.",
      emptyWatched: "Add GitHub usernames in ⚙️ Settings (Watched GitHub accounts).",
      emptyFilter: "No repositories match this filter.",
      loading: "Loading radar...",
      saveSettings: "Save & Refresh",
      resetTaste: "Reset taste",
      savedToast: "Settings saved!",
      postedToast: "Posted to",
      shareManual: "✈️ Share via Telegram",
      copyAndOpen: "📋 Copy post & open channel",
      openGithub: "🔗 Open on GitHub",
      discussChat: "💬 Analyze in BB Chat",
      postToChannel: "🚀 Post to Telegram channel",
    };

function formatAge(iso: string): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return "";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return IS_RU ? `${mins}м назад` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return IS_RU ? `${hrs}ч назад` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return IS_RU ? `${days}д назад` : `${days}d ago`;
}

function GitHubRadarView({
  compact = false,
  projectId,
}: {
  compact?: boolean;
  projectId?: string;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();

  const [config, setConfig] = useState<RadarConfig>({
    days: 14,
    minStars: 5,
    maxStars: 3000,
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
    hasTelegramBotToken: false,
    reelsStudioDir: "",
    reelsMusicPath: "",
    youtubeStudioUrl: "",
    protoFilterLabel: "",
  });
  const [feed, setFeed] = useState<RadarFeedFile>({ updatedAt: "", mode: "empty", items: [] });
  const [watched, setWatched] = useState<RadarItem[]>([]);
  const [hype, setHype] = useState<RadarItem[]>([]);
  const [hypeLoaded, setHypeLoaded] = useState(false);
  const [taste, setTaste] = useState<RadarTasteProfile>({
    updatedAt: "",
    reactions: {},
    preferredTopics: {},
    preferredLanguages: {},
    avoidTopics: {},
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [tab, setTab] = useState<RadarTab>("radar");
  const [filter, setFilter] = useState<QuickFilter>("all");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [spawningId, setSpawningId] = useState<string | null>(null);
  const [postingId, setPostingId] = useState<string | null>(null);
  const [shortsJobs, setShortsJobs] = useState<Record<string, ShortsJobStatus>>({});
  const [youtubeJobs, setYoutubeJobs] = useState<Record<string, YoutubeJobStatus>>({});
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; item: RadarItem } | null>(null);
  const [updateInfo, setUpdateInfo] = useState<{
    currentVersion: string;
    latestVersion: string;
    updateAvailable: boolean;
    releaseUrl: string;
    error: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  // Settings draft fields
  const [draft, setDraft] = useState({
    days: "14",
    minStars: "5",
    maxStars: "3000",
    minForks: "0",
    limit: "18",
    sortBy: "taste" as RadarConfig["sortBy"],
    onlyWithRelease: false,
    hideSeen: true,
    includeTopics: "",
    excludeTopics: "",
    watchedUsers: "",
    saveLabel: "",
    language: "auto" as RadarConfig["language"],
    pinnedChatThreadId: "",
    telegramChannel: "",
    telegramVaultKey: "",
    telegramBotToken: "",
    clearTelegramBotToken: false,
    reelsStudioDir: "",
    reelsMusicPath: "",
    youtubeStudioUrl: "",
    protoFilterLabel: "",
  });

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3400);
  };

  const syncDraftFromConfig = (c: RadarConfig) => {
    setDraft({
      days: String(c.days),
      minStars: String(c.minStars),
      maxStars: String(c.maxStars),
      minForks: String(c.minForks),
      limit: String(c.limit),
      sortBy: c.sortBy,
      onlyWithRelease: Boolean(c.onlyWithRelease),
      hideSeen: c.hideSeen === undefined ? true : Boolean(c.hideSeen),
      includeTopics: (c.includeTopics || []).join(", "),
      excludeTopics: (c.excludeTopics || []).join(", "),
      watchedUsers: (c.watchedUsers || []).join(", "),
      saveLabel: c.saveLabel || "",
      language: c.language || "auto",
      pinnedChatThreadId: c.pinnedChatThreadId || "",
      telegramChannel: c.telegramChannel || "",
      telegramVaultKey: c.telegramVaultKey || "",
      telegramBotToken: "",
      clearTelegramBotToken: false,
      reelsStudioDir: c.reelsStudioDir || "",
      reelsMusicPath: c.reelsMusicPath || "",
      youtubeStudioUrl: c.youtubeStudioUrl || "",
      protoFilterLabel: c.protoFilterLabel || "",
    });
  };

  const loadWatched = useCallback(async () => {
    try {
      const res = await rpc.call("radar_watched_repos", null);
      if (Array.isArray(res?.items)) setWatched(res.items as RadarItem[]);
    } catch {
      // ignore transient errors
    }
  }, [rpc]);

  const loadHype = useCallback(async () => {
    try {
      const res = await rpc.call("radar_hype_repos", null);
      if (Array.isArray(res?.items)) setHype(res.items as RadarItem[]);
      setHypeLoaded(true);
    } catch {
      // ignore transient errors
    }
  }, [rpc]);

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await rpc.call("radar_get_state", null);
      const c = res.config as RadarConfig;
      setConfig(c);
      syncDraftFromConfig(c);
      setFeed(res.feed as RadarFeedFile);
      setTaste(res.taste as RadarTasteProfile);
      if (res.shortsJobs && typeof res.shortsJobs === "object") {
        setShortsJobs(res.shortsJobs as Record<string, ShortsJobStatus>);
      }
      if (res.youtubeJobs && typeof res.youtubeJobs === "object") {
        setYoutubeJobs(res.youtubeJobs as Record<string, YoutubeJobStatus>);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [rpc]);

  useEffect(() => {
    void loadState();
    void loadWatched();
  }, [loadState, loadWatched]);

  useRealtime("radar-changed", () => {
    void loadState();
  });

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxMenu(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [ctxMenu]);

  const handleOpen = async (url: string) => {
    if (/^https?:\/\//i.test(url)) {
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (opened) return;
    }
    try {
      await rpc.call("radar_open_url", { url });
    } catch {
      // ignore
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    try {
      if (tab === "watched") {
        await loadWatched();
      } else if (tab === "hype") {
        await loadHype();
      } else {
        const res = await rpc.call("radar_refresh", null);
        setFeed(res.feed as RadarFeedFile);
        if (!res.ok && res.error) setError(res.error);
        void loadWatched();
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveSettings = async () => {
    setRefreshing(true);
    setError(null);
    try {
      const splitCsv = (s: string) =>
        s
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
      const res = await rpc.call("radar_save_config", {
        days: Number(draft.days) || 14,
        minStars: Number(draft.minStars) || 0,
        maxStars: Number(draft.maxStars) || 3000,
        minForks: Number(draft.minForks) || 0,
        limit: Number(draft.limit) || 18,
        sortBy: draft.sortBy,
        onlyWithRelease: draft.onlyWithRelease,
        hideSeen: draft.hideSeen,
        includeTopics: splitCsv(draft.includeTopics),
        excludeTopics: splitCsv(draft.excludeTopics),
        watchedUsers: splitCsv(draft.watchedUsers),
        saveLabel: draft.saveLabel.trim(),
        language: draft.language,
        pinnedChatThreadId: draft.pinnedChatThreadId.trim(),
        telegramChannel: draft.telegramChannel.trim(),
        telegramVaultKey: draft.telegramVaultKey.trim(),
        ...(draft.telegramBotToken.trim() ? { telegramBotToken: draft.telegramBotToken.trim() } : {}),
        ...(draft.clearTelegramBotToken ? { clearTelegramBotToken: true } : {}),
        reelsStudioDir: draft.reelsStudioDir.trim(),
        reelsMusicPath: draft.reelsMusicPath.trim(),
        youtubeStudioUrl: draft.youtubeStudioUrl.trim(),
        protoFilterLabel: draft.protoFilterLabel.trim(),
      });
      setConfig(res.config as RadarConfig);
      showToast(T.savedToast);
      const ref = await rpc.call("radar_refresh", null);
      setFeed(ref.feed as RadarFeedFile);
      await loadWatched();
      setTab("radar");
    } catch (err) {
      setError(String(err));
    } finally {
      setRefreshing(false);
    }
  };

  const handleReact = async (item: RadarItem, next: RadarReactionType) => {
    const current = taste.reactions[item.id]?.reaction ?? null;
    const reaction: RadarReactionType | null = current === next ? null : next;
    try {
      const res = await rpc.call("radar_react", { id: item.id, reaction, item });
      if (res.ok) setTaste(res.taste as RadarTasteProfile);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleStartChat = async (item: RadarItem) => {
    setSpawningId(item.id);
    setError(null);
    try {
      const res = await rpc.call("radar_start_chat", {
        fullName: item.fullName,
        url: item.url,
        stars: item.stars,
        language: item.language,
        description: item.description,
        summaryRu: item.summaryRu,
        releaseTag: item.latestRelease?.tag || "",
        releaseUrl: item.latestRelease?.url || "",
        projectId: projectId || "proj_personal",
      });
      if (res.ok && res.threadId) {
        setExpanded(false);
        navigate.toThread(res.threadId);
      } else {
        setError(res.error || "Failed to create thread");
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setSpawningId(null);
    }
  };

  const handlePostTelegram = async (item: RadarItem, fallbackManual = false) => {
    const canBot =
      Boolean(config.telegramChannel && (config.hasTelegramBotToken || config.telegramVaultKey)) &&
      !fallbackManual;
    if (canBot) {
      setPostingId(item.id);
      setError(null);
      try {
        const res = await rpc.call("radar_post_telegram", {
          fullName: item.fullName,
          url: item.url,
          stars: item.stars,
          language: item.language,
          description: item.description,
          summaryRu: item.summaryRu,
          hookIdea: item.hookIdea || "",
          releaseTag: item.latestRelease?.tag || "",
          releaseUrl: item.latestRelease?.url || "",
          hasInstaller: Boolean(item.latestRelease?.hasInstaller),
        });
        if (res.ok) {
          showToast(`✅ ${T.postedToast} ${res.channel} (#${res.messageId})`);
        } else {
          setError(`Telegram: ${res.error}`);
        }
      } catch (err) {
        setError(String(err));
      } finally {
        setPostingId(null);
      }
      return;
    }

    const shareText = [
      `${item.fullName} (★ ${item.stars}${item.language ? ` · ${item.language}` : ""})`,
      item.summaryRu || item.description,
    ]
      .filter(Boolean)
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(`${shareText}\n\n${item.url}`);
    } catch {}
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(item.url)}&text=${encodeURIComponent(shareText)}`;
    await handleOpen(shareUrl);
    showToast("Telegram Share opened (copied to clipboard)");
  };

  const handleGenerateShorts = async (item: RadarItem) => {
    const job = shortsJobs[item.id];
    if (job?.status === "done" && job.mp4Path) {
      const openRes = await rpc.call("radar_open_path", { path: job.mp4Path });
      if (!openRes.ok && openRes.error) setError(openRes.error);
      return;
    }
    if (job?.status === "running") return;

    setError(null);
    try {
      const res = await rpc.call("radar_generate_shorts", {
        id: item.id,
        fullName: item.fullName,
        url: item.url,
      });
      if (!res.ok) {
        setError(res.error || "Shorts generation failed");
        return;
      }
      showToast(
        IS_RU
          ? `🎬 Генерация Shorts запущена для ${item.fullName}`
          : `🎬 Shorts generation started for ${item.fullName}`,
      );
      void loadState();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleUploadYoutube = async (item: RadarItem) => {
    const job = youtubeJobs[item.id];
    if (job?.status === "done" && job.studioUrl) {
      await handleOpen(job.studioUrl);
      return;
    }
    if (job?.status === "running") return;

    setError(null);
    try {
      const res = await rpc.call("radar_upload_youtube", {
        id: item.id,
        fullName: item.fullName,
        url: item.url,
        summaryRu: item.summaryRu,
        description: item.description,
        language: item.language,
        releaseTag: item.latestRelease?.tag,
        releaseUrl: item.latestRelease?.url,
      });
      if (!res.ok) {
        setError(res.error || "YouTube upload failed");
        return;
      }
      showToast(
        IS_RU
          ? `📤 Загрузка на YouTube запущена для ${item.fullName}`
          : `📤 YouTube upload started for ${item.fullName}`,
      );
      void loadState();
    } catch (err) {
      setError(String(err));
    }
  };

  const saveLabel = config.saveLabel || T.defaultSave;

  const counts = useMemo(() => {
    let save = 0;
    let fork = 0;
    for (const r of Object.values(taste.reactions)) {
      if (r.reaction === "save") save++;
      else if (r.reaction === "fork") fork++;
    }
    const radar = feed.items.filter((i) => taste.reactions[i.id]?.reaction !== "skip").length;
    return { radar, save, fork };
  }, [feed.items, taste.reactions]);

  const visibleItems = useMemo(() => {
    let base: RadarItem[] = [];
    if (tab === "watched") {
      base = watched;
    } else if (tab === "hype") {
      base = hype;
    } else if (tab === "save" || tab === "fork") {
      const map = new Map([...feed.items, ...watched, ...hype].map((i) => [i.id, i]));
      base = Object.entries(taste.reactions)
        .filter(([, r]) => r.reaction === tab)
        .sort((a, b) => (b[1].at || "").localeCompare(a[1].at || ""))
        .map(([id, r]) => {
          const existing = map.get(id);
          if (existing) return existing;
          const parts = (r.fullName || id).split("/");
          return {
            id,
            fullName: r.fullName || id,
            owner: parts[0] || "",
            name: parts[1] || id,
            url: r.url || `https://github.com/${id}`,
            description: r.description || "",
            summaryRu: r.summaryRu || "",
            hookIdea: r.hookIdea || "",
            language: r.language || "",
            stars: r.stars || 0,
            forks: 0,
            topics: r.topics || [],
            createdAt: r.at || "",
            pushedAt: r.at || "",
            latestRelease: r.latestRelease ?? null,
            maturity: r.maturity || "prototype",
            source: "radar-fetch",
            score: 0,
          };
        });
    } else if (tab === "radar") {
      base = feed.items.filter((i) => taste.reactions[i.id]?.reaction !== "skip");
    } else {
      base = feed.items;
    }

    const q = query.trim().toLowerCase();
    return base.filter((item) => {
      if (filter === "ready" && item.maturity !== "ready") return false;
      if (filter === "prototype" && item.maturity !== "prototype") return false;
      if (filter === "low-stars" && item.stars > 100) return false;
      if (!q) return true;
      const hay = `${item.fullName} ${item.summaryRu} ${item.description} ${item.language} ${item.topics.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [feed.items, watched, hype, taste.reactions, tab, filter, query]);

  const topTopics = useMemo(
    () =>
      Object.entries(taste.preferredTopics)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k]) => k),
    [taste.preferredTopics],
  );

  const inner = (
    <div
      className="flex h-full w-full flex-col gap-2 overflow-hidden text-foreground"
      style={{ padding: compact && !expanded ? 10 : 16, fontSize: 12 }}
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-bold" style={{ fontSize: compact && !expanded ? 13 : 15 }}>
            GitHub Radar
          </span>
          {feed.mode === "agent-curated" && (
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
              AI
            </span>
          )}
          {feed.updatedAt && (
            <span className="text-[10px] text-muted-foreground">{formatAge(feed.updatedAt)}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
          >
            {refreshing ? T.refreshing : T.refresh}
          </Button>
          {compact && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              title={IS_RU ? "Открыть на всю страницу" : "Open full page"}
              onClick={() => navigate.toPluginPanel("github-radar")}
            >
              ⤢
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex shrink-0 flex-wrap gap-1">
        {(
          [
            { id: "radar", label: `${T.radar} (${counts.radar})` },
            { id: "hype", label: hypeLoaded ? `${T.hype} (${hype.length})` : T.hype },
            { id: "watched", label: `${T.watched} (${watched.length})` },
            { id: "save", label: `🔖 ${saveLabel} (${counts.save})` },
            { id: "fork", label: `${T.fork} (${counts.fork})` },
            { id: "all", label: `${T.all} (${feed.items.length})` },
            { id: "settings", label: T.settings },
          ] as Array<{ id: RadarTab; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              if (t.id === "hype" && !hypeLoaded) void loadHype();
            }}
            className="cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors"
            style={{
              borderColor: tab === t.id ? "#10b981" : "var(--border)",
              background: tab === t.id ? "rgba(16,185,129,0.16)" : "transparent",
              color: tab === t.id ? "#10b981" : "var(--muted-foreground)",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {toast && (
        <div className="shrink-0 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-500">
          {toast}
        </div>
      )}
      {error && (
        <div className="shrink-0 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {error}
        </div>
      )}

      {tab === "settings" ? (
        <div className="flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">{IS_RU ? "Мин. звёзд" : "Min stars"}</span>
              <Input value={draft.minStars} onChange={(e) => setDraft({ ...draft, minStars: e.target.value })} className="h-7 text-xs" />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">{IS_RU ? "Макс. звёзд" : "Max stars"}</span>
              <Input value={draft.maxStars} onChange={(e) => setDraft({ ...draft, maxStars: e.target.value })} className="h-7 text-xs" />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">{IS_RU ? "Мин. форков" : "Min forks"}</span>
              <Input value={draft.minForks} onChange={(e) => setDraft({ ...draft, minForks: e.target.value })} className="h-7 text-xs" />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">{IS_RU ? "За сколько дней" : "Days window"}</span>
              <Input value={draft.days} onChange={(e) => setDraft({ ...draft, days: e.target.value })} className="h-7 text-xs" />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">{IS_RU ? "Кол-во проектов" : "Max items"}</span>
              <Input value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: e.target.value })} className="h-7 text-xs" />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">{IS_RU ? "Сортировка" : "Sort by"}</span>
              <select
                value={draft.sortBy}
                onChange={(e) => setDraft({ ...draft, sortBy: e.target.value as RadarConfig["sortBy"] })}
                className="h-7 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
              >
                <option value="taste">{IS_RU ? "Вкус + свежесть" : "Taste + Freshness"}</option>
                <option value="updated">{IS_RU ? "По обновлению" : "Recently updated"}</option>
                <option value="stars">{IS_RU ? "По звёздам" : "Most stars"}</option>
                <option value="forks">{IS_RU ? "По форкам" : "Most forks"}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">
                {IS_RU ? "Язык промптов и ответов ИИ" : "AI Prompt & Reply Language"}
              </span>
              <select
                value={draft.language}
                onChange={(e) =>
                  setDraft({ ...draft, language: e.target.value as RadarConfig["language"] })
                }
                className="h-7 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
              >
                <option value="auto">{IS_RU ? "Авто (по системе)" : "Auto (system)"}</option>
                <option value="ru">Русский</option>
                <option value="en">English</option>
                <option value="es">Español</option>
                <option value="de">Deutsch</option>
                <option value="fr">Français</option>
                <option value="zh">中文</option>
              </select>
            </label>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-3">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={draft.onlyWithRelease}
                onChange={(e) => setDraft({ ...draft, onlyWithRelease: e.target.checked })}
              />
              <span>{IS_RU ? "Показывать только проекты с готовыми релизами" : "Only show repositories with releases"}</span>
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={draft.hideSeen}
                  onChange={(e) => setDraft({ ...draft, hideSeen: e.target.checked })}
                />
                <span>
                  {IS_RU
                    ? "Скрывать уже показанные и оценённые репозитории"
                    : "Hide previously shown & reacted repositories"}
                </span>
              </label>
              <button
                type="button"
                onClick={() => {
                  rpc
                    .call("radar_reset_seen", null)
                    .then(() => showToast(IS_RU ? "История показанных очищена" : "Seen history cleared"))
                    .catch((err) => setError(String(err)));
                }}
                className="text-[10px] text-muted-foreground underline hover:text-foreground"
              >
                {IS_RU ? "Сбросить историю" : "Clear seen history"}
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[10px] text-muted-foreground">
                {IS_RU ? "Приоритетные темы / теги (через запятую, пусто = любые)" : "Include topics (comma-separated, empty = any)"}
              </span>
              <Input
                value={draft.includeTopics}
                onChange={(e) => setDraft({ ...draft, includeTopics: e.target.value })}
                placeholder="ai, rust, windows, productivity"
                className="h-7 text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-muted-foreground">
                {IS_RU ? "Минус-слова / исключить темы (через запятую)" : "Exclude keywords / topics (comma-separated)"}
              </span>
              <Input
                value={draft.excludeTopics}
                onChange={(e) => setDraft({ ...draft, excludeTopics: e.target.value })}
                placeholder="crypto, casino, minecraft"
                className="h-7 text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-muted-foreground">
                {IS_RU ? "Отслеживаемые аккаунты GitHub (вкладка «Свои», через запятую)" : "Watched GitHub accounts (comma-separated)"}
              </span>
              <Input
                value={draft.watchedUsers}
                onChange={(e) => setDraft({ ...draft, watchedUsers: e.target.value })}
                placeholder="octocat, torvalds"
                className="h-7 text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-muted-foreground">
                {IS_RU ? "Своё название кнопки избранного (по умолчанию «В контент»)" : "Custom bookmark button label (default: Content)"}
              </span>
              <Input
                value={draft.saveLabel}
                onChange={(e) => setDraft({ ...draft, saveLabel: e.target.value })}
                placeholder={IS_RU ? "Например: Видео / Блог / Идеи" : "e.g. Shorts / Blog / Ideas"}
                className="h-7 text-xs"
              />
            </label>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-3">
            <div className="text-[11px] font-semibold">
              {IS_RU ? "Закреплённый чат для кнопки «В чат»" : "Pinned thread for the Chat button"}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={draft.pinnedChatThreadId}
                onChange={(e) => setDraft({ ...draft, pinnedChatThreadId: e.target.value })}
                placeholder={
                  IS_RU
                    ? "ID треда (thr_...) — пусто = новый чат каждый раз"
                    : "Thread ID (thr_...) — empty = new thread each time"
                }
                className="h-7 min-w-[200px] flex-1 font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={refreshing}
                onClick={() => {
                  setRefreshing(true);
                  setError(null);
                  rpc
                    .call("radar_create_pinned_chat", null)
                    .then((res) => {
                      if (res.ok && res.threadId) {
                        setConfig(res.config as RadarConfig);
                        setDraft((d) => ({ ...d, pinnedChatThreadId: res.threadId }));
                        showToast(
                          IS_RU
                            ? "Создан и закреплён чат «Open Source · GitHub Radar»"
                            : "Created & pinned «Open Source · GitHub Radar»",
                        );
                        navigate.toThread(res.threadId);
                      } else {
                        setError(res.error || "Failed to create pinned chat");
                      }
                    })
                    .catch((err) => setError(String(err)))
                    .finally(() => setRefreshing(false));
                }}
              >
                {IS_RU ? "Создать и закрепить" : "Create & pin chat"}
              </Button>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold">
                {IS_RU ? "Telegram автопостинг (опционально)" : "Telegram Auto-Post (optional)"}
              </div>
              {config.hasTelegramBotToken && !draft.clearTelegramBotToken && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-emerald-400">
                    {IS_RU ? "✓ токен сохранён" : "✓ token saved"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, clearTelegramBotToken: true, telegramBotToken: "" })}
                    className="text-[10px] text-muted-foreground underline hover:text-foreground"
                  >
                    {IS_RU ? "Очистить" : "Clear"}
                  </button>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">
                  {IS_RU ? "Канал / chat_id (@mychannel или -100...)" : "Channel / chat_id (@mychannel or -100...)"}
                </span>
                <Input
                  value={draft.telegramChannel}
                  onChange={(e) => setDraft({ ...draft, telegramChannel: e.target.value })}
                  placeholder="@mychannel или -1001234567890"
                  className="h-7 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">
                  {IS_RU ? "Bot Token (прямая отправка)" : "Bot Token (direct send)"}
                </span>
                <Input
                  type="password"
                  value={draft.telegramBotToken}
                  onChange={(e) =>
                    setDraft({ ...draft, telegramBotToken: e.target.value, clearTelegramBotToken: false })
                  }
                  placeholder={
                    config.hasTelegramBotToken && !draft.clearTelegramBotToken
                      ? "•••••••• (оставьте пустым, чтобы сохранить)"
                      : "123456:ABC-DEF..."
                  }
                  className="h-7 font-mono text-xs"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[10px] text-muted-foreground">
                {IS_RU
                  ? "Или имя ключа бота в Blind Vault (если не задан Bot Token)"
                  : "Or Blind Vault key name (if Bot Token is empty)"}
              </span>
              <Input
                value={draft.telegramVaultKey}
                onChange={(e) => setDraft({ ...draft, telegramVaultKey: e.target.value.toUpperCase() })}
                placeholder="TELEGRAM_BOT_TOKEN"
                className="h-7 font-mono text-xs"
              />
            </label>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-3">
            <div className="text-[11px] font-semibold">
              {IS_RU ? "🎬 Генерация Shorts (github-reels-studio)" : "🎬 Shorts Studio (github-reels-studio)"}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">
                  {IS_RU ? "Папка студии (пусто = автопоиск)" : "Studio folder (empty = auto-detect)"}
                </span>
                <Input
                  value={draft.reelsStudioDir}
                  onChange={(e) => setDraft({ ...draft, reelsStudioDir: e.target.value })}
                  placeholder="C:\...\github-reels-studio"
                  className="h-7 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">
                  {IS_RU ? "Музыка (файл или папка с треками)" : "Music (track file or folder)"}
                </span>
                <Input
                  value={draft.reelsMusicPath}
                  onChange={(e) => setDraft({ ...draft, reelsMusicPath: e.target.value })}
                  placeholder="C:\Music\track.mp3"
                  className="h-7 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">
                  {IS_RU ? "URL YouTube Studio (опционально)" : "YouTube Studio URL (optional)"}
                </span>
                <Input
                  value={draft.youtubeStudioUrl}
                  onChange={(e) => setDraft({ ...draft, youtubeStudioUrl: e.target.value })}
                  placeholder="https://studio.youtube.com"
                  className="h-7 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">
                  {IS_RU ? "Название фильтра прототипов" : "Early/prototype filter label"}
                </span>
                <Input
                  value={draft.protoFilterLabel}
                  onChange={(e) => setDraft({ ...draft, protoFilterLabel: e.target.value })}
                  placeholder={T.filterProto}
                  className="h-7 text-xs"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold">
                {IS_RU ? "Версия плагина:" : "Plugin version:"}
              </span>
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                v{updateInfo?.currentVersion || "0.1.10"}
              </span>
              {updateInfo?.updateAvailable ? (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
                  {IS_RU
                    ? `Доступна v${updateInfo.latestVersion}`
                    : `Update available: v${updateInfo.latestVersion}`}
                </span>
              ) : updateInfo && !updateInfo.error ? (
                <span className="text-[10px] text-muted-foreground">
                  {IS_RU ? "✓ Установлена последняя" : "✓ Up to date"}
                </span>
              ) : updateInfo?.error ? (
                <span className="text-[10px] text-destructive">{updateInfo.error}</span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {updateInfo?.updateAvailable && (
                <Button
                  type="button"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => void handleOpen(updateInfo.releaseUrl)}
                >
                  {IS_RU ? "Релиз ↗" : "Release ↗"}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={checkingUpdate}
                onClick={() => {
                  setCheckingUpdate(true);
                  rpc
                    .call("radar_check_update", null)
                    .then((res) => setUpdateInfo(res))
                    .catch((err) => setError(String(err)))
                    .finally(() => setCheckingUpdate(false));
                }}
              >
                {checkingUpdate
                  ? IS_RU
                    ? "Проверяю..."
                    : "Checking..."
                  : IS_RU
                    ? "Проверить обновление"
                    : "Check updates"}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" size="sm" disabled={refreshing} onClick={() => void handleSaveSettings()}>
              {T.saveSettings}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                const res = await rpc.call("radar_reset_taste", null);
                setTaste(res.taste as RadarTasteProfile);
                showToast(IS_RU ? "Профиль вкуса сброшен" : "Taste profile reset");
              }}
            >
              {T.resetTaste}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Filters + Search */}
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            {(
              [
                { id: "all", label: T.filterAll },
                { id: "ready", label: T.filterReady },
                { id: "prototype", label: config.protoFilterLabel || T.filterProto },
                { id: "low-stars", label: "≤100 ★" },
              ] as Array<{ id: QuickFilter; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className="cursor-pointer rounded border px-1.5 py-0.5 text-[10px]"
                style={{
                  borderColor: "var(--border)",
                  background: filter === f.id ? "var(--accent)" : "transparent",
                  color: filter === f.id ? "var(--foreground)" : "var(--muted-foreground)",
                }}
              >
                {f.label}
              </button>
            ))}
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={T.searchPlaceholder}
              className="min-w-[80px] flex-1 rounded border border-border bg-secondary px-2 py-0.5 text-[11px] text-foreground outline-none"
            />
          </div>

          {topTopics.length > 0 && (
            <div className="shrink-0 text-[10px] text-muted-foreground">
              {T.tastePrefix} {topTopics.join(" · ")}
            </div>
          )}

          {/* Cards grid */}
          <div
            className="min-h-0 flex-1 overflow-y-auto pr-0.5"
            style={{
              display: !compact || expanded ? "grid" : "flex",
              gridTemplateColumns: !compact || expanded ? "repeat(auto-fill, minmax(330px, 1fr))" : undefined,
              alignContent: !compact || expanded ? "start" : undefined,
              flexDirection: !compact || expanded ? undefined : "column",
              gap: !compact || expanded ? 10 : 7,
            }}
          >
            {loading ? (
              <div className="p-3 text-muted-foreground">{T.loading}</div>
            ) : visibleItems.length === 0 ? (
              <div className="p-3 text-muted-foreground">
                {tab === "watched"
                  ? T.emptyWatched
                  : tab === "radar" && feed.items.length === 0
                    ? T.emptyRadar
                    : T.emptyFilter}
              </div>
            ) : (
              visibleItems.map((item) => {
                const react = taste.reactions[item.id]?.reaction ?? null;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void handleOpen(item.url)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setCtxMenu({ x: e.clientX, y: e.clientY, item });
                        }}
                        className="cursor-pointer truncate border-none bg-transparent p-0 text-left text-xs font-semibold text-foreground hover:underline"
                        title={item.fullName}
                      >
                        {item.fullName}
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                        {item.language && (
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-muted-foreground">
                            {item.language}
                          </span>
                        )}
                        <span className="font-semibold text-amber-500">★ {item.stars}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1 text-[10px]">
                      {item.maturity === "ready" ? (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-500">
                          {T.release} {item.latestRelease?.tag || ""}
                          {item.latestRelease?.hasInstaller ? ` · ${T.installer}` : ""}
                        </span>
                      ) : (
                        <span className="rounded bg-purple-500/15 px-1.5 py-0.5 font-semibold text-purple-400">
                          {T.prototype}
                        </span>
                      )}
                      {item.topics.slice(0, 3).map((t) => (
                        <span key={t} className="rounded bg-secondary px-1.5 py-0.5 text-muted-foreground">
                          #{t}
                        </span>
                      ))}
                    </div>

                    <div className="text-[11px] leading-snug text-foreground/90">
                      {item.summaryRu || item.description}
                    </div>

                    {item.hookIdea && (
                      <div className="rounded bg-sky-500/10 px-2 py-1 text-[10.5px] text-sky-400">
                        🎬 {item.hookIdea}
                      </div>
                    )}

                    <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1">
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => void handleReact(item, "save")}
                          className="cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px]"
                          style={{
                            borderColor: react === "save" ? "#10b981" : "var(--border)",
                            background: react === "save" ? "rgba(16,185,129,0.18)" : "transparent",
                            color: react === "save" ? "#10b981" : "var(--muted-foreground)",
                          }}
                        >
                          🔖 {saveLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReact(item, "fork")}
                          className="cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px]"
                          style={{
                            borderColor: react === "fork" ? "#3b82f6" : "var(--border)",
                            background: react === "fork" ? "rgba(59,130,246,0.18)" : "transparent",
                            color: react === "fork" ? "#3b82f6" : "var(--muted-foreground)",
                          }}
                        >
                          {T.fork}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReact(item, "skip")}
                          className="cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px]"
                          style={{
                            borderColor: react === "skip" ? "#ef4444" : "var(--border)",
                            background: react === "skip" ? "rgba(239,68,68,0.16)" : "transparent",
                            color: react === "skip" ? "#ef4444" : "var(--muted-foreground)",
                          }}
                        >
                          {T.skip}
                        </button>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {(() => {
                          const sJob = shortsJobs[item.id];
                          const isRunning = sJob?.status === "running";
                          const isDone = sJob?.status === "done";
                          const isErr = sJob?.status === "error";
                          return (
                            <button
                              type="button"
                              disabled={isRunning}
                              title={isErr ? sJob?.error : isDone ? sJob?.mp4Path : undefined}
                              onClick={() => void handleGenerateShorts(item)}
                              className="cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px] font-semibold"
                              style={{
                                borderColor: isDone
                                  ? "rgba(184,255,59,0.55)"
                                  : isErr
                                    ? "rgba(239,68,68,0.55)"
                                    : "rgba(244,63,94,0.45)",
                                background: isDone
                                  ? "rgba(184,255,59,0.16)"
                                  : isErr
                                    ? "rgba(239,68,68,0.14)"
                                    : "rgba(244,63,94,0.14)",
                                color: isDone ? "#a3e635" : isErr ? "#f87171" : "#fb7185",
                              }}
                            >
                              {isRunning
                                ? T.shortsRunning
                                : isDone
                                  ? T.shortsReady
                                  : isErr
                                    ? T.shortsError
                                    : T.shorts}
                            </button>
                          );
                        })()}
                        {shortsJobs[item.id]?.status === "done" && (() => {
                          const yJob = youtubeJobs[item.id];
                          const yRun = yJob?.status === "running";
                          const yDone = yJob?.status === "done";
                          const yErr = yJob?.status === "error";
                          return (
                            <button
                              type="button"
                              disabled={yRun}
                              title={yErr ? yJob?.error : yDone ? yJob?.studioUrl : undefined}
                              onClick={() => void handleUploadYoutube(item)}
                              className="cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px] font-semibold"
                              style={{
                                borderColor: yDone
                                  ? "rgba(16,185,129,0.55)"
                                  : yErr
                                    ? "rgba(239,68,68,0.55)"
                                    : "rgba(239,68,68,0.45)",
                                background: yDone
                                  ? "rgba(16,185,129,0.16)"
                                  : yErr
                                    ? "rgba(239,68,68,0.14)"
                                    : "rgba(239,68,68,0.14)",
                                color: yDone ? "#34d399" : yErr ? "#f87171" : "#f87171",
                              }}
                            >
                              {yRun
                                ? T.ytRunning
                                : yDone
                                  ? T.ytReady
                                  : yErr
                                    ? T.ytError
                                    : T.ytUpload}
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          disabled={postingId === item.id}
                          onClick={() => void handlePostTelegram(item, false)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setCtxMenu({ x: e.clientX, y: e.clientY, item });
                          }}
                          className="cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px] font-semibold"
                          style={{
                            borderColor: "rgba(42,171,238,0.45)",
                            background: "rgba(42,171,238,0.14)",
                            color: "#2aabee",
                          }}
                        >
                          {postingId === item.id ? T.sending : T.toChannel}
                        </button>
                        <button
                          type="button"
                          disabled={spawningId === item.id}
                          onClick={() => void handleStartChat(item)}
                          className="cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px] font-semibold"
                          style={{
                            borderColor: "rgba(56,189,248,0.45)",
                            background: "rgba(56,189,248,0.14)",
                            color: "#38bdf8",
                          }}
                        >
                          {spawningId === item.id ? T.creating : T.toChat}
                        </button>
                        {item.latestRelease?.url && (
                          <button
                            type="button"
                            onClick={() => void handleOpen(item.latestRelease!.url)}
                            className="cursor-pointer border-none bg-transparent text-[10px] text-muted-foreground underline"
                          >
                            {T.releaseLink}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );

  const ctxPortal =
    ctxMenu && typeof document !== "undefined"
      ? createPortal(
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              left: Math.min(ctxMenu.x, window.innerWidth - 250),
              top: Math.min(ctxMenu.y, window.innerHeight - 200),
              zIndex: 100001,
              width: 242,
              padding: 6,
              borderRadius: 10,
              border: "1px solid var(--border)",
              background: "var(--popover, var(--background, #141816))",
              boxShadow: "0 14px 40px rgba(0,0,0,0.55)",
              display: "flex",
              flexDirection: "column",
              gap: 3,
              fontSize: 12,
              color: "var(--foreground)",
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                color: "var(--muted-foreground)",
                padding: "2px 6px 4px",
                borderBottom: "1px solid var(--border)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {ctxMenu.item.fullName}
            </div>
            {config.telegramChannel && (config.hasTelegramBotToken || config.telegramVaultKey) && (
              <button
                type="button"
                onClick={() => {
                  const it = ctxMenu.item;
                  setCtxMenu(null);
                  void handlePostTelegram(it, false);
                }}
                style={{
                  border: "none",
                  background: "rgba(42,171,238,0.16)",
                  color: "#2aabee",
                  borderRadius: 6,
                  padding: "6px 8px",
                  textAlign: "left",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                {T.postToChannel} ({config.telegramChannel})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const it = ctxMenu.item;
                setCtxMenu(null);
                void handlePostTelegram(it, true);
              }}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--foreground)",
                borderRadius: 6,
                padding: "6px 8px",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              {T.shareManual}
            </button>
            <button
              type="button"
              onClick={() => {
                const it = ctxMenu.item;
                setCtxMenu(null);
                void handleStartChat(it);
              }}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--foreground)",
                borderRadius: 6,
                padding: "6px 8px",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              {T.discussChat}
            </button>
            <button
              type="button"
              onClick={() => {
                const it = ctxMenu.item;
                setCtxMenu(null);
                void handleOpen(it.url);
              }}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--muted-foreground)",
                borderRadius: 6,
                padding: "6px 8px",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              {T.openGithub}
            </button>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {inner}
      {ctxPortal}
    </>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "github-radar",
    title: "GitHub Radar",
    icon: "Radar",
    path: "github-radar",
    component: () => <GitHubRadarView />,
  });

  const slotsAny = app.slots as unknown as {
    bentoWidget?: (reg: Record<string, unknown>) => void;
  };
  if (typeof slotsAny.bentoWidget === "function") {
    slotsAny.bentoWidget({
      id: "github-radar-widget",
      title: "GitHub Radar",
      description:
        "Discover early-stage open-source GitHub repositories with customizable filters, taste learning, watched accounts, and optional Blind Vault Telegram posting.",
      icon: "Radar",
      scopes: ["office", "project"],
      sizes: [
        [2, 2],
        [3, 3],
        [4, 3],
        [4, 4],
        [6, 4],
      ],
      minCols: 2,
      minRows: 2,
      mobilePriority: 3,
      mobileSize: [2, 3],
      render: (props: { projectId?: string }) => (
        <GitHubRadarView compact projectId={props?.projectId} />
      ),
    });
  }
});
