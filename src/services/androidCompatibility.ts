export type CompatPriority = 'P0' | 'P1' | 'P2' | 'P3' | 'P4';

export type CompatStatusKind = 'SCAFFOLDED' | 'SIMULATED' | 'DEFERRED';

export interface AndroidCompatItem {
  id: string;
  component: string;
  priority: CompatPriority;
  apiScope: string;
  webStatus: string;
  androidStatus: string;
  statusKind: CompatStatusKind;
  acceptanceTest: string;
}

export interface ApiLevelTarget {
  label: string;
  api: string;
  role: string;
  status: string;
  verified: boolean;
}

export const ANDROID_API_TARGETS: ApiLevelTarget[] = [
  { label: 'Android 10', api: 'API 29', role: 'Minimum supported SDK', status: 'Configured in :app (CI pending)', verified: false },
  { label: 'Android 11', api: 'API 30', role: 'CI emulator install target', status: 'Queued in Android workflow', verified: false },
  { label: 'Android 12+', api: 'API 31+', role: 'Runtime BLE scan/connect flags', status: 'Declared in manifest', verified: false },
  { label: 'Android 16', api: 'API 36', role: 'Target SDK & 2nd CI matrix', status: 'Configured in :app (CI pending)', verified: false },
];

export const ANDROID_COMPAT_MATRIX: AndroidCompatItem[] = [
  {
    id: 'p0-gradle',
    component: 'Native :app module & Gradle config',
    priority: 'P0',
    apiScope: 'API 29–36',
    webStatus: 'React root retained separately',
    androidStatus: 'Scaffolded beside web root (CI pending)',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'Gradle recognizes :app and builds offline debug APK',
  },
  {
    id: 'p0-ci',
    component: 'Android CI, pinned Actions & scripts',
    priority: 'P0',
    apiScope: 'API 30 / 36',
    webStatus: 'Vite Pages deploy separated',
    androidStatus: 'Pinned & repaired (run pending)',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'Real APK SHA256SUMS + API 30/36 emulator verify',
  },
  {
    id: 'p1-gate',
    component: 'TripartiteAuthorityGate (Ω > Δ > ◈)',
    priority: 'P1',
    apiScope: 'API 29–36',
    webStatus: 'Browser simulation (TS)',
    androidStatus: 'Kotlin port + JUnit tests (CI pending)',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'Veto, consent & loop ceiling unit tests pass',
  },
  {
    id: 'p1-shield',
    component: 'ShieldLowstack & NetworkPolicy',
    priority: 'P1',
    apiScope: 'API 29–36',
    webStatus: 'Browser simulation (TS)',
    androidStatus: 'Kotlin port + JUnit tests (CI pending)',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'Path, intent-key & host allowlist tests pass',
  },
  {
    id: 'p1-pressure',
    component: 'PressureBandChecks',
    priority: 'P1',
    apiScope: 'API 29–36',
    webStatus: 'Browser simulation (TS)',
    androidStatus: 'Kotlin port + JUnit tests (CI pending)',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'Deterministic band clamping & hint tests pass',
  },
  {
    id: 'p1-odm',
    component: 'ODM loopback HTTP client',
    priority: 'P1',
    apiScope: 'API 29–36',
    webStatus: 'Simulated allowlist readout',
    androidStatus: 'Loopback 127.0.0.1:8420 client + tests',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'Loopback /api/health passes; LAN/public rejected',
  },
  {
    id: 'p1-vault',
    component: 'Persistence & Keystore boundary',
    priority: 'P1',
    apiScope: 'API 29–36',
    webStatus: 'Browser localStorage (not equivalent)',
    androidStatus: 'Room + Keystore deferred after P1',
    statusKind: 'SIMULATED',
    acceptanceTest: 'Never treat localStorage/SHA digest as device trust',
  },
  {
    id: 'p1-sensors',
    component: 'BLE / IMU / EEG hardware streams',
    priority: 'P1',
    apiScope: 'API 29–36',
    webStatus: 'Deterministic simulation',
    androidStatus: 'Permissions declared; drivers deferred',
    statusKind: 'SIMULATED',
    acceptanceTest: 'Hardware acquisition requires physical device test',
  },
  {
    id: 'p2-compose',
    component: 'Assistant Role / ACTION_ASSIST & Pipeline',
    priority: 'P2',
    apiScope: 'API 29–36',
    webStatus: 'Live Assist tab (mirrored contract)',
    androidStatus: 'ACTION_ASSIST + Kotlin session/router/registry + tests',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'ACTION_ASSIST launch, role check & router unit tests pass',
  },
  {
    id: 'p3-voice',
    component: 'Offline Speech & TTS Adapters',
    priority: 'P3',
    apiScope: 'API 29–36',
    webStatus: 'Browser SpeechSynthesis + STT text fallback',
    androidStatus: 'Kotlin adapter interfaces & device capability resolver (VoiceInteractionService deferred)',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'Fallback routing works offline without STT/TTS engine',
  },
  {
    id: 'p4-actions',
    component: 'User Approval Gate & Device Actions',
    priority: 'P4',
    apiScope: 'API 29–36',
    webStatus: 'Read-only auto · mutating actions gated',
    androidStatus: 'Allowlisted DeviceActionExecutor + ApprovalGate tests',
    statusKind: 'SCAFFOLDED',
    acceptanceTest: 'Mutating actions block until explicit user approval',
  },
];

export const ANDROID_VERIFY_COMMAND = './scripts/android_dev.sh all';
