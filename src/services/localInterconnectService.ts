import { DEFAULT_FORWARD_TUNNEL_PARSE, ForwardTunnelParseResult } from '../types/axiom';
import { sha256Hex } from './cryptoService';
import { isPathStrictlyLocal } from './shieldLowstackPolicy';

export type LocalEndpointCategory = 'PDF-05 RELAY' | 'ROOM SQLITE' | 'ASSET ENCLAVE';

export interface LocalInterconnectNode {
  id: string;
  code: string;
  category: LocalEndpointCategory;
  localPath: string;
  transportMode: string;
  isStrictlyLocal: boolean;
  latencyMicros: number;
  hopSha256: string;
}

export interface ServerlessLocalDeployState {
  checkPassTrueOnly: boolean;
  assertionToken: string;
  zeroEgressVerified: boolean;
  sha256SealVerified: boolean;
  roomAuditVerified: boolean;
  onlyLocalLogicFlag: boolean;
  activeNodeId: string;
  deployEpoch: number;
  roomAuditRecordCount: number;
  interconnectSealSha256: string;
  statusSummary: string;
  nodes: LocalInterconnectNode[];
}

function computeHopSha256(node: Omit<LocalInterconnectNode, 'hopSha256'>, seedSha256: string): string {
  const payload = `HOP=${node.id}|CODE=${node.code}|PATH=${node.localPath}|MODE=${node.transportMode}|LOCAL=${node.isStrictlyLocal}|SEED=${seedSha256.slice(0, 32)}`;
  return sha256Hex(payload);
}

export function buildDefaultInterconnectNodes(
  forwardParse: ForwardTunnelParseResult = DEFAULT_FORWARD_TUNNEL_PARSE,
  continuitySha256 = '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4'
): LocalInterconnectNode[] {
  const raw: Omit<LocalInterconnectNode, 'hopSha256'>[] = [
    {
      id: 'DEST-1',
      code: 'ADB-127',
      category: 'PDF-05 RELAY',
      localPath: forwardParse.legalTargets[0]?.path ?? '$HOME/.core-relay/dist/PortfolioRelay.apk',
      transportMode: '127.0.0.1:5555 Loopback Bridge',
      isStrictlyLocal: true,
      latencyMicros: 38,
    },
    {
      id: 'DEST-2',
      code: 'LOCAL-APK',
      category: 'PDF-05 RELAY',
      localPath: forwardParse.legalTargets[1]?.path ?? '/sdcard/Download/PortfolioRelay-core.apk',
      transportMode: 'file:///sdcard Package Installer',
      isStrictlyLocal: true,
      latencyMicros: 54,
    },
    {
      id: 'DEST-3',
      code: 'CORE-VAULT',
      category: 'PDF-05 RELAY',
      localPath: forwardParse.legalTargets[2]?.path ?? '$HOME/.core-relay/core/PortfolioRelay-core.apk',
      transportMode: 'chmod 0400 Read-Only Enclave',
      isStrictlyLocal: true,
      latencyMicros: 29,
    },
    {
      id: 'DEST-4',
      code: 'LOOP-STAGE',
      category: 'PDF-05 RELAY',
      localPath: forwardParse.legalTargets[3]?.path ?? '$HOME/.core-relay/local/PortfolioRelay-local.apk',
      transportMode: '127.0.0.1 Serverless Stage',
      isStrictlyLocal: true,
      latencyMicros: 31,
    },
    {
      id: 'NODE-5',
      code: 'SPECT-SQLITE',
      category: 'ROOM SQLITE',
      localPath: 'sqlite:///data/user/0/com.example/databases/sy4_eeg_spect_local.db',
      transportMode: 'LocalStorage Vault WAL Mirror',
      isStrictlyLocal: true,
      latencyMicros: 46,
    },
    {
      id: 'NODE-6',
      code: 'ASSET-VAULT',
      category: 'ASSET ENCLAVE',
      localPath: 'file:///android_asset/axiom_glsl_codex_as_core.bundle',
      transportMode: 'Zero-Egress Asset & Shader Bus',
      isStrictlyLocal: true,
      latencyMicros: 24,
    },
  ];
  return raw.map((n) => ({ ...n, hopSha256: computeHopSha256(n, continuitySha256) }));
}

export function evaluateDeployGate(params: {
  nodes: LocalInterconnectNode[];
  forwardParse: ForwardTunnelParseResult;
  asCoreToken: string;
  continuitySha256: string;
  sha256Verified: boolean;
  roomAuditVerified: boolean;
  deployEpoch: number;
  roomAuditRecordCount: number;
  activeNodeId?: string;
}): ServerlessLocalDeployState {
  const {
    nodes,
    forwardParse,
    asCoreToken,
    continuitySha256,
    sha256Verified,
    roomAuditVerified,
    deployEpoch,
    roomAuditRecordCount,
    activeNodeId = 'DEST-1',
  } = params;

  const updatedNodes: LocalInterconnectNode[] = nodes.map((n) => {
    const strictlyLocal = isPathStrictlyLocal(n.localPath);
    const updated = { ...n, isStrictlyLocal: strictlyLocal };
    return { ...updated, hopSha256: computeHopSha256(updated, continuitySha256) };
  });

  const zeroEgress =
    updatedNodes.length > 0 &&
    updatedNodes.every((n) => n.isStrictlyLocal) &&
    forwardParse.onlyLocalLogicFlag &&
    forwardParse.bracketDepthBalanced;

  const manifestPayload = [
    'INFRA=SERVERLESS_LOCAL_ONLY_WAY',
    `EPOCH=${deployEpoch}`,
    `ONLY_LOCAL_LOGIC=${forwardParse.onlyLocalLogicFlag ? 1 : 0}`,
    `GRAMMAR=${forwardParse.rawGrammar}`,
    `AS_CORE=${asCoreToken}`,
    `CONTINUITY=${continuitySha256}`,
    ...updatedNodes.map((n) => `${n.id}=${n.localPath}:${n.hopSha256.slice(0, 16)}`),
  ].join('|');

  const sealSha = sha256Hex(manifestPayload);
  const shaSealOk = sha256Verified && sealSha.length === 64;
  const passTrueOnly = zeroEgress && shaSealOk && roomAuditVerified;

  const statusSummary = passTrueOnly
    ? `SERVERLESS INFRA DEPLOY: check:pass:true_only · 6/6 Local Paths Bridged · Zero Egress · SHA-256 & Local Audit Sealed (Epoch #${deployEpoch})`
    : !zeroEgress
      ? 'DEPLOY HALTED [check:pass:false] · Non-local egress path detected in Interconnect Mesh! Remediate required.'
      : !shaSealOk
        ? 'DEPLOY HALTED [check:pass:false] · SHA-256 script or continuity digest mismatch.'
        : 'DEPLOY HALTED [check:pass:false] · Local SPECT audit parity check pending.';

  return {
    checkPassTrueOnly: passTrueOnly,
    assertionToken: passTrueOnly ? 'check:pass:true_only' : 'check:pass:false [BLOCKED]',
    zeroEgressVerified: zeroEgress,
    sha256SealVerified: shaSealOk,
    roomAuditVerified,
    onlyLocalLogicFlag: forwardParse.onlyLocalLogicFlag,
    activeNodeId,
    deployEpoch,
    roomAuditRecordCount,
    interconnectSealSha256: sealSha,
    statusSummary,
    nodes: updatedNodes,
  };
}

export function buildServerlessDeployManifestScript(state: ServerlessLocalDeployState): string {
  const lines = state.nodes
    .map(
      (n) =>
        `    ("${n.id}", "${n.code}", "${n.localPath}", ${n.isStrictlyLocal}), // hop_sha256=${n.hopSha256.slice(0, 16)}`
    )
    .join('\n');
  return `// LOCAL ONLY PATHS INTERCONNECT -> SERVERLESS INFRA DEPLOY
// Gate Assertion: ${state.assertionToken} (Epoch #${state.deployEpoch})
pub const ONLY_LOCAL_LOGIC: u8 = ${state.onlyLocalLogicFlag ? 1 : 0};
pub const DEPLOY_GATE_ASSERTION: &str = "${state.assertionToken}";
pub const INTERCONNECT_SEAL_SHA256: &str = "${state.interconnectSealSha256}";

pub const LOCAL_INTERCONNECT_MESH: [(&str, &str, &str, bool); 6] = [
${lines}
];`;
}
