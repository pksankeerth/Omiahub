import { NavSection, OmAiScreenContext } from '../types';
import {
  buildGeminiGenerateContentUrl,
  DEFAULT_GEMINI_MODEL,
  getOmAiGeminiModel,
  getOmAiLlmKey,
} from './omAiService';

export type OmAiSettingsPane =
  | 'account'
  | 'appearance'
  | 'playback'
  | 'sources'
  | 'devices_backup'
  | 'about';

export type OmAiSearchCategory =
  | 'movies'
  | 'series'
  | 'shows'
  | 'actors'
  | 'live_sports'
  | 'all';

export interface OmAiAgentToolHandlers {
  navigate_to: (screen: NavSection) => string;
  search_and_open: (query: string, category: OmAiSearchCategory) => Promise<string> | string;
  manage_provider: (
    action: 'add' | 'remove' | 'reorder',
    name: string,
    priority?: number
  ) => string;
  help_with_setting: (question: string) => { guidance: string; pane?: OmAiSettingsPane };
}

export interface OmAiToolExecutionLog {
  name: string;
  args: Record<string, unknown>;
  result: string;
}

export interface OmAiAgentResponse {
  ok: boolean;
  needsApiKey?: boolean;
  modelNotFound?: boolean;
  failedModel?: string;
  replyText: string;
  spokenConfirmation?: string;
  toolLogs: OmAiToolExecutionLog[];
  error?: string;
}

function isModelNotFoundError(status: number, errBody: unknown): boolean {
  if (status === 404) return true;
  const err = (errBody as { error?: { status?: string; message?: string } } | null)?.error;
  if (!err) return false;
  if (err.status === 'NOT_FOUND') return true;
  return /models\/.*is not found|not found for API version/i.test(err.message || '');
}

const VALID_SCREENS: NavSection[] = [
  'home',
  'movies',
  'series',
  'anime',
  'providers',
  'search',
  'discover',
  'watchlist',
  'iptv_vod',
  'my_media',
  'media_hub',
  'settings',
];

const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'navigate_to',
        description:
          'Navigate the OmiaHub app directly to a screen such as home, movies, series, anime, providers, search, discover, watchlist, iptv_vod, my_media, media_hub, or settings.',
        parameters: {
          type: 'OBJECT',
          properties: {
            screen: {
              type: 'STRING',
              description:
                'Target screen name: home, movies, series, anime, providers, search, discover, watchlist, iptv_vod, my_media, media_hub, or settings.',
            },
          },
          required: ['screen'],
        },
      },
      {
        name: 'search_and_open',
        description:
          'Search OmiaHub catalogs and open matching movies, series, shows, actors, or live sports.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: {
              type: 'STRING',
              description: 'Title, keyword, mood, genre, actor name, or sports event to search for.',
            },
            category: {
              type: 'STRING',
              description: 'One of: movies, series, shows, actors, live_sports, all.',
            },
          },
          required: ['query', 'category'],
        },
      },
      {
        name: 'manage_provider',
        description:
          'Manage IPTV or streaming source providers (add, remove, or reorder priority).',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: {
              type: 'STRING',
              description: 'One of: add, remove, reorder.',
            },
            name: {
              type: 'STRING',
              description: 'Provider or addon name or URL.',
            },
            priority: {
              type: 'INTEGER',
              description: 'Optional 1-based priority order when reordering.',
            },
          },
          required: ['action', 'name'],
        },
      },
      {
        name: 'help_with_setting',
        description:
          'Answer a read-only question about OmiaHub settings and jump to the relevant settings pane.',
        parameters: {
          type: 'OBJECT',
          properties: {
            question: {
              type: 'STRING',
              description: 'The user question about a setting, sync, profile, playback, or backup.',
            },
          },
          required: ['question'],
        },
      },
    ],
  },
];

function normalizeScreenName(raw: string): NavSection {
  const s = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'iptv' || s === 'live' || s === 'live_tv') return 'iptv_vod';
  if (s === 'library' || s === 'media' || s === 'servers') return 'my_media';
  if (s === 'my_list' || s === 'saved' || s === 'favorites') return 'watchlist';
  if (s === 'hub' || s === 'mediahub') return 'media_hub';
  if (VALID_SCREENS.includes(s as NavSection)) return s as NavSection;
  return 'home';
}

function normalizeSearchCategory(raw: string): OmAiSearchCategory {
  const c = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (c === 'movie' || c === 'movies' || c === 'film') return 'movies';
  if (c === 'series' || c === 'tv' || c === 'seasons') return 'series';
  if (c === 'show' || c === 'shows') return 'shows';
  if (c === 'actor' || c === 'actors' || c === 'cast') return 'actors';
  if (c === 'sports' || c === 'live_sports' || c === 'live') return 'live_sports';
  return 'all';
}

export async function runOmAiAgentTurn(params: {
  userMessage: string;
  screenContext: OmAiScreenContext;
  activeProfileName: string;
  handlers: OmAiAgentToolHandlers;
  signal?: AbortSignal;
}): Promise<OmAiAgentResponse> {
  const apiKey = getOmAiLlmKey();
  if (!apiKey) {
    return {
      ok: false,
      needsApiKey: true,
      replyText:
        'No Gemini API key is configured yet. Open Settings → Playback → OM AI Voice & Gemini Key to add your key for live reasoning and voice tool commands.',
      spokenConfirmation:
        'Please add your Gemini API key in Settings to enable OM AI voice commands.',
      toolLogs: [],
    };
  }

  const systemInstruction = [
    'You are OM AI, the hands-free voice assistant inside OmiaHub (a personal media aggregator for TV, web, and mobile).',
    `Current screen context: ${params.screenContext}. Active profile: ${params.activeProfileName}.`,
    'Respond concisely in 1–2 natural spoken sentences. Never mention third-party competitor app names.',
    'Whenever the user asks to navigate, find/play something, manage a provider, or understand a setting, call the appropriate tool.',
  ].join(' ');

  const model = getOmAiGeminiModel() || DEFAULT_GEMINI_MODEL;
  const endpoint = `${buildGeminiGenerateContentUrl(model)}?key=${encodeURIComponent(
    apiKey
  )}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: params.userMessage }],
          },
        ],
        tools: GEMINI_TOOLS,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 256,
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      if (isModelNotFoundError(res.status, errBody)) {
        const msg = `Model "${model}" was not found (HTTP ${res.status}).`;
        return {
          ok: false,
          modelNotFound: true,
          failedModel: model,
          replyText: msg,
          spokenConfirmation: `Model ${model} was not found. Reset to Gemini 2.5 Flash to continue.`,
          toolLogs: [],
          error: msg,
        };
      }
      const errMsg =
        errBody?.error?.message || `Gemini API returned HTTP ${res.status}. Check your API key in Settings.`;
      return {
        ok: false,
        replyText: errMsg,
        spokenConfirmation: 'I had trouble reaching Gemini. Please check your API key in Settings.',
        toolLogs: [],
        error: errMsg,
      };
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts || [];
    const textParts: string[] = [];
    const toolLogs: OmAiToolExecutionLog[] = [];

    for (const part of parts) {
      if (typeof part.text === 'string' && part.text.trim()) {
        textParts.push(part.text.trim());
      }
      if (part.functionCall?.name) {
        const fnName = part.functionCall.name;
        const args = part.functionCall.args || {};
        let result = '';

        if (fnName === 'navigate_to') {
          const screen = normalizeScreenName(String(args.screen || 'home'));
          result = params.handlers.navigate_to(screen);
        } else if (fnName === 'search_and_open') {
          const query = String(args.query || params.userMessage).trim();
          const category = normalizeSearchCategory(String(args.category || 'all'));
          result = await params.handlers.search_and_open(query, category);
        } else if (fnName === 'manage_provider') {
          const rawAction = String(args.action || 'reorder').toLowerCase();
          const action: 'add' | 'remove' | 'reorder' =
            rawAction === 'add' || rawAction === 'remove' ? rawAction : 'reorder';
          const name = String(args.name || '').trim();
          const priority =
            typeof args.priority === 'number' && Number.isFinite(args.priority)
              ? args.priority
              : undefined;
          result = params.handlers.manage_provider(action, name, priority);
        } else if (fnName === 'help_with_setting') {
          const question = String(args.question || params.userMessage).trim();
          const resHelp = params.handlers.help_with_setting(question);
          result = resHelp.guidance;
        } else {
          result = `Unsupported action: ${fnName}`;
        }

        toolLogs.push({ name: fnName, args, result });
      }
    }

    const replyText =
      textParts.join(' ') ||
      (toolLogs.length > 0
        ? toolLogs.map((t) => t.result).join(' ')
        : 'I heard you. Try asking me to find a movie, navigate to a tab, or help with a setting.');

    return {
      ok: true,
      replyText,
      spokenConfirmation: replyText,
      toolLogs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach Gemini API.';
    return {
      ok: false,
      replyText: `OM AI request failed: ${msg}`,
      spokenConfirmation: 'I could not connect to Gemini right now.',
      toolLogs: [],
      error: msg,
    };
  }
}

export function resolveSettingHelp(question: string): {
  guidance: string;
  pane: OmAiSettingsPane;
} {
  const q = question.toLowerCase();
  if (/cloud|vault|firebase|sign\s*in|account|qr|pair|401/.test(q)) {
    return {
      pane: 'account',
      guidance:
        'Open Account & Cloud Vault to scan the QR companion code, sign in, or click Cloud Vault to Pull/Push your backup.',
    };
  }
  if (/lan|bubble|backup|restore|47833|wifi|export|import/.test(q)) {
    return {
      pane: 'devices_backup',
      guidance:
        'Open Devices & Backup for LAN Bubble Sync (ports 47833/47834), Browser QR transfer, and Safe Restore backups.',
    };
  }
  if (/source|iptv|m3u|xtream|debrid|addon|provider|server|emby|jellyfin|webdav/.test(q)) {
    return {
      pane: 'sources',
      guidance:
        'Open Sources to configure External Sources, 77+ internal servers, Personal Servers, Add-ons, and Debrid keys.',
    };
  }
  if (/audio|subtitle|player|quality|autoplay|voice|gemini|welcome|tts/.test(q)) {
    return {
      pane: 'playback',
      guidance:
        'Open Playback to adjust Player Engine, Smart Play Best, Audio/Subtitle defaults, Gemini API key, and Welcome Greeting.',
    };
  }
  if (/theme|focus|compact|poster|appearance/.test(q)) {
    return {
      pane: 'appearance',
      guidance:
        'Open Appearance to toggle high-contrast cyan focus rings and compact poster labels.',
    };
  }
  return {
    pane: 'about',
    guidance:
      'Open About to inspect the installed OmiaHub version, build number, and check for updates.',
  };
}

export async function testGeminiModelConnection(params?: {
  apiKey?: string;
  model?: string;
  signal?: AbortSignal;
}): Promise<{
  ok: boolean;
  model: string;
  modelNotFound?: boolean;
  message: string;
}> {
  const apiKey = (params?.apiKey ?? getOmAiLlmKey()).trim();
  const model = (params?.model ?? getOmAiGeminiModel()).trim() || DEFAULT_GEMINI_MODEL;

  if (!apiKey) {
    return {
      ok: false,
      model,
      message: 'Enter and save a Gemini API key first.',
    };
  }

  const endpoint = `${buildGeminiGenerateContentUrl(model)}?key=${encodeURIComponent(
    apiKey
  )}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params?.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
        generationConfig: { maxOutputTokens: 8, temperature: 0 },
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      if (isModelNotFoundError(res.status, errBody)) {
        return {
          ok: false,
          model,
          modelNotFound: true,
          message: `Model "${model}" was not found (HTTP ${res.status}).`,
        };
      }
      const errMsg =
        errBody?.error?.message || `Gemini API returned HTTP ${res.status}.`;
      return { ok: false, model, message: errMsg };
    }

    return {
      ok: true,
      model,
      message: `Connected to ${model} successfully.`,
    };
  } catch (err) {
    return {
      ok: false,
      model,
      message: err instanceof Error ? err.message : 'Unable to reach Gemini API.',
    };
  }
}
