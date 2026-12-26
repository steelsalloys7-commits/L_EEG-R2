import {
  TripartiteGateInput,
  TripartiteGateResult,
  runFourPhaseIntercycle,
} from './tripartiteGate';

export type NetProfile = 'OFFLINE' | 'LAN' | 'ONLINE';

export const ALLOWED_ONLINE_HOSTS = new Set(['discoveryprovider.audius.co']);

const FORBIDDEN_INTENT_KEY_TOKENS = [
  'api_key',
  'apikey',
  'secret',
  'token',
  'password',
  'auth_header',
  'bearer',
];

export function isPathStrictlyLocal(path: string): boolean {
  const trimmed = path.trim().toLowerCase();
  if (!trimmed) return false;
  const forbiddenPrefixes = ['http://', 'https://', 'ws://', 'wss://', 'ftp://', 's3://', 'gs://'];
  if (forbiddenPrefixes.some((p) => trimmed.startsWith(p))) return false;
  return (
    trimmed.startsWith('$home/.core-relay') ||
    trimmed.startsWith('/sdcard/') ||
    trimmed.startsWith('/data/') ||
    trimmed.startsWith('/own/dev/logic_states') ||
    trimmed.startsWith('1+ /own/dev/logic_states') ||
    trimmed.startsWith('sqlite:///') ||
    trimmed.startsWith('file:///') ||
    trimmed.startsWith('127.0.0.1')
  );
}

export function isLocalPathSecured(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed || trimmed.includes('..')) return false;
  return isPathStrictlyLocal(trimmed);
}

export function isLoopbackOrPrivate(host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.local')) return true;
  const parts = h.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  return nums[0] === 10 || (nums[0] === 172 && nums[1] >= 16 && nums[1] <= 31) || (nums[0] === 192 && nums[1] === 168);
}

export function isNetworkUrlAllowed(profile: NetProfile, url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  const scheme = parsed.protocol.replace(':', '').toLowerCase();
  const host = parsed.hostname.toLowerCase();
  if (profile === 'OFFLINE') return false;
  if (profile === 'LAN') return (scheme === 'http' || scheme === 'https') && isLoopbackOrPrivate(host);
  return scheme === 'https' && ALLOWED_ONLINE_HOSTS.has(host);
}

export function isOnlineUrlSecured(url: string | undefined, allowOnlineEgress: boolean): boolean {
  if (!allowOnlineEgress || !url?.trim()) return false;
  return isNetworkUrlAllowed('ONLINE', url);
}

export function findForbiddenIntentKeys(keys: string[]): string[] {
  return keys
    .filter((key) => {
      const lower = key.toLowerCase();
      return FORBIDDEN_INTENT_KEY_TOKENS.some((tok) => lower.includes(tok));
    })
    .sort();
}

export interface ShieldDualSecurityInput {
  localPath: string;
  onlineUrl?: string;
  allowOnlineEgress: boolean;
  intentExtrasKeys: string[];
  gateInput: TripartiteGateInput;
}

export interface ShieldDualSecurityVerdict {
  localPathAllowed: boolean;
  onlineEgressAllowed: boolean;
  sanitizedForbiddenKeys: string[];
  gateResult: TripartiteGateResult;
  dualSecured: boolean;
  summary: string;
}

export function evaluateDualSecured(input: ShieldDualSecurityInput): ShieldDualSecurityVerdict {
  const localOk = isLocalPathSecured(input.localPath);
  const onlineOk = input.allowOnlineEgress ? isOnlineUrlSecured(input.onlineUrl, true) : true;
  const forbiddenKeys = findForbiddenIntentKeys(input.intentExtrasKeys);
  const intercycle = runFourPhaseIntercycle(input.gateInput);
  const gateAllowed = intercycle.gateResult.action === 'ALLOW_SIGN';
  const dualSecured = localOk && onlineOk && forbiddenKeys.length === 0 && gateAllowed;

  const onlineStatus = !input.allowOnlineEgress ? 'AIRGAPPED' : onlineOk ? 'ALLOWLISTED_HTTPS' : 'BLOCKED';
  const summary = `LOCAL=${localOk ? 'SECURED' : 'BLOCKED'} | ONLINE=${onlineStatus} | INTENT_STRIPPED=${forbiddenKeys.length} | GATE=${intercycle.gateResult.action}`;

  return {
    localPathAllowed: localOk,
    onlineEgressAllowed: input.allowOnlineEgress && onlineOk && gateAllowed,
    sanitizedForbiddenKeys: forbiddenKeys,
    gateResult: intercycle.gateResult,
    dualSecured,
    summary,
  };
}
