/**
 * Cross-compatible Local Assistant pipeline mirroring the native Android Kotlin (:app) contract.
 *
 * Exact flow:
 *   INVOCATION -> ROLE_ENTRY (ACTION_ASSIST) -> SESSION -> INTENT_ROUTER
 *     -> CAPABILITY_REGISTRY -> { SPEECH_ADAPTER -> INTENT_ROUTER,
 *                                 KNOWLEDGE_MENU_AI -> INTENT_ROUTER,
 *                                 TTS_ADAPTER -> SESSION }
 *     -> APPROVAL_GATE -> DEVICE_ACTION (allowlisted local workspace / Android Intent)
 *
 * 100% offline-capable, zero external network calls, zero secrets.
 */

import { HudTab, RgbCognitiveModeId, ShaderPresetKey } from '../types/axiom';

export type NativeTtsInitState =
  | 'initializing'
  | 'ready'
  | 'missing_language_data'
  | 'unsupported_language'
  | 'error';

export interface NativeTtsStatus {
  state: NativeTtsInitState;
  message: string;
  utteranceState: string;
  languageTag: string;
  ready: boolean;
}

interface AndroidTtsBridge {
  speak: (text: string, rate: number, voiceName: string) => void;
  stop: () => void;
  listVoices: () => string;
  status: () => string;
}

const ANDROID_TTS_BRIDGE: AndroidTtsBridge | null =
  typeof window !== 'undefined' &&
  typeof (window as unknown as { AndroidTts?: Partial<AndroidTtsBridge> }).AndroidTts?.speak === 'function'
    ? ((window as unknown as { AndroidTts: AndroidTtsBridge }).AndroidTts)
    : null;

export function hasAndroidTtsBridge(): boolean {
  return ANDROID_TTS_BRIDGE !== null;
}

export function getNativeTtsStatus(): NativeTtsStatus | null {
  if (!ANDROID_TTS_BRIDGE) return null;
  try {
    const raw = ANDROID_TTS_BRIDGE.status();
    const parsed = JSON.parse(raw) as Partial<NativeTtsStatus>;
    if (!parsed || typeof parsed.state !== 'string') return null;
    return {
      state: parsed.state as NativeTtsInitState,
      message: typeof parsed.message === 'string' && parsed.message ? parsed.message : 'Native TTS status unavailable',
      utteranceState: typeof parsed.utteranceState === 'string' ? parsed.utteranceState : 'idle',
      languageTag: typeof parsed.languageTag === 'string' ? parsed.languageTag : '',
      ready: Boolean(parsed.ready),
    };
  } catch {
    return {
      state: 'error',
      message: 'Native TTS unavailable for the device language',
      utteranceState: 'error:status_parse',
      languageTag: '',
      ready: false,
    };
  }
}

export function subscribeAndroidTtsStatus(listener: (status: NativeTtsStatus) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<Partial<NativeTtsStatus>>).detail;
    if (!detail || typeof detail.state !== 'string') return;
    listener({
      state: detail.state as NativeTtsInitState,
      message: typeof detail.message === 'string' && detail.message ? detail.message : 'Native TTS status update',
      utteranceState: typeof detail.utteranceState === 'string' ? detail.utteranceState : 'idle',
      languageTag: typeof detail.languageTag === 'string' ? detail.languageTag : '',
      ready: Boolean(detail.ready),
    });
  };
  window.addEventListener('android-tts-status', handler);
  return () => {
    window.removeEventListener('android-tts-status', handler);
  };
}

export function stopLocalTts(): void {
  if (ANDROID_TTS_BRIDGE) {
    try {
      ANDROID_TTS_BRIDGE.stop();
    } catch {
      // Ignore bridge teardown errors
    }
    return;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser cancel errors
    }
  }
}

function isNativeTtsUnavailableState(state: NativeTtsInitState): boolean {
  return state === 'missing_language_data' || state === 'unsupported_language' || state === 'error';
}

function readBridgeVoices(): SpeechSynthesisVoice[] {
  if (!ANDROID_TTS_BRIDGE) return [];
  try {
    const raw = ANDROID_TTS_BRIDGE.listVoices();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: SpeechSynthesisVoice[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { name?: unknown; lang?: unknown; localService?: unknown };
      if (typeof rec.name !== 'string' || !rec.name.trim()) continue;
      out.push({
        default: out.length === 0,
        lang: typeof rec.lang === 'string' ? rec.lang : '',
        localService: typeof rec.localService === 'boolean' ? rec.localService : true,
        name: rec.name,
        voiceURI: rec.name,
      } as SpeechSynthesisVoice);
    }
    return out;
  } catch {
    return [];
  }
}

export type AssistantNodeId =
  | 'INVOCATION'
  | 'ROLE_ENTRY'
  | 'SESSION'
  | 'INTENT_ROUTER'
  | 'CAPABILITY_REGISTRY'
  | 'SPEECH_ADAPTER'
  | 'TTS_ADAPTER'
  | 'KNOWLEDGE_MENU_AI'
  | 'APPROVAL_GATE'
  | 'DEVICE_ACTION';

export type DeviceClass = 'desktop' | 'tablet' | 'mobile' | 'android-native';

export type InvocationSource = 'BUTTON' | 'VOICE' | 'ACTION_ASSIST' | 'MENU' | 'TEXT';

export type IntentRiskLevel = 'READ_ONLY' | 'ACTION_MUTATING';

export type CapabilityAvailability =
  | 'READY'
  | 'FALLBACK'
  | 'OVERRIDDEN_OFF'
  | 'UNAVAILABLE';

export type ApiProfileHint = 'AUTO' | '29' | '30' | '31' | '36';

export interface DeviceCapabilityProfile {
  deviceSignature: string;
  deviceClass: DeviceClass;
  platformLabel: string;
  userAgentSummary: string;
  screenSummary: string;
  touchCapable: boolean;
  onLine: boolean;
  speechSttAvailable: boolean;
  ttsAvailable: boolean;
  micApiAvailable: boolean;
  roleAssistantEligible: boolean;
  detectedAndroidApi: number | null;
  lastDetectedIso: string;
}

export interface DeviceAdjustmentOverrides {
  deviceLabel: string;
  forceTextOnly: boolean;
  ttsEnabled: boolean;
  ttsRate: number; // 0.7..1.4
  ttsVoiceName: string;
  requireApprovalForNavigation: boolean;
  offlineStrictMode: boolean;
  targetAndroidApiHint: ApiProfileHint;
  disabledCapabilities: string[];
}

export interface CapabilityDescriptor {
  id: string;
  title: string;
  category: 'ADAPTER' | 'QUERY' | 'NAVIGATION' | 'WORKSPACE' | 'DEVICE_INTENT';
  riskLevel: IntentRiskLevel;
  androidIntent: string | null;
  webEquivalent: string;
  description: string;
  minAndroidApi: number;
}

export interface ResolvedCapabilityEntry extends CapabilityDescriptor {
  availability: CapabilityAvailability;
  reason: string;
}

export interface RoutedIntent {
  id: string;
  rawText: string;
  capabilityId: string;
  label: string;
  riskLevel: IntentRiskLevel;
  params: Record<string, string>;
  source: 'SPEECH' | 'TEXT' | 'MENU_AI';
  androidIntent: string | null;
}

export interface ApprovalRequest {
  requestId: string;
  intent: RoutedIntent;
  summary: string;
  authorityVerdict: 'OMEGA_OK' | 'NEEDS_HUMAN_CHECK' | 'BLOCKED_BY_OVERRIDE';
  payloadPreview: string;
  status: 'PENDING' | 'APPROVED' | 'DENIED' | 'BLOCKED';
  createdIso: string;
}

export interface AssistantEvent {
  id: string;
  timestampIso: string;
  node: AssistantNodeId;
  edgeLabel?: string;
  kind: 'INFO' | 'FEEDBACK' | 'APPROVAL' | 'ACTION' | 'ERROR';
  message: string;
}

export interface AssistantActionCallbacks {
  onNavigateTab: (tab: HudTab) => void;
  onSelectShader: (shader: ShaderPresetKey) => void;
  onSetRgbMode: (mode: RgbCognitiveModeId) => void;
  onOpenExport: () => void;
  onOpenLattice: () => void;
  onTriggerHeal: () => void;
  onRunProtocolO: () => void;
  getWorkspaceSummary: () => {
    activeTab: HudTab;
    activeShader: ShaderPresetKey;
    rgbMode: RgbCognitiveModeId;
    dominantFrequencyHz: number;
    unicriticScore: number;
    perturbationPct: number;
  };
}

export const PIPELINE_NODES: ReadonlyArray<{
  id: AssistantNodeId;
  code: string;
  label: string;
  subtitle: string;
}> = [
  { id: 'INVOCATION', code: 'A', label: 'User Invocation', subtitle: 'Button, hotkey, voice, or menu' },
  { id: 'ROLE_ENTRY', code: 'B', label: 'Assistant Role / ACTION_ASSIST', subtitle: 'RoleManager & assist entry' },
  { id: 'SESSION', code: 'C', label: 'Assistant Session', subtitle: 'State, transcript & event log' },
  { id: 'INTENT_ROUTER', code: 'D', label: 'Local Intent Router', subtitle: 'Deterministic parser & risk gate' },
  { id: 'CAPABILITY_REGISTRY', code: 'E', label: 'Capability Registry', subtitle: 'Device profile + local overrides' },
  { id: 'SPEECH_ADAPTER', code: 'F', label: 'Offline Speech Adapter', subtitle: 'STT with text fallback -> D' },
  { id: 'TTS_ADAPTER', code: 'G', label: 'Text-to-Speech Adapter', subtitle: 'SpeechSynthesis -> C' },
  { id: 'KNOWLEDGE_MENU_AI', code: 'H', label: 'Local Knowledge / Menu AI', subtitle: 'Offline help & chips -> D' },
  { id: 'APPROVAL_GATE', code: 'I', label: 'User Approval Gate', subtitle: 'Read-only auto · Actions prompt' },
  { id: 'DEVICE_ACTION', code: 'J', label: 'Android Intent / Device Action', subtitle: 'Allowlisted action execution' },
];

export const CAPABILITY_CATALOG: ReadonlyArray<CapabilityDescriptor> = [
  {
    id: 'adapter.speech_stt',
    title: 'Offline Speech Adapter',
    category: 'ADAPTER',
    riskLevel: 'READ_ONLY',
    androidIntent: 'android.speech.action.RECOGNIZE_SPEECH',
    webEquivalent: 'Web Speech API + text fallback',
    description: 'Captures voice transcript and routes it back into the Local Intent Router.',
    minAndroidApi: 29,
  },
  {
    id: 'adapter.tts',
    title: 'Text-to-Speech Adapter',
    category: 'ADAPTER',
    riskLevel: 'READ_ONLY',
    androidIntent: 'android.intent.action.TTS_SERVICE',
    webEquivalent: 'window.speechSynthesis (local voices)',
    description: 'Speaks assistant replies and reports playback state back to the Session.',
    minAndroidApi: 29,
  },
  {
    id: 'query.menu_help',
    title: 'Local Knowledge / Menu AI',
    category: 'QUERY',
    riskLevel: 'READ_ONLY',
    androidIntent: null,
    webEquivalent: 'Deterministic offline command guide',
    description: 'Answers help, capability, and command-menu queries with zero network calls.',
    minAndroidApi: 29,
  },
  {
    id: 'query.workspace_status',
    title: 'Workspace Status Query',
    category: 'QUERY',
    riskLevel: 'READ_ONLY',
    androidIntent: null,
    webEquivalent: 'Reads live HUD state snapshot',
    description: 'Reports active shader, RGB mode, Unicritic score, and lattice integrity.',
    minAndroidApi: 29,
  },
  {
    id: 'query.device_profile',
    title: 'Device Capability Readout',
    category: 'QUERY',
    riskLevel: 'READ_ONLY',
    androidIntent: null,
    webEquivalent: 'Reads detected traits + local overrides',
    description: 'Lists current device class, API profile, speech/TTS support, and active overrides.',
    minAndroidApi: 29,
  },
  {
    id: 'nav.switch_tab',
    title: 'Open HUD Subsystem',
    category: 'NAVIGATION',
    riskLevel: 'READ_ONLY',
    androidIntent: 'com.steelsalloys.leeg.ACTION_OPEN_MODULE',
    webEquivalent: 'Switches active cockpit tab',
    description: 'Navigates to Tunnel, EEG/RGB, Unicritic, Codex, SPECT, Control, OFSM, or Ops.',
    minAndroidApi: 29,
  },
  {
    id: 'action.set_shader',
    title: 'Switch GLSL Shader',
    category: 'WORKSPACE',
    riskLevel: 'ACTION_MUTATING',
    androidIntent: 'com.steelsalloys.leeg.ACTION_SET_SHADER',
    webEquivalent: 'Mutates active WebGL shader preset',
    description: 'Changes the active 3D raymarch shader (requires approval).',
    minAndroidApi: 29,
  },
  {
    id: 'action.set_rgb_mode',
    title: 'Switch RGB Cognitive Mode',
    category: 'WORKSPACE',
    riskLevel: 'ACTION_MUTATING',
    androidIntent: 'com.steelsalloys.leeg.ACTION_SET_RGB_MODE',
    webEquivalent: 'Updates shader RGB mode tint',
    description: 'Switches between Creativity, Truth, Focus, or Bio-Sync modes (requires approval).',
    minAndroidApi: 29,
  },
  {
    id: 'action.heal_lattice',
    title: 'Repackage & Heal Lattice',
    category: 'WORKSPACE',
    riskLevel: 'ACTION_MUTATING',
    androidIntent: 'com.steelsalloys.leeg.ACTION_HEAL_LATTICE',
    webEquivalent: 'Triggers self-heal & resets perturbation',
    description: 'Runs a workspace lattice self-heal action (requires approval).',
    minAndroidApi: 29,
  },
  {
    id: 'action.open_export',
    title: 'Open Audit & Export Hub',
    category: 'DEVICE_INTENT',
    riskLevel: 'ACTION_MUTATING',
    androidIntent: 'android.intent.action.CREATE_DOCUMENT',
    webEquivalent: 'Opens local Preset & Export modal',
    description: 'Prepares local JSON/CSV/Markdown workspace export (requires approval).',
    minAndroidApi: 29,
  },
  {
    id: 'action.protocol_o',
    title: 'Open Protocol O Probes',
    category: 'DEVICE_INTENT',
    riskLevel: 'ACTION_MUTATING',
    androidIntent: 'com.steelsalloys.leeg.ACTION_PROTOCOL_O',
    webEquivalent: 'Opens local Integrity Core modal',
    description: 'Launches deterministic local diagnostics modal (requires approval).',
    minAndroidApi: 29,
  },
  {
    id: 'action.open_lattice',
    title: 'Launch Lattice II Overlay',
    category: 'WORKSPACE',
    riskLevel: 'ACTION_MUTATING',
    androidIntent: 'com.steelsalloys.leeg.ACTION_AMBIENT_LATTICE',
    webEquivalent: 'Opens Sub-Threshold Lattice II mesh',
    description: 'Launches full-screen interactive mesh overlay (requires approval).',
    minAndroidApi: 29,
  },
];

export interface QuickMenuItem {
  id: string;
  label: string;
  command: string;
  riskLevel: IntentRiskLevel;
}

export const QUICK_MENU_ITEMS: ReadonlyArray<QuickMenuItem> = [
  { id: 'm-status', label: 'Check status', command: 'status', riskLevel: 'READ_ONLY' },
  { id: 'm-device', label: 'Device profile', command: 'device profile', riskLevel: 'READ_ONLY' },
  { id: 'm-help', label: 'Menu & help', command: 'help', riskLevel: 'READ_ONLY' },
  { id: 'm-tunnel', label: 'Open Tunnel', command: 'open tunnel', riskLevel: 'READ_ONLY' },
  { id: 'm-ops', label: 'Open Ops', command: 'open ops', riskLevel: 'READ_ONLY' },
  { id: 'm-shader', label: 'Shader: Fractal', command: 'switch shader fractal', riskLevel: 'ACTION_MUTATING' },
  { id: 'm-rgb', label: 'RGB: Truth', command: 'set mode truth', riskLevel: 'ACTION_MUTATING' },
  { id: 'm-heal', label: 'Heal lattice', command: 'heal lattice', riskLevel: 'ACTION_MUTATING' },
  { id: 'm-export', label: 'Open export', command: 'export audit', riskLevel: 'ACTION_MUTATING' },
];

const OVERRIDE_STORAGE_PREFIX = 'sy4_assistant_device_overrides_v1::';

function hashShort(raw: string): string {
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function getSpeechRecognitionCtor(): (new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => unknown;
    webkitSpeechRecognition?: new () => unknown;
  };
  return (win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null) as ReturnType<
    typeof getSpeechRecognitionCtor
  >;
}

export function detectDeviceCapabilities(): DeviceCapabilityProfile {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      deviceSignature: 'ssr-default',
      deviceClass: 'desktop',
      platformLabel: 'Unknown',
      userAgentSummary: 'Non-browser environment',
      screenSummary: '0x0',
      touchCapable: false,
      onLine: false,
      speechSttAvailable: false,
      ttsAvailable: false,
      micApiAvailable: false,
      roleAssistantEligible: false,
      detectedAndroidApi: null,
      lastDetectedIso: new Date().toISOString(),
    };
  }

  const ua = navigator.userAgent || '';
  const lowerUa = ua.toLowerCase();
  const touchCapable = (navigator.maxTouchPoints ?? 0) > 0 || 'ontouchstart' in window;
  const minDim = Math.min(window.innerWidth || 1024, window.innerHeight || 768);
  const isAndroid = lowerUa.includes('android');
  const isMobile = /iphone|ipod|android.*mobile|windows phone/.test(lowerUa) || (touchCapable && minDim < 600);
  const isTablet = /ipad|android(?!.*mobile)/.test(lowerUa) || (touchCapable && minDim >= 600 && minDim < 1024);

  const deviceClass: DeviceClass = isMobile ? 'mobile' : isTablet ? 'tablet' : 'desktop';

  let detectedAndroidApi: number | null = null;
  if (isAndroid) {
    const match = ua.match(/Android\s+(\d+)/i);
    if (match?.[1]) {
      const major = parseInt(match[1], 10);
      if (major >= 16) detectedAndroidApi = 36;
      else if (major === 15) detectedAndroidApi = 35;
      else if (major === 14) detectedAndroidApi = 34;
      else if (major === 13) detectedAndroidApi = 33;
      else if (major === 12) detectedAndroidApi = 31;
      else if (major === 11) detectedAndroidApi = 30;
      else if (major === 10) detectedAndroidApi = 29;
    }
  }

  const platformLabel = isAndroid
    ? `Android WebView/Browser${detectedAndroidApi ? ` (est. API ${detectedAndroidApi})` : ''}`
    : lowerUa.includes('mac os')
      ? 'macOS Browser'
      : lowerUa.includes('windows')
        ? 'Windows Browser'
        : lowerUa.includes('iphone') || lowerUa.includes('ipad')
          ? 'iOS / iPadOS Browser'
          : lowerUa.includes('linux')
            ? 'Linux Browser'
            : navigator.platform || 'Web Browser';

  const engine = lowerUa.includes('edg/')
    ? 'Edge'
    : lowerUa.includes('chrome/')
      ? 'Chromium'
      : lowerUa.includes('firefox/')
        ? 'Firefox'
        : lowerUa.includes('safari/')
          ? 'Safari'
          : 'Generic';

  const screenSummary = `${window.screen?.width ?? window.innerWidth}×${window.screen?.height ?? window.innerHeight}`;
  const sig = hashShort(`${deviceClass}|${platformLabel}|${engine}|${screenSummary}`);

  return {
    deviceSignature: sig,
    deviceClass,
    platformLabel,
    userAgentSummary: `${engine} · ${deviceClass}`,
    screenSummary,
    touchCapable,
    onLine: navigator.onLine,
    speechSttAvailable: getSpeechRecognitionCtor() !== null,
    ttsAvailable: Boolean(ANDROID_TTS_BRIDGE || typeof window.speechSynthesis !== 'undefined'),
    micApiAvailable: Boolean(navigator.mediaDevices?.getUserMedia),
    // Web browsers cannot claim native Android RoleManager.ROLE_ASSISTANT.
    roleAssistantEligible: false,
    detectedAndroidApi,
    lastDetectedIso: new Date().toISOString(),
  };
}

export function createDefaultOverrides(profile: DeviceCapabilityProfile): DeviceAdjustmentOverrides {
  return {
    deviceLabel: `${profile.platformLabel} (${profile.deviceSignature.slice(0, 4)})`,
    forceTextOnly: !profile.speechSttAvailable,
    ttsEnabled: profile.ttsAvailable,
    ttsRate: 1.0,
    ttsVoiceName: '',
    requireApprovalForNavigation: false,
    offlineStrictMode: true,
    targetAndroidApiHint: profile.detectedAndroidApi ? (String(Math.min(36, Math.max(29, profile.detectedAndroidApi))) as ApiProfileHint) : 'AUTO',
    disabledCapabilities: [],
  };
}

export function loadDeviceOverrides(profile: DeviceCapabilityProfile): DeviceAdjustmentOverrides {
  const defaults = createDefaultOverrides(profile);
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(OVERRIDE_STORAGE_PREFIX + profile.deviceSignature);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DeviceAdjustmentOverrides>;
    return {
      deviceLabel: typeof parsed.deviceLabel === 'string' && parsed.deviceLabel.trim() ? parsed.deviceLabel : defaults.deviceLabel,
      forceTextOnly: typeof parsed.forceTextOnly === 'boolean' ? parsed.forceTextOnly : defaults.forceTextOnly,
      ttsEnabled: typeof parsed.ttsEnabled === 'boolean' ? parsed.ttsEnabled : defaults.ttsEnabled,
      ttsRate: typeof parsed.ttsRate === 'number' && Number.isFinite(parsed.ttsRate) ? Math.min(1.4, Math.max(0.7, parsed.ttsRate)) : defaults.ttsRate,
      ttsVoiceName: typeof parsed.ttsVoiceName === 'string' ? parsed.ttsVoiceName : defaults.ttsVoiceName,
      requireApprovalForNavigation: typeof parsed.requireApprovalForNavigation === 'boolean' ? parsed.requireApprovalForNavigation : defaults.requireApprovalForNavigation,
      offlineStrictMode: typeof parsed.offlineStrictMode === 'boolean' ? parsed.offlineStrictMode : defaults.offlineStrictMode,
      targetAndroidApiHint: (['AUTO', '29', '30', '31', '36'].includes(String(parsed.targetAndroidApiHint))
        ? parsed.targetAndroidApiHint
        : defaults.targetAndroidApiHint) as ApiProfileHint,
      disabledCapabilities: Array.isArray(parsed.disabledCapabilities)
        ? parsed.disabledCapabilities.filter((x): x is string => typeof x === 'string')
        : [],
    };
  } catch {
    return defaults;
  }
}

export function saveDeviceOverrides(profile: DeviceCapabilityProfile, overrides: DeviceAdjustmentOverrides) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      OVERRIDE_STORAGE_PREFIX + profile.deviceSignature,
      JSON.stringify(overrides)
    );
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}

export function clearDeviceOverrides(profile: DeviceCapabilityProfile): DeviceAdjustmentOverrides {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(OVERRIDE_STORAGE_PREFIX + profile.deviceSignature);
    } catch {
      // Ignore storage errors
    }
  }
  return createDefaultOverrides(profile);
}

export function resolveCapabilities(
  profile: DeviceCapabilityProfile,
  overrides: DeviceAdjustmentOverrides
): ResolvedCapabilityEntry[] {
  const effectiveApi =
    overrides.targetAndroidApiHint !== 'AUTO'
      ? parseInt(overrides.targetAndroidApiHint, 10)
      : profile.detectedAndroidApi ?? 36;

  return CAPABILITY_CATALOG.map((cap) => {
    if (overrides.disabledCapabilities.includes(cap.id)) {
      return { ...cap, availability: 'OVERRIDDEN_OFF', reason: 'Disabled in local device adjustments' };
    }
    if (effectiveApi < cap.minAndroidApi) {
      return { ...cap, availability: 'UNAVAILABLE', reason: `Requires Android API ${cap.minAndroidApi}+` };
    }
    if (cap.id === 'adapter.speech_stt') {
      if (overrides.forceTextOnly) {
        return { ...cap, availability: 'FALLBACK', reason: 'Text-only fallback forced locally' };
      }
      if (!profile.speechSttAvailable) {
        return { ...cap, availability: 'FALLBACK', reason: 'Browser STT unavailable — using text fallback' };
      }
      return { ...cap, availability: 'READY', reason: 'Web Speech API ready (text fallback also active)' };
    }
    if (cap.id === 'adapter.tts') {
      if (!overrides.ttsEnabled) {
        return { ...cap, availability: 'OVERRIDDEN_OFF', reason: 'Muted in local device adjustments' };
      }
      if (!profile.ttsAvailable) {
        return { ...cap, availability: 'UNAVAILABLE', reason: 'SpeechSynthesis unavailable on this browser' };
      }
      return { ...cap, availability: 'READY', reason: `SpeechSynthesis ready (${overrides.ttsRate.toFixed(1)}×)` };
    }
    if (cap.category === 'NAVIGATION' && overrides.requireApprovalForNavigation) {
      return { ...cap, availability: 'READY', reason: 'Strict override active — prompts approval gate' };
    }
    return {
      ...cap,
      availability: 'READY',
      reason: cap.riskLevel === 'READ_ONLY' ? 'Auto-executes locally' : 'Requires User Approval Gate',
    };
  });
}

export function routeLocalIntent(
  rawText: string,
  source: 'SPEECH' | 'TEXT' | 'MENU_AI',
  overrides: DeviceAdjustmentOverrides
): RoutedIntent {
  const clean = rawText.trim();
  const q = clean.toLowerCase();
  const id = `intent-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  // 1. Help / menu AI
  if (!q || /\b(help|menu|commands|what can you do|options|guide)\b/.test(q)) {
    return {
      id,
      rawText: clean || 'help',
      capabilityId: 'query.menu_help',
      label: 'Show Local Knowledge Menu',
      riskLevel: 'READ_ONLY',
      params: {},
      source,
      androidIntent: null,
    };
  }

  // 2. Device profile / adjustments query
  if (/\b(device|capability|capabilities|api level|override|hardware|mic|tts)\b/.test(q)) {
    return {
      id,
      rawText: clean,
      capabilityId: 'query.device_profile',
      label: 'Read Device Capability Profile',
      riskLevel: 'READ_ONLY',
      params: {},
      source,
      androidIntent: null,
    };
  }

  // 3. Status query
  if (/\b(status|summary|health|report|score|state|integrity)\b/.test(q)) {
    return {
      id,
      rawText: clean,
      capabilityId: 'query.workspace_status',
      label: 'Check Workspace Status',
      riskLevel: 'READ_ONLY',
      params: {},
      source,
      androidIntent: null,
    };
  }

  // 4. Navigation intents
  const tabMap: Array<{ match: RegExp; tab: HudTab; title: string }> = [
    { match: /\btunnel\b/, tab: 'TUNNEL', title: 'Open Tunnel Tab' },
    { match: /\b(eeg|biometric|biometrics)\b/, tab: 'BIOMETRICS', title: 'Open EEG / RGB Tab' },
    { match: /\bunicritic\b/, tab: 'UNICRITIC', title: 'Open Unicritic Tab' },
    { match: /\bcodex\b/, tab: 'CODEX', title: 'Open Codex Tab' },
    { match: /\bspect\b/, tab: 'SPECT', title: 'Open SPECT Tab' },
    { match: /\bcontrol\b/, tab: 'CONTROL', title: 'Open Control Tab' },
    { match: /\bofsm\b/, tab: 'OFSM', title: 'Open OFSM Tab' },
    { match: /\b(ops|android|compat|compatibility)\b/, tab: 'OPS', title: 'Open Ops Tab' },
  ];
  if (/\b(open|go to|show|navigate|tab)\b/.test(q)) {
    const hit = tabMap.find((entry) => entry.match.test(q));
    if (hit) {
      return {
        id,
        rawText: clean,
        capabilityId: 'nav.switch_tab',
        label: hit.title,
        riskLevel: overrides.requireApprovalForNavigation ? 'ACTION_MUTATING' : 'READ_ONLY',
        params: { tab: hit.tab },
        source,
        androidIntent: 'com.steelsalloys.leeg.ACTION_OPEN_MODULE',
      };
    }
  }

  // 5. Shader switch (mutating action)
  if (/\b(shader|fractal|mandelbulb|voronoi|crystal|hex)\b/.test(q)) {
    const shader: ShaderPresetKey = q.includes('fractal') || q.includes('mandelbulb')
      ? 'fractal'
      : q.includes('voronoi')
        ? 'voronoi'
        : q.includes('crystal')
          ? 'crystal_neural'
          : 'hex_reflex';
    return {
      id,
      rawText: clean,
      capabilityId: 'action.set_shader',
      label: `Switch Shader → ${shader}`,
      riskLevel: 'ACTION_MUTATING',
      params: { shader },
      source,
      androidIntent: 'com.steelsalloys.leeg.ACTION_SET_SHADER',
    };
  }

  // 6. RGB cognitive mode (mutating action)
  if (/\b(mode|rgb|creativity|truth|focus|bio-sync|biosync)\b/.test(q)) {
    const mode: RgbCognitiveModeId = q.includes('creativ')
      ? 'CREATIVITY'
      : q.includes('truth')
        ? 'TRUTH'
        : q.includes('bio')
          ? 'BIO_SYNC'
          : 'FOCUS';
    return {
      id,
      rawText: clean,
      capabilityId: 'action.set_rgb_mode',
      label: `Set RGB Mode → ${mode}`,
      riskLevel: 'ACTION_MUTATING',
      params: { mode },
      source,
      androidIntent: 'com.steelsalloys.leeg.ACTION_SET_RGB_MODE',
    };
  }

  // 7. Heal lattice (mutating action)
  if (/\b(heal|repackage|repair|stabilize)\b/.test(q)) {
    return {
      id,
      rawText: clean,
      capabilityId: 'action.heal_lattice',
      label: 'Repackage & Heal Lattice',
      riskLevel: 'ACTION_MUTATING',
      params: {},
      source,
      androidIntent: 'com.steelsalloys.leeg.ACTION_HEAL_LATTICE',
    };
  }

  // 8. Export / audit (mutating device action)
  if (/\b(export|audit|download|preset|backup)\b/.test(q)) {
    return {
      id,
      rawText: clean,
      capabilityId: 'action.open_export',
      label: 'Open Audit & Export Hub',
      riskLevel: 'ACTION_MUTATING',
      params: {},
      source,
      androidIntent: 'android.intent.action.CREATE_DOCUMENT',
    };
  }

  // 9. Protocol O (mutating action)
  if (/\b(protocol|probe|certificate|cert)\b/.test(q)) {
    return {
      id,
      rawText: clean,
      capabilityId: 'action.protocol_o',
      label: 'Open Protocol O Diagnostics',
      riskLevel: 'ACTION_MUTATING',
      params: {},
      source,
      androidIntent: 'com.steelsalloys.leeg.ACTION_PROTOCOL_O',
    };
  }

  // 10. Lattice II ambient overlay
  if (/\b(lattice|mesh|ambient|overlay)\b/.test(q)) {
    return {
      id,
      rawText: clean,
      capabilityId: 'action.open_lattice',
      label: 'Launch Sub-Threshold Lattice II',
      riskLevel: 'ACTION_MUTATING',
      params: {},
      source,
      androidIntent: 'com.steelsalloys.leeg.ACTION_AMBIENT_LATTICE',
    };
  }

  // Fallback to Local Knowledge / Menu AI so unknown phrasing never executes anything unsafe
  return {
    id,
    rawText: clean,
    capabilityId: 'query.menu_help',
    label: 'Fallback → Local Menu AI',
    riskLevel: 'READ_ONLY',
    params: { unmatched: clean },
    source: 'MENU_AI',
    androidIntent: null,
  };
}

export function createApprovalRequest(
  intent: RoutedIntent,
  capability: ResolvedCapabilityEntry | undefined
): ApprovalRequest {
  const blocked =
    !capability ||
    capability.availability === 'OVERRIDDEN_OFF' ||
    capability.availability === 'UNAVAILABLE';
  return {
    requestId: `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    intent,
    summary: blocked
      ? `Blocked by local device policy: ${capability?.reason ?? 'Unknown capability'}`
      : `Approve "${intent.label}"?`,
    authorityVerdict: blocked ? 'BLOCKED_BY_OVERRIDE' : 'NEEDS_HUMAN_CHECK',
    payloadPreview: JSON.stringify(
      {
        capability: intent.capabilityId,
        androidIntent: intent.androidIntent ?? 'web-local-only',
        params: intent.params,
      },
      null,
      0
    ),
    status: blocked ? 'BLOCKED' : 'PENDING',
    createdIso: new Date().toISOString(),
  };
}

export function executeReadOnlyIntent(
  intent: RoutedIntent,
  profile: DeviceCapabilityProfile,
  overrides: DeviceAdjustmentOverrides,
  registry: ResolvedCapabilityEntry[],
  callbacks: AssistantActionCallbacks
): string {
  switch (intent.capabilityId) {
    case 'query.workspace_status': {
      const s = callbacks.getWorkspaceSummary();
      return `Status: Tab ${s.activeTab} · Shader ${s.activeShader} · RGB ${s.rgbMode} · Dominant EEG ${s.dominantFrequencyHz.toFixed(1)} Hz · Unicritic ${s.unicriticScore}% · Perturbation ${s.perturbationPct}%.`;
    }
    case 'query.device_profile': {
      const readyCount = registry.filter((r) => r.availability === 'READY').length;
      const sttState = overrides.forceTextOnly
        ? 'text-only override'
        : profile.speechSttAvailable
          ? 'Web Speech ready'
          : 'text fallback';
      const ttsState = !overrides.ttsEnabled
        ? 'muted override'
        : profile.ttsAvailable
          ? `SpeechSynthesis ${overrides.ttsRate.toFixed(1)}×`
          : 'unavailable';
      return `Device "${overrides.deviceLabel}" (${profile.deviceClass}, ${profile.platformLabel}). API hint: ${overrides.targetAndroidApiHint}. STT: ${sttState}. TTS: ${ttsState}. Registry: ${readyCount}/${registry.length} ready.`;
    }
    case 'nav.switch_tab': {
      const tab = intent.params.tab as HudTab | undefined;
      if (tab) {
        callbacks.onNavigateTab(tab);
        return `Opened ${tab} tab.`;
      }
      return 'No target tab specified.';
    }
    case 'query.menu_help':
    default: {
      const unmatched = intent.params.unmatched;
      const prefix = unmatched ? `No direct command matched "${unmatched}". ` : '';
      return `${prefix}Local Menu AI ready. Read-only: "status", "device profile", "open tunnel", "open ops". Actions (prompt approval): "switch shader fractal", "set mode truth", "heal lattice", "export audit", "protocol o".`;
    }
  }
}

export function executeApprovedAction(
  intent: RoutedIntent,
  callbacks: AssistantActionCallbacks
): string {
  switch (intent.capabilityId) {
    case 'nav.switch_tab': {
      const tab = intent.params.tab as HudTab;
      callbacks.onNavigateTab(tab);
      return `Approved & executed navigation to ${tab}.`;
    }
    case 'action.set_shader': {
      const shader = intent.params.shader as ShaderPresetKey;
      callbacks.onSelectShader(shader);
      return `Approved & switched GLSL shader to ${shader}.`;
    }
    case 'action.set_rgb_mode': {
      const mode = intent.params.mode as RgbCognitiveModeId;
      callbacks.onSetRgbMode(mode);
      return `Approved & updated RGB cognitive mode to ${mode}.`;
    }
    case 'action.heal_lattice': {
      callbacks.onTriggerHeal();
      return 'Approved & ran lattice repackage/self-heal.';
    }
    case 'action.open_export': {
      callbacks.onOpenExport();
      return 'Approved & opened local Preset & Export Hub.';
    }
    case 'action.protocol_o': {
      callbacks.onRunProtocolO();
      return 'Approved & opened Protocol O Integrity Core probes.';
    }
    case 'action.open_lattice': {
      callbacks.onOpenLattice();
      return 'Approved & launched Sub-Threshold Lattice II overlay.';
    }
    default:
      return `Fail-closed: capability "${intent.capabilityId}" is not in the execution allowlist.`;
  }
}

export function speakLocalReply(
  text: string,
  profile: DeviceCapabilityProfile,
  overrides: DeviceAdjustmentOverrides,
  onDone?: (status: string) => void
): { spoke: boolean; status: string } {
  if (!overrides.ttsEnabled) {
    return { spoke: false, status: 'TTS muted by local device override' };
  }
  if (ANDROID_TTS_BRIDGE) {
    const nativeStatus = getNativeTtsStatus();
    if (nativeStatus && isNativeTtsUnavailableState(nativeStatus.state)) {
      const msg = nativeStatus.message || 'Native TTS unavailable for the device language';
      onDone?.(msg);
      return { spoke: false, status: msg };
    }
    if (nativeStatus && nativeStatus.state === 'initializing') {
      const msg = 'Native TTS initializing — text reply only';
      return { spoke: false, status: msg };
    }
    try {
      ANDROID_TTS_BRIDGE.speak(text, overrides.ttsRate, overrides.ttsVoiceName || '');
      return { spoke: true, status: `Speaking via AndroidTts (${overrides.ttsRate.toFixed(1)}×)` };
    } catch {
      const msg = 'Native TTS unavailable for the device language';
      onDone?.(msg);
      return { spoke: false, status: msg };
    }
  }
  if (!profile.ttsAvailable || typeof window === 'undefined' || !window.speechSynthesis) {
    return { spoke: false, status: 'SpeechSynthesis unavailable — text reply only' };
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = overrides.ttsRate;
    if (overrides.ttsVoiceName) {
      const match = window.speechSynthesis.getVoices().find((v) => v.name === overrides.ttsVoiceName);
      if (match) utter.voice = match;
    }
    utter.onend = () => onDone?.('TTS finished → Session');
    utter.onerror = () => onDone?.('TTS playback interrupted → Session');
    window.speechSynthesis.speak(utter);
    return { spoke: true, status: `Speaking via SpeechSynthesis (${overrides.ttsRate.toFixed(1)}×)` };
  } catch {
    return { spoke: false, status: 'SpeechSynthesis failed — text reply only' };
  }
}

export function listLocalTtsVoices(): SpeechSynthesisVoice[] {
  const nativeVoices = readBridgeVoices();
  let browserVoices: SpeechSynthesisVoice[] = [];
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      browserVoices = window.speechSynthesis.getVoices();
    } catch {
      browserVoices = [];
    }
  }
  if (nativeVoices.length === 0) return browserVoices;
  const seen = new Set<string>();
  const merged: SpeechSynthesisVoice[] = [];
  for (const voice of nativeVoices) {
    if (!seen.has(voice.name)) {
      seen.add(voice.name);
      merged.push(voice);
    }
  }
  for (const voice of browserVoices) {
    if (!seen.has(voice.name)) {
      seen.add(voice.name);
      merged.push(voice);
    }
  }
  return merged;
}

export function startBrowserSpeechRecognition(
  onTranscript: (text: string) => void,
  onError: (message: string) => void,
  onEnd: () => void
): { stop: () => void } | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    onError('Browser speech recognition is unavailable — use the text input fallback.');
    return null;
  }
  try {
    const rec = new Ctor();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
      if (transcript.trim()) onTranscript(transcript.trim());
    };
    rec.onerror = (ev) => {
      onError(`Speech adapter fallback (${ev.error || 'blocked'}) — use text command bar.`);
    };
    rec.onend = () => onEnd();
    rec.start();
    return {
      stop: () => {
        try {
          rec.stop();
        } catch {
          // Ignore already stopped recognizer
        }
      },
    };
  } catch {
    onError('Unable to start browser speech recognition — use text input fallback.');
    return null;
  }
}
