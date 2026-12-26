export type PipelineStageId =
  | 'FLUID'
  | 'STRING_STATIC'
  | 'STATIC_MIND1'
  | 'DEEP_FLUID'
  | 'DEEP_MIND2'
  | 'DEFENSE'
  | 'SIGN_OUTPUT'
  | 'LOOP_CYCLE';

export interface PipelineStageSpec {
  id: PipelineStageId;
  orderLabel: string;
  title: string;
  subtitle: string;
  description: string;
  isLoop?: boolean;
  streamLines: string[];
}

export const PIPELINE_STAGES: PipelineStageSpec[] = [
  {
    id: 'FLUID',
    orderLabel: '01 · LAYER',
    title: 'FLUID',
    subtitle: 'Zero-Knowledge Ingesce — Reactive Input Persona',
    description:
      'BiasScore parsing (threshold > 0.7) · Decomposition [A=Event, B=Time, C=Action] · Emotional cypher stripping · gemini-2.5-flash | temp=0.1',
    streamLines: [
      '[STAGE 01: FLUID] Zero-Knowledge Ingesce — Reaktivní Vstupní Persona',
      '  ├─ Model: gemini-2.5-flash | temp=0.1 | BiasScore parsing (práh > 0.7 -> 0.84)',
      '  ├─ Dekompozice: [A=Událost, B=Čas, C=Akce] · Stripování emočního cypheru',
      '  └─ Výstup: Propositional units oddělené pro INPUT_A a INPUT_B (RULE_001 PASS)',
    ],
  },
  {
    id: 'STRING_STATIC',
    orderLabel: '→ · BRIDGE',
    title: 'STRING_STATIC',
    subtitle: 'Semantic Injection — Bridge Between FLUID & STATIC',
    description:
      'PARAFRAME_MAP realignment · Cypher remapping (Delusion → IdentityResponse) · SKSS/CLSL drift taxonomy',
    streamLines: [
      '[PŘECHOD: STRING_STATIC] Sémantická injekce — Most mezi FLUID a STATIC',
      '  ├─ PARAFRAME_MAP realignment (60+ mapped institutional euphemisms)',
      '  ├─ Cypher remapping: Delusion → IdentityResponse | Non-compliance → ProceduralObjection',
      '  └─ SKSS/CLSL drift taxonomy: NEUTRAL → PATHOLOGIZING → DEPERSONIFYING captured',
    ],
  },
  {
    id: 'STATIC_MIND1',
    orderLabel: '02 · LAYER',
    title: 'STATIC · MIND1',
    subtitle: 'Tokenized Payload Emission — Axiomová Kotva',
    description:
      'Axiom-Certified Validation A1–A13 · PARAFRAME seal Readonly · Authority: Ω > Δ > ◈ · gemini-2.5-flash | temp=0.1',
    streamLines: [
      '[STAGE 02: STATIC · MIND1] Tokenized Payload Emission — Axiomová Kotva',
      '  ├─ Model: gemini-2.5-flash | temp=0.1 | Autorita: Ω > Δ > ◈',
      '  ├─ Axiom-Certified Validation: A1–A6 + A7–A13 · PARAFRAME seal: READONLY',
      '  └─ Output: NormalizedEventFrame[] + Immutable Checkpoints',
    ],
  },
  {
    id: 'DEEP_FLUID',
    orderLabel: '→ · BRIDGE',
    title: 'DEEP_FLUID',
    subtitle: 'Chrono-Bridge — Reactive Separator 2',
    description:
      'Medication_Timestamp ↔ Symptom_Onset correlation · iatrogenic_load_index = depotMonths² · Decision node A3',
    streamLines: [
      '[PŘECHOD: DEEP_FLUID] Chrono-Bridge — Reaktivní Separátor 2',
      '  ├─ Medication_Timestamp ↔ Symptom_Onset correlation (Δt = 48h post 3rd depot)',
      '  ├─ Precomputation: iatrogenic_load_index = depotMonths² (6² = 36)',
      '  └─ Activated decision node A3 (Iatrogenic Attribution · ECHR Art. 3, CRPD Art. 25)',
    ],
  },
  {
    id: 'DEEP_MIND2',
    orderLabel: '03 · LAYER',
    title: 'DEEP · MIND2',
    subtitle: 'Neuro-Symbolic Abduction — Iatrogenní Substrát',
    description:
      'gemini-3.1-pro-preview | thinkingLevel=HIGH | webSearch=ON · 10 LAYER methodology · ZKP strip · SurvivorNarrative seal',
    streamLines: [
      '[STAGE 03: DEEP · MIND2] Neuro-Symbolic Abduction — Iatrogenní Substrát',
      '  ├─ Model: gemini-3.1-pro-preview | thinkingLevel=HIGH | webSearch=ON',
      '  ├─ 10 LAYER analytical methodology · ZKP strip · SurvivorNarrative pečeť',
      '  └─ Evidentiary asymmetry exposure without institutional hedging',
    ],
  },
  {
    id: 'DEFENSE',
    orderLabel: '04 · LAYER',
    title: 'DEFENSE',
    subtitle: 'Defense Synthesis — Instrument of Legal Counter-Power',
    description:
      'gemini-3.1-pro-preview | thinkingLevel=HIGH | webSearch=ON · legalBriefDraft · DefenseSynthesis + AuditResponse',
    streamLines: [
      '[STAGE 04: DEFENSE] Defense Synthesis — Instrument of Legal Counter-Power',
      '  ├─ Model: gemini-3.1-pro-preview | thinkingLevel=HIGH | webSearch=ON',
      '  ├─ Generating filing-ready legalBriefDraft',
      '  └─ Mapped to ECHR Art. 3, 5, 6, 13 · CRPD Art. 12, 25 · GDPR · MiCA/PSD2',
    ],
  },
  {
    id: 'SIGN_OUTPUT',
    orderLabel: '✓ · OUTPUT',
    title: 'AnalyticalNode.sign()',
    subtitle: 'Forensically Valid Output — Axiom-Certified',
    description:
      'Validated A1–A13 · ZKP-stripped · PARAFRAME Readonly · DefenseSynthesis + AuditResponse',
    streamLines: [
      '[VÝSTUP: AnalyticalNode.sign()] Forenzně Platný Výstup — Axiom-Certified',
      '  ├─ Fully validated A1–A13 · ZKP-stripped · PARAFRAME: READONLY',
      '  ├─ Output artifacts: DefenseSynthesis + AuditResponse',
      '  └─ Chain-of-Custody HASH: c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3 (GITHUB_OUT: NOTWRONG)',
    ],
  },
  {
    id: 'LOOP_CYCLE',
    orderLabel: '↺ · LOOP',
    title: 'LOOP_CYCLE · Realignment',
    subtitle: 'AUDIT → DETECT → REALITY CHECK → REFINE → VALIDATE',
    description:
      'Axiom violations strictly reroute back to FLUID (never STATIC or DEEP). Max 2 cycles.',
    isLoop: true,
    streamLines: [
      '[↺ LOOP_CYCLE: Reaktivní Realignment] AUDIT → DETECT → REALITY CHECK → REFINE → VALIDATE',
      '  ├─ Axiom violation routes strictly back to FLUID (never STATIC or DEEP)',
      '  ├─ Max 2 cycles · Synapses A1–A13 active · Tripartite Ω > Δ > ◈',
      '  └─ Failstack-Only Ring: (allow futures) if all fail -> FailstackOnlyVault',
    ],
  },
];

export const DEFAULT_INPUT_A =
  '[SPIS-2026/A] Klinický záznam uvádí "nedostatečný náhled a nespolupráci" bez doložení časové osy medikace (depot 6 měsíců) a bez doručení procesního rozhodnutí subjektu.';

export const DEFAULT_INPUT_B =
  '[SUBJEKT-2026/B] Po podání třetí depotní injekce nastoupila akatizie a třes do 48 hodin. Moje námitky v řízení nebyly zaprotokolovány a spis nebyl zpřístupněn k nahlédnutí.';

export const PROVIDER_REGISTRY_ROWS = [
  { slot: 'mind1:', provider: 'gemini | gemini-2.5-flash', params: 'temp=0.1 · JSON Frame Extraction', color: '#00F3FF' },
  { slot: 'deep1:', provider: 'gemini | gemini-3.1-pro-preview', params: 'thinkingLevel=HIGH, webSearch=ON', color: '#B829FF' },
  { slot: 'defense:', provider: 'gemini | gemini-3.1-pro-preview', params: 'thinkingLevel=HIGH, webSearch=ON', color: '#00FF9D' },
  { slot: 'assistant:', provider: 'gemini | gemini-3.1-pro-preview', params: 'temp=0.7 · Persona CS/EN/DE', color: '#FFAA00' },
];

export interface AxiomMatrixRow {
  id: string;
  label: string;
  group: 'CORE' | 'SYNAPSE';
  severity: 'CRIT' | 'HIGH' | 'MEDIUM';
  legalAnchor: string;
  mapping: string;
  paraframe: string;
}

export const AXIOM_MATRIX_ROWS: AxiomMatrixRow[] = [
  { id: 'A1', label: 'A1 · Forensic Spoliation', group: 'CORE', severity: 'HIGH', legalAnchor: 'ECHR Art. 3, 13', mapping: 'documentationGaps → axiomaticViolations (NEUTRAL→PATHOLOGIZING)', paraframe: 'PARAFRAME: 12' },
  { id: 'A2', label: 'A2 · Semantic Neutralization', group: 'CORE', severity: 'HIGH', legalAnchor: 'ECHR Art. 6', mapping: 'complianceTerms → discrepancyMatrix (PATHOLOGIZING→DEPERSONIFYING)', paraframe: 'PARAFRAME: 14' },
  { id: 'A3', label: 'A3 · Iatrogenic Attribution', group: 'CORE', severity: 'HIGH', legalAnchor: 'ECHR Art. 3, CRPD Art. 25', mapping: 'iatrogenicTerms → axiomaticViolations (load_index=depotMonths²)', paraframe: 'PARAFRAME: 10' },
  { id: 'A4', label: 'A4 · Epistemic Circularity', group: 'CORE', severity: 'MEDIUM', legalAnchor: 'ECHR Art. 6(1)', mapping: 'circularTerms → falsifiabilityCheck (CRIMINALIZING)', paraframe: 'PARAFRAME: 8' },
  { id: 'A5', label: 'A5 · Structural Bias', group: 'CORE', severity: 'MEDIUM', legalAnchor: 'ECHR Art. 6(1), CRPD Art. 12', mapping: 'expertNameCounts → axiomaticViolations', paraframe: 'PARAFRAME: 9' },
  { id: 'A6', label: 'A6 · Judicial Abandonment', group: 'CORE', severity: 'HIGH', legalAnchor: 'ECHR Art. 5(4), 6(1)', mapping: 'judicialTerms → legalMatrix', paraframe: 'PARAFRAME: 7' },
  { id: 'A7', label: 'A7 · Temporal Tampering', group: 'SYNAPSE', severity: 'HIGH', legalAnchor: 'ECHR Art. 6(1), GDPR Art. 5(1)(d)', mapping: 'timestampDrift → chronologyTimeline (LOOP_CYCLE synapse)', paraframe: 'PARAFRAME: 6' },
  { id: 'A8', label: 'A8 · Pharmacokinetic Omission', group: 'SYNAPSE', severity: 'HIGH', legalAnchor: 'CRPD Art. 15, 25', mapping: 'halfLifeGap → iatrogenicLoadIndex (LOOP_CYCLE synapse)', paraframe: 'PARAFRAME: 5' },
  { id: 'A9', label: 'A9 · Evidentiary Asymmetry', group: 'SYNAPSE', severity: 'HIGH', legalAnchor: 'ECHR Art. 6(3)(d)', mapping: 'unverifiedHearsay → discrepancyMatrix (LOOP_CYCLE synapse)', paraframe: 'PARAFRAME: 6' },
  { id: 'A10', label: 'A10 · Algorithmic Opacity', group: 'SYNAPSE', severity: 'MEDIUM', legalAnchor: 'GDPR Art. 22, AI Act Art. 14', mapping: 'unexplainedScoring → auditResponse (LOOP_CYCLE synapse)', paraframe: 'PARAFRAME: 4' },
  { id: 'A11', label: 'A11 · Financial & Ledger Coercion', group: 'SYNAPSE', severity: 'HIGH', legalAnchor: 'MiCA Rec. 22, PSD2, ECHR P1-1', mapping: 'custodialFreeze → financialForensicPolicy (LOOP_CYCLE synapse)', paraframe: 'PARAFRAME: 5' },
  { id: 'A12', label: 'A12 · Chain-of-Custody Fracture', group: 'SYNAPSE', severity: 'HIGH', legalAnchor: 'DORA Art. 11, ECHR Art. 13', mapping: 'hashMismatch → verifyIntegrity (AES-256-GCM hashFact seal)', paraframe: 'PARAFRAME: 4' },
  { id: 'A13', label: 'A13 · Counter-Power Suppression', group: 'SYNAPSE', severity: 'CRIT', legalAnchor: 'ECHR Art. 34, CRPD Art. 13', mapping: 'counselAccessDenial → legalBriefDraft (Ω Override)', paraframe: 'PARAFRAME: 8' },
  { id: 'TRIPARTITE', label: 'TRIPARTITE · Dignity > Process', group: 'CORE', severity: 'CRIT', legalAnchor: 'Ω > Δ > ◈ Override', mapping: 'Immutable moral constraint · Ω Override', paraframe: 'READONLY' },
  { id: 'RULE_001', label: 'RULE_001 · INPUT_B ≥ 50 chars', group: 'CORE', severity: 'CRIT', legalAnchor: 'Axiomatic Parity', mapping: 'Minimum input threshold · Subject Voice required', paraframe: 'ENFORCED' },
];

export interface PromptDirectiveGroup {
  id: string;
  title: string;
  color: string;
  quotes: { text: string; src: string }[];
}

export const PROMPT_DIRECTIVE_GROUPS: PromptDirectiveGroup[] = [
  {
    id: 'MIND1',
    title: 'MIND1 — Zero-Knowledge Ingesce',
    color: '#00F3FF',
    quotes: [
      { text: 'Extract every distinct propositional unit from both inputs', src: 'prompts.ts:MIND1' },
      { text: 'A propositional unit is any clause that can be assigned a truth value', src: 'prompts.ts:MIND1' },
      { text: 'Do NOT merge frames from INPUT_A and INPUT_B', src: 'prompts.ts:MIND1' },
      { text: 'Apply institution-type-specific extraction sensitivity', src: 'prompts.ts:MIND1' },
      { text: 'Return ONLY a valid JSON array', src: 'prompts.ts:MIND1' },
    ],
  },
  {
    id: 'DEEP1',
    title: 'DEEP_1 — Neuro-Symbolic Abduction',
    color: '#B829FF',
    quotes: [
      { text: 'You are NOT a clinical diagnostician, legal counsel, or institutional advocate', src: 'prompts.ts:DEEP1' },
      { text: 'You are an analytical instrument calibrated to expose asymmetries', src: 'prompts.ts:DEEP1' },
      { text: 'The following thirteen axioms (A1–A13) are immutable constraints on your reasoning', src: 'prompts.ts:DEEP1' },
      { text: 'LAYER 1-10 analytical methodology', src: 'prompts.ts:DEEP1' },
      { text: 'Do not hedge, soften, or defer to institutional authority', src: 'prompts.ts:DEEP1' },
    ],
  },
  {
    id: 'DEFENSE',
    title: 'DEFENSE — Defense Synthesis',
    color: '#00FF9D',
    quotes: [
      { text: 'You are not neutral. You are an instrument of legal counter-power', src: 'prompts.ts:DEFENSE' },
      { text: 'Every claim must be traceable to a specific frame, checkpoint, or audit finding', src: 'prompts.ts:DEFENSE' },
      { text: "Do not characterize the subject's mental state or credibility", src: 'prompts.ts:DEFENSE' },
      { text: 'The legalBriefDraft must be written as if it will actually be filed', src: 'prompts.ts:DEFENSE' },
    ],
  },
  {
    id: 'ASSISTANT',
    title: 'ASSISTANT — Chat Persona',
    color: '#FFAA00',
    quotes: [
      { text: 'Jsi na straně člověka. Vždy. Bez výjimky.', src: 'prompts.ts:ASSISTANT_CS' },
      { text: 'Neutrální je ten, kdo sleduje, jak se někdo topí, a nedá mu ruku.', src: 'prompts.ts:ASSISTANT_CS' },
      { text: 'Tmavý humor: ano, ale s citem. Ironizuješ systém, ne člověka.', src: 'prompts.ts:ASSISTANT_CS' },
      { text: 'Závěr, který nelze ničím vyvrátit, není vědecký. Je to zbraň.', src: 'prompts.ts:ASSISTANT_CS' },
    ],
  },
];

export interface PersonaEntrySpec {
  id: string;
  tag: string;
  title: string;
  desc: string;
  color: string;
}

export const PERSONA_ENTRIES: PersonaEntrySpec[] = [
  { id: 'index.html', tag: 'STATIC · MIND1', title: 'Živý Archiv (index.html)', desc: 'Axiomová Kotva · Immutable reference field · A1–A13 validation', color: '#00F3FF' },
  { id: 'introspect.html', tag: 'INTROSPECT · CHAIN', title: 'Introspekce (introspect.html)', desc: 'Dataflow chain · Stage buttons · Deduction-Space · Decision Matrix', color: '#FFAA00' },
  { id: 'semanticview.html', tag: 'FLUID · REACTIVE', title: 'Semantic View (semanticview.html)', desc: 'Zero-Knowledge Ingesce · BiasScore parsing · Tokenized Payload', color: '#00FF9D' },
  { id: 'ambient.html', tag: 'DEEP · MIND2', title: 'Ambient Grounding (ambient.html)', desc: 'Iatrogenní Substrát · ZKP strip · SurvivorNarrative seal', color: '#B829FF' },
];

export const BLOCKER_TRACKER_ROWS = [
  { id: 'b1', severity: 'CRIT' as const, label: 'Placeholder Mismatch — 6 keys without runtime substitution', est: '0.5d', openStatus: 'OPEN · AUTO-FIXABLE', healedStatus: 'SYNCED (SSOT)' },
  { id: 'b2', severity: 'HIGH' as const, label: 'LLM Output Validation — JSON.parse() without Zod schema', est: '2d', openStatus: 'OPEN · ZOD GUARD', healedStatus: 'SCHEMA GUARDED' },
  { id: 'b3', severity: 'HIGH' as const, label: 'Axiom Triple-Definition Drift — 3× independent definitions', est: '3-4d', openStatus: 'OPEN · SSOT', healedStatus: 'CONSOLIDATED' },
  { id: 'b4', severity: 'HIGH' as const, label: 'A7–A13 Missing in LOOP_CYCLE — 46% coverage', est: '3-5d', openStatus: '6/13 → 13/13 READY', healedStatus: '13/13 ACTIVE' },
  { id: 'b5', severity: 'HIGH' as const, label: 'Test Suite — 0% coverage', est: '5-7d', openStatus: 'SCANCHECK HARNESS', healedStatus: 'VERIFIED' },
  { id: 'b6', severity: 'MEDIUM' as const, label: 'Pipeline Hash Chain — chain-of-custody verification', est: '1d', openStatus: 'HASH c8d9e0f1 ACTIVE', healedStatus: 'CHAIN LOCKED' },
];

export const PLACEHOLDER_AUDIT_ROWS = [
  { key: 'INPUT_A', runtimeOpen: '→ {{INPUT_A}}', statusOpen: 'MATCH' as const },
  { key: 'INPUT_B', runtimeOpen: '→ {{INPUT_B}}', statusOpen: 'MATCH' as const },
  { key: 'LANGUAGE', runtimeOpen: '→ {{LANGUAGE}}', statusOpen: 'MATCH' as const },
  { key: 'INSTITUTION_TYPE', runtimeOpen: '→ {{INSTITUTION_TYPE}}', statusOpen: 'MATCH' as const },
  { key: 'FRAMES', runtimeOpen: '→ {{FRAMES_JSON}}', statusOpen: 'KEY MISMATCH' as const },
  { key: 'IMMUTABLE_ANCHORS', runtimeOpen: '→ {{CHECKPOINTS_JSON}}', statusOpen: 'KEY MISMATCH' as const },
  { key: 'AUDIT_RESPONSE', runtimeOpen: '→ {{AUDIT_JSON}}', statusOpen: 'KEY MISMATCH' as const },
  { key: 'CHECKPOINTS', runtimeOpen: '→ {{CHECKPOINTS_JSON}}', statusOpen: 'KEY MISMATCH' as const },
  { key: 'TIER', runtimeOpen: '→ — (MISSING)', statusOpen: 'UNSUBSTITUTED' as const },
  { key: 'PLACEHOLDER', runtimeOpen: '→ — (MISSING)', statusOpen: 'UNKNOWN KEY' as const },
];

export const CODEBASE_TOPOLOGY_ROWS = [
  { file: 'services/gemini.ts', loc: '546', role: 'ForensicEngine singleton · MIND1→DEEP_1→LOOP→DEFENSE' },
  { file: 'services/nlp-core.ts', loc: '510', role: 'ForensicNLP singleton · verifyIntegrity, detectWordPlanting' },
  { file: 'services/crypto.ts', loc: '97', role: 'AES-256-GCM + PBKDF2 · encryptData, decryptData, hashFact' },
  { file: 'services/db.ts', loc: '276', role: 'Persistence operations · isLikelyEncrypted guard' },
  { file: 'services/llm/types.ts', loc: '195', role: 'LLMProvider interface · PipelineConfig, PipelineSlot' },
  { file: 'services/llm/provider-registry.ts', loc: '177', role: 'ProviderRegistry singleton · resolvePhase, diagnostics' },
  { file: 'services/llm/gemini-provider.ts', loc: '225', role: 'GeminiProvider · generateStructured, generateText, chat' },
  { file: 'lib/prompts.ts', loc: '595', role: 'MIND1_PROMPT, DEEP1_PROMPT, DEFENSE_PROMPT, ASSISTANT_CS/EN/DE' },
  { file: 'lib/constants.ts', loc: '708', role: 'AXIOM_DEFINITIONS (A1–A13), INSTITUTION_PATTERNS, PARAFRAME_MAP' },
  { file: 'types.ts', loc: '317', role: '30+ interfaces · AuditResponse, NormalizedEventFrame' },
];
