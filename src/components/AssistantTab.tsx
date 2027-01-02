import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ApiProfileHint,
  ApprovalRequest,
  AssistantActionCallbacks,
  AssistantEvent,
  AssistantNodeId,
  clearDeviceOverrides,
  createApprovalRequest,
  detectDeviceCapabilities,
  DeviceAdjustmentOverrides,
  DeviceCapabilityProfile,
  executeApprovedAction,
  executeReadOnlyIntent,
  getNativeTtsStatus,
  hasAndroidTtsBridge,
  listLocalTtsVoices,
  loadDeviceOverrides,
  PIPELINE_NODES,
  QUICK_MENU_ITEMS,
  resolveCapabilities,
  routeLocalIntent,
  saveDeviceOverrides,
  speakLocalReply,
  startBrowserSpeechRecognition,
  stopLocalTts,
  subscribeAndroidTtsStatus,
} from '../services/localAssistantEngine';
import { HudCard } from './HudPrimitives';

interface AssistantTabProps {
  callbacks: AssistantActionCallbacks;
  onToast: (msg: string) => void;
}

type LogFilter = 'ALL' | 'APPROVAL' | 'FEEDBACK' | 'ERROR';

const API_HINTS: ApiProfileHint[] = ['AUTO', '29', '30', '31', '36'];

function eventTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function makeEvent(
  node: AssistantNodeId,
  kind: AssistantEvent['kind'],
  message: string,
  edgeLabel?: string
): AssistantEvent {
  return {
    id: `ev-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    timestampIso: new Date().toISOString(),
    node,
    edgeLabel,
    kind,
    message,
  };
}

export const AssistantTab: React.FC<AssistantTabProps> = ({ callbacks, onToast }) => {
  const [profile, setProfile] = useState<DeviceCapabilityProfile>(() => detectDeviceCapabilities());
  const [overrides, setOverrides] = useState<DeviceAdjustmentOverrides>(() =>
    loadDeviceOverrides(detectDeviceCapabilities())
  );
  const [sessionId] = useState<string>(() => `ses-${Date.now().toString(36).slice(-5)}`);
  const [activeNode, setActiveNode] = useState<AssistantNodeId>('SESSION');
  const [selectedNode, setSelectedNode] = useState<AssistantNodeId>('INTENT_ROUTER');
  const [inputText, setInputText] = useState<string>('');
  const [listening, setListening] = useState<boolean>(false);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [lastReply, setLastReply] = useState<string>(
    'Session initialized locally. Ask for "status", "device profile", or tap a quick command below.'
  );
  const [ttsStatus, setTtsStatus] = useState<string>('Idle');
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null);
  const [logFilter, setLogFilter] = useState<LogFilter>('ALL');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => listLocalTtsVoices());
  const [events, setEvents] = useState<AssistantEvent[]>(() => [
    makeEvent('INVOCATION', 'INFO', 'User opened Assistant workspace', 'A → B'),
    makeEvent('ROLE_ENTRY', 'INFO', 'Web runtime (ACTION_ASSIST contract mirrored from Android :app)', 'B → C'),
    makeEvent('SESSION', 'INFO', 'Local session ready (zero network calls)'),
  ]);

  const recognizerRef = useRef<{ stop: () => void } | null>(null);
  const ttsRateRef = useRef<number>(overrides.ttsRate);
  ttsRateRef.current = overrides.ttsRate;

  // Load TTS voices dynamically and listen to native AndroidTts status events
  useEffect(() => {
    setVoices(listLocalTtsVoices());

    const initialNative = getNativeTtsStatus();
    if (
      initialNative &&
      (initialNative.state === 'missing_language_data' ||
        initialNative.state === 'unsupported_language' ||
        initialNative.state === 'error')
    ) {
      setSpeechNotice(initialNative.message || 'Native TTS unavailable for the device language');
    }

    const unsubNative = subscribeAndroidTtsStatus((status) => {
      if (status.state === 'ready' && status.utteranceState === 'idle') {
        setVoices(listLocalTtsVoices());
        setTtsStatus(status.message || 'TTS finished → Session');
      } else if (status.utteranceState === 'started') {
        setTtsStatus(`Speaking via AndroidTts (${ttsRateRef.current.toFixed(1)}×)`);
      } else if (
        status.state === 'missing_language_data' ||
        status.state === 'unsupported_language' ||
        status.state === 'error' ||
        status.utteranceState.startsWith('error')
      ) {
        const errMsg = status.message || 'Native TTS unavailable for the device language';
        setTtsStatus(errMsg);
        setSpeechNotice(errMsg);
      }
    });

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      const handleVoices = () => setVoices(listLocalTtsVoices());
      window.speechSynthesis.addEventListener?.('voiceschanged', handleVoices);
      return () => {
        unsubNative();
        window.speechSynthesis.removeEventListener?.('voiceschanged', handleVoices);
      };
    }
    return () => {
      unsubNative();
    };
  }, []);

  // Cleanup active speech recognizer and TTS playback on unmount
  useEffect(() => {
    return () => {
      recognizerRef.current?.stop();
      stopLocalTts();
    };
  }, []);

  // Persist overrides whenever user adjusts local device preferences
  const updateOverrides = (patch: Partial<DeviceAdjustmentOverrides>) => {
    setOverrides((prev) => {
      const next = { ...prev, ...patch };
      saveDeviceOverrides(profile, next);
      return next;
    });
  };

  const toggleCapability = (capId: string) => {
    setOverrides((prev) => {
      const disabled = prev.disabledCapabilities.includes(capId)
        ? prev.disabledCapabilities.filter((id) => id !== capId)
        : [...prev.disabledCapabilities, capId];
      const next = { ...prev, disabledCapabilities: disabled };
      saveDeviceOverrides(profile, next);
      return next;
    });
  };

  const handleResetOverrides = () => {
    const freshProfile = detectDeviceCapabilities();
    setProfile(freshProfile);
    const defaults = clearDeviceOverrides(freshProfile);
    setOverrides(defaults);
    pushEvents([
      makeEvent('CAPABILITY_REGISTRY', 'INFO', 'Reset device overrides to auto-detected defaults'),
    ]);
    onToast('Reset local device overrides to auto-detected defaults');
  };

  const registry = useMemo(
    () => resolveCapabilities(profile, overrides),
    [profile, overrides]
  );

  const pushEvents = (next: AssistantEvent[]) => {
    setEvents((prev) => [...next, ...prev].slice(0, 80));
  };

  const respondAndSpeak = (reply: string, sourceEvents: AssistantEvent[]) => {
    setLastReply(reply);
    const ttsRes = speakLocalReply(reply, profile, overrides, (doneStatus) => {
      setTtsStatus(doneStatus);
      pushEvents([makeEvent('SESSION', 'FEEDBACK', doneStatus, 'G → C')]);
    });
    setTtsStatus(ttsRes.status);
    if (!ttsRes.spoke && overrides.ttsEnabled && hasAndroidTtsBridge()) {
      setSpeechNotice(ttsRes.status);
    }
    pushEvents([
      makeEvent('TTS_ADAPTER', 'FEEDBACK', ttsRes.status, 'G → C'),
      ...sourceEvents,
    ]);
    setActiveNode(ttsRes.spoke ? 'TTS_ADAPTER' : 'SESSION');
  };

  const processCommand = (rawText: string, source: 'SPEECH' | 'TEXT' | 'MENU_AI') => {
    const text = rawText.trim();
    if (!text) return;

    setSpeechNotice(null);
    const batch: AssistantEvent[] = [];

    if (source === 'SPEECH') {
      batch.push(makeEvent('SPEECH_ADAPTER', 'FEEDBACK', `STT transcript: "${text}"`, 'F → D'));
    } else if (source === 'MENU_AI') {
      batch.push(makeEvent('KNOWLEDGE_MENU_AI', 'FEEDBACK', `Menu AI selected: "${text}"`, 'H → D'));
    } else {
      batch.push(makeEvent('SESSION', 'INFO', `Text command submitted: "${text}"`, 'C → D'));
    }

    const intent = routeLocalIntent(text, source, overrides);
    setActiveNode('INTENT_ROUTER');
    batch.push(
      makeEvent(
        'INTENT_ROUTER',
        'INFO',
        `Routed → ${intent.label} (${intent.riskLevel === 'READ_ONLY' ? 'read-only' : 'approval required'})`,
        'D → E'
      )
    );

    const cap = registry.find((r) => r.id === intent.capabilityId);
    if (intent.capabilityId === 'query.menu_help' && intent.params.unmatched) {
      batch.push(
        makeEvent(
          'KNOWLEDGE_MENU_AI',
          'FEEDBACK',
          `No direct match for "${intent.params.unmatched}" — routed to Local Menu AI`,
          'H → D'
        )
      );
    }

    // Check device override / availability before execution
    if (cap && (cap.availability === 'OVERRIDDEN_OFF' || cap.availability === 'UNAVAILABLE')) {
      const blockedReq = createApprovalRequest(intent, cap);
      setPendingApproval(blockedReq);
      setActiveNode('APPROVAL_GATE');
      pushEvents([
        makeEvent('APPROVAL_GATE', 'ERROR', blockedReq.summary, 'D → I'),
        ...batch,
      ]);
      setLastReply(blockedReq.summary);
      return;
    }

    // Read-only intents auto-execute immediately
    if (intent.riskLevel === 'READ_ONLY') {
      setPendingApproval(null);
      const reply = executeReadOnlyIntent(intent, profile, overrides, registry, callbacks);
      batch.push(makeEvent('CAPABILITY_REGISTRY', 'ACTION', `Auto-ran read-only: ${intent.label}`, 'E → H'));
      respondAndSpeak(reply, batch.reverse());
      return;
    }

    // Mutating / device actions MUST pass through User Approval Gate
    const req = createApprovalRequest(intent, cap);
    setPendingApproval(req);
    setActiveNode('APPROVAL_GATE');
    setLastReply(`Paused at User Approval Gate: approve or deny "${intent.label}".`);
    pushEvents([
      makeEvent('APPROVAL_GATE', 'APPROVAL', `Awaiting human approval for "${intent.label}"`, 'D → I'),
      ...batch.reverse(),
    ]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = inputText.trim();
    if (!cmd) return;
    setInputText('');
    processCommand(cmd, 'TEXT');
  };

  const handleToggleMic = () => {
    if (listening) {
      recognizerRef.current?.stop();
      recognizerRef.current = null;
      setListening(false);
      return;
    }

    if (overrides.forceTextOnly) {
      setSpeechNotice('Text-only mode is enabled in your local device overrides. Uncheck it below to enable mic input.');
      return;
    }

    setSpeechNotice(null);
    setActiveNode('SPEECH_ADAPTER');
    const handle = startBrowserSpeechRecognition(
      (transcript) => {
        setListening(false);
        recognizerRef.current = null;
        processCommand(transcript, 'SPEECH');
      },
      (err) => {
        setListening(false);
        recognizerRef.current = null;
        setSpeechNotice(err);
        pushEvents([makeEvent('SPEECH_ADAPTER', 'ERROR', err, 'F → D')]);
      },
      () => {
        setListening(false);
        recognizerRef.current = null;
      }
    );

    if (handle) {
      recognizerRef.current = handle;
      setListening(true);
      pushEvents([makeEvent('SPEECH_ADAPTER', 'INFO', 'Listening via browser SpeechRecognition…')]);
    }
  };

  const handleApprove = () => {
    if (!pendingApproval || pendingApproval.status !== 'PENDING') return;
    const outcome = executeApprovedAction(pendingApproval.intent, callbacks);
    setActiveNode('DEVICE_ACTION');
    setPendingApproval(null);
    respondAndSpeak(outcome, [
      makeEvent('DEVICE_ACTION', 'ACTION', outcome, 'I → J'),
      makeEvent('APPROVAL_GATE', 'APPROVAL', `Approved "${pendingApproval.intent.label}"`, 'I → J'),
    ]);
    onToast(outcome);
  };

  const handleDeny = () => {
    if (!pendingApproval) return;
    const label = pendingApproval.intent.label;
    setPendingApproval(null);
    setActiveNode('APPROVAL_GATE');
    const msg = `Denied "${label}" — fail-closed, no device action executed.`;
    setLastReply(msg);
    pushEvents([makeEvent('APPROVAL_GATE', 'ERROR', msg, 'D → I')]);
    onToast(`Denied "${label}"`);
  };

  const handleExportSession = () => {
    const payload = {
      sessionId,
      exportedAt: new Date().toISOString(),
      deviceProfile: profile,
      localOverrides: overrides,
      capabilityRegistry: registry,
      events,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sy4-assistant-session-${sessionId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 500);
    onToast('Exported assistant session JSON');
  };

  const filteredEvents = useMemo(() => {
    if (logFilter === 'ALL') return events;
    return events.filter((e) => e.kind === logFilter);
  }, [events, logFilter]);

  const readyCount = registry.filter((r) => r.availability === 'READY').length;
  const fallbackCount = registry.filter((r) => r.availability === 'FALLBACK').length;
  const selectedNodeInfo = PIPELINE_NODES.find((n) => n.id === selectedNode) ?? PIPELINE_NODES[3];

  const stopSpeaking = () => {
    if (hasAndroidTtsBridge() || (typeof window !== 'undefined' && window.speechSynthesis)) {
      stopLocalTts();
      setTtsStatus('Stopped');
    }
  };

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* 1. Interactive Cross-Compatible Pipeline Map */}
      <HudCard accent={pendingApproval?.status === 'PENDING' ? 'amber' : 'cyan'}>
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Local Assistant Pipeline
            </h3>
            <p className="mt-0.5 text-[11px] text-[#94A3B8]">
              Session <span className="font-mono-tech text-slate-300">{sessionId}</span>
              {' · '}
              {overrides.deviceLabel}
              {' · '}
              <span className="tabular-nums">{readyCount}/{registry.length}</span> ready
              {fallbackCount > 0 ? ` (${fallbackCount} fallback)` : ''}
            </p>
          </div>
          <span
            className="shrink-0 whitespace-nowrap font-mono-tech text-[10px] font-bold"
            style={{ color: pendingApproval?.status === 'PENDING' ? '#FFAA00' : '#00FF9D' }}
          >
            {pendingApproval?.status === 'PENDING' ? 'APPROVAL PENDING' : 'LOCAL OFFLINE'}
          </span>
        </div>

        {/* 10-node responsive flowchart reflecting user Mermaid diagram */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {PIPELINE_NODES.map((node) => {
            const isActive = activeNode === node.id;
            const isSelected = selectedNode === node.id;
            const isGate = node.id === 'APPROVAL_GATE' && pendingApproval?.status === 'PENDING';
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setSelectedNode(node.id)}
                className={`rounded-xl border px-2 py-2 text-left transition cursor-pointer ${
                  isGate
                    ? 'border-[#FFAA00]/70 bg-[#FFAA00]/16 text-[#FDE68A]'
                    : isActive
                      ? 'border-cyan-300/65 bg-cyan-400/18 text-cyan-100'
                      : isSelected
                        ? 'border-violet-400/45 bg-violet-500/10 text-slate-100'
                        : 'border-slate-400/14 bg-[#050711]/70 text-slate-300 hover:border-slate-300/30'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[9px] font-mono-tech">
                  <span className={isActive ? 'text-cyan-300 font-bold' : 'text-slate-400'}>
                    [{node.code}]
                  </span>
                  {isActive && <span className="text-[#00FF9D]">ACTIVE</span>}
                  {isGate && <span className="text-[#FFAA00]">WAIT</span>}
                </div>
                <div className="mt-0.5 text-[10px] font-semibold leading-tight line-clamp-2">
                  {node.label}
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-400/12 pt-2 text-[10px] text-[#94A3B8]">
          <span>
            <span className="font-mono-tech text-slate-200">[{selectedNodeInfo.code}] {selectedNodeInfo.label}</span>
            {' · '}
            {selectedNodeInfo.subtitle}
          </span>
          <span className="font-mono-tech text-[9px] text-slate-400">
            Feedback loops: F→D · H→D · G→C
          </span>
        </div>
      </HudCard>

      {/* 2. User Approval Gate Banner (only shown when action awaits decision or blocked) */}
      {pendingApproval && (
        <HudCard accent={pendingApproval.status === 'BLOCKED' ? 'pink' : 'amber'}>
          <div className="flex items-start justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-1.5">
              <ShieldAlert
                className={`h-4 w-4 shrink-0 ${
                  pendingApproval.status === 'BLOCKED' ? 'text-[#FF0055]' : 'text-[#FFAA00]'
                }`}
              />
              <h4 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
                {pendingApproval.status === 'BLOCKED'
                  ? 'Blocked by Local Device Policy'
                  : 'User Approval Gate'}
              </h4>
            </div>
            <span className="font-mono-tech text-[10px] font-semibold text-[#FFAA00]">
              {pendingApproval.authorityVerdict}
            </span>
          </div>
          <p className="text-[11px] text-slate-200">{pendingApproval.summary}</p>
          <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-400/15 bg-[#050711] px-2.5 py-2 font-mono-tech text-[10px] text-cyan-200">
            {pendingApproval.payloadPreview}
          </pre>
          <div className="mt-2.5 flex items-center gap-2">
            {pendingApproval.status === 'PENDING' && (
              <button
                type="button"
                onClick={handleApprove}
                className="shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-xl border border-[#00FF9D]/55 bg-[#00FF9D]/18 px-3 py-1.5 text-[11px] font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/28 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                Approve Action
              </button>
            )}
            <button
              type="button"
              onClick={handleDeny}
              className="shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-xl border border-[#FF0055]/50 bg-[#FF0055]/14 px-3 py-1.5 text-[11px] font-semibold text-[#FF0055] hover:bg-[#FF0055]/24 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              {pendingApproval.status === 'BLOCKED' ? 'Dismiss' : 'Deny'}
            </button>
          </div>
        </HudCard>
      )}

      {/* 3. Command Composer + Offline Menu AI + Reply */}
      <HudCard accent="cyan">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
            Command Input & Menu AI
          </h3>
          <span className="font-mono-tech text-[10px] text-slate-400">
            TTS: {ttsStatus}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleMic}
            title={
              overrides.forceTextOnly
                ? 'Text-only mode active (change in Device Adjustments)'
                : profile.speechSttAvailable
                  ? 'Start browser voice recognition'
                  : 'Browser STT unavailable — text fallback active'
            }
            className={`shrink-0 whitespace-nowrap flex h-9 w-9 items-center justify-center rounded-xl border transition cursor-pointer ${
              listening
                ? 'border-[#00FF9D]/70 bg-[#00FF9D]/20 text-[#00FF9D]'
                : 'border-slate-400/20 bg-[#050711] text-slate-200 hover:border-cyan-300/50'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Ask status, device profile, open ops, switch shader..."
            className="min-w-0 flex-1 rounded-xl border border-slate-400/20 bg-[#050711] px-3 py-2 text-[12px] text-slate-100 placeholder:text-slate-500 focus:border-cyan-300/60 focus:outline-none"
          />
          <button
            type="submit"
            className="shrink-0 whitespace-nowrap flex h-9 items-center gap-1 rounded-xl border border-cyan-300/45 bg-cyan-400/16 px-3 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-400/26 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            Send
          </button>
        </form>

        {speechNotice && (
          <div className="mt-2 rounded-lg border border-[#FFAA00]/35 bg-[#FFAA00]/10 px-2.5 py-1.5 text-[11px] text-[#FDE68A]">
            {speechNotice}
          </div>
        )}

        {/* Quick Offline Menu Chips */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {QUICK_MENU_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => processCommand(item.command, 'MENU_AI')}
              className={`shrink-0 whitespace-nowrap rounded-lg border px-2 py-1 text-[10px] font-medium transition cursor-pointer ${
                item.riskLevel === 'ACTION_MUTATING'
                  ? 'border-[#FFAA00]/35 bg-[#FFAA00]/10 text-[#FDE68A] hover:bg-[#FFAA00]/18'
                  : 'border-slate-400/20 bg-[#050711]/70 text-slate-200 hover:border-cyan-300/45'
              }`}
            >
              {item.label}
              {item.riskLevel === 'ACTION_MUTATING' ? ' · gate' : ''}
            </button>
          ))}
        </div>

        {/* Assistant Reply Strip */}
        <div className="mt-2.5 flex items-start justify-between gap-2 rounded-xl border border-slate-400/14 bg-[#050711]/75 px-3 py-2">
          <p className="text-[11px] leading-relaxed text-slate-200">{lastReply}</p>
          <button
            type="button"
            onClick={stopSpeaking}
            title="Stop speech playback"
            className="shrink-0 rounded-lg border border-slate-500/25 p-1.5 text-slate-400 hover:text-cyan-200 cursor-pointer"
          >
            {overrides.ttsEnabled && profile.ttsAvailable ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </HudCard>

      {/* 4. Device Profile & Local Adjustments */}
      <HudCard accent="slate">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Smartphone className="h-3.5 w-3.5 text-cyan-300" />
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Device Profile & Local Adjustments
            </h3>
          </div>
          <button
            type="button"
            onClick={handleResetOverrides}
            className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-slate-400/20 px-2 py-1 text-[10px] text-slate-300 hover:border-cyan-300/40 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Auto
          </button>
        </div>

        {/* Auto-detected readout (unboxed metadata with separators) */}
        <div className="mb-2.5 text-[10px] text-[#94A3B8] leading-relaxed">
          <span className="font-mono-tech text-slate-200">{profile.platformLabel}</span>
          {' · '}
          {profile.userAgentSummary}
          {' · '}
          {profile.screenSummary}
          {' · '}
          STT: <span className="text-slate-200">{profile.speechSttAvailable ? 'Available' : 'Fallback only'}</span>
          {' · '}
          TTS: <span className="text-slate-200">{profile.ttsAvailable ? 'Available' : 'Unavailable'}</span>
          {' · '}
          ROLE_ASSISTANT: <span className="text-slate-200">Native Android only</span>
          {' · '}
          Key: <span className="font-mono-tech text-slate-300">{profile.deviceSignature}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-2.5">
          <label className="block space-y-1">
            <span className="text-[10px] text-slate-400">Local Device Label</span>
            <input
              type="text"
              value={overrides.deviceLabel}
              onChange={(e) => updateOverrides({ deviceLabel: e.target.value })}
              className="w-full rounded-lg border border-slate-400/20 bg-[#050711] px-2.5 py-1.5 text-[11px] text-slate-100 focus:border-cyan-300/60 focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] text-slate-400">Android API Compatibility Profile</span>
            <select
              value={overrides.targetAndroidApiHint}
              onChange={(e) => updateOverrides({ targetAndroidApiHint: e.target.value as ApiProfileHint })}
              className="w-full rounded-lg border border-slate-400/20 bg-[#050711] px-2.5 py-1.5 font-mono-tech text-[11px] text-slate-100 focus:border-cyan-300/60 focus:outline-none"
            >
              {API_HINTS.map((h) => (
                <option key={h} value={h} className="bg-[#0C1322]">
                  {h === 'AUTO' ? 'AUTO (detect / default API 36)' : `Android API ${h}`}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Override toggles */}
        <div className="mb-2.5 space-y-1.5 text-[11px] text-slate-200">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>Force text-only input fallback (skip voice STT)</span>
            <input
              type="checkbox"
              checked={overrides.forceTextOnly}
              onChange={(e) => updateOverrides({ forceTextOnly: e.target.checked })}
              className="accent-cyan-300 h-3.5 w-3.5"
            />
          </label>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>Speak replies with browser Text-to-Speech</span>
            <input
              type="checkbox"
              checked={overrides.ttsEnabled}
              onChange={(e) => updateOverrides({ ttsEnabled: e.target.checked })}
              className="accent-cyan-300 h-3.5 w-3.5"
            />
          </label>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>Require approval gate for tab navigation too</span>
            <input
              type="checkbox"
              checked={overrides.requireApprovalForNavigation}
              onChange={(e) => updateOverrides({ requireApprovalForNavigation: e.target.checked })}
              className="accent-cyan-300 h-3.5 w-3.5"
            />
          </label>
        </div>

        {overrides.ttsEnabled && profile.ttsAvailable && (
          <div className="mb-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <label htmlFor="assistant-tts-rate" className="truncate text-slate-400">
                  TTS Speech Rate
                </label>
                <span className="shrink-0 whitespace-nowrap font-mono-tech text-cyan-200 tabular-nums">
                  {overrides.ttsRate.toFixed(1)}×
                </span>
              </div>
              <div className="flex h-6 items-center">
                <input
                  id="assistant-tts-rate"
                  type="range"
                  min={0.7}
                  max={1.4}
                  step={0.1}
                  value={overrides.ttsRate}
                  onChange={(e) => updateOverrides({ ttsRate: Number(e.target.value) })}
                  className="axiom-slider"
                />
              </div>
            </div>
            {voices.length > 0 && (
              <label className="block space-y-1">
                <span className="text-[10px] text-slate-400">Local Voice</span>
                <select
                  value={overrides.ttsVoiceName}
                  onChange={(e) => updateOverrides({ ttsVoiceName: e.target.value })}
                  className="w-full truncate rounded-lg border border-slate-400/20 bg-[#050711] px-2 py-1 text-[10px] text-slate-200"
                >
                  <option value="" className="bg-[#0C1322]">System Default</option>
                  {voices.slice(0, 24).map((v) => (
                    <option key={v.name} value={v.name} className="bg-[#0C1322]">
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {/* Capability Registry with per-device toggles */}
        <div className="border-t border-slate-400/14 pt-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[10px] text-[#94A3B8]">
            <span className="font-semibold text-slate-300">Capability Registry</span>
            <span>Toggle individual capabilities for this device</span>
          </div>
          <div className="divide-y divide-slate-400/10 max-h-48 overflow-y-auto pr-1">
            {registry.map((cap) => {
              const disabledByUser = overrides.disabledCapabilities.includes(cap.id);
              const color =
                cap.availability === 'READY'
                  ? 'text-[#00FF9D]'
                  : cap.availability === 'FALLBACK'
                    ? 'text-[#FFAA00]'
                    : cap.availability === 'OVERRIDDEN_OFF'
                      ? 'text-slate-400'
                      : 'text-[#FF0055]';
              return (
                <div key={cap.id} className="flex items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium text-slate-100">
                      {cap.title}
                    </div>
                    <div className="truncate text-[9px] text-[#94A3B8]">
                      <span className={`font-mono-tech font-semibold ${color}`}>
                        {cap.availability}
                      </span>
                      {' · '}
                      {cap.riskLevel === 'READ_ONLY' ? 'read-only' : 'approval gate'}
                      {' · '}
                      {cap.reason}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleCapability(cap.id)}
                    className={`shrink-0 whitespace-nowrap rounded-lg border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                      disabledByUser
                        ? 'border-slate-500/30 text-slate-400 hover:text-slate-200'
                        : 'border-[#00FF9D]/40 bg-[#00FF9D]/10 text-[#00FF9D] hover:bg-[#00FF9D]/20'
                    }`}
                  >
                    {disabledByUser ? 'Off' : 'On'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </HudCard>

      {/* 5. Session Event Log & Feedback Loops */}
      <HudCard accent="slate">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#00FF9D]" />
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Session Trace & Feedback Log
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEvents([])}
              className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-slate-500/25 px-2 py-1 text-[10px] text-slate-300 hover:text-slate-100 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
            <button
              type="button"
              onClick={handleExportSession}
              className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-cyan-300/35 bg-cyan-400/12 px-2 py-1 text-[10px] font-semibold text-cyan-200 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              Export JSON
            </button>
          </div>
        </div>

        <div className="mb-2 flex flex-wrap gap-1">
          {(['ALL', 'APPROVAL', 'FEEDBACK', 'ERROR'] as LogFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setLogFilter(f)}
              className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                logFilter === f
                  ? 'border-cyan-300/50 bg-cyan-400/18 text-cyan-200'
                  : 'border-slate-500/20 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {filteredEvents.length === 0 ? (
          <p className="py-3 text-center text-[11px] text-slate-400">
            No matching session events yet.
          </p>
        ) : (
          <div className="max-h-48 space-y-1 overflow-y-auto pr-1 font-mono-tech text-[10px]">
            {filteredEvents.map((ev) => {
              const tone =
                ev.kind === 'ERROR'
                  ? 'text-[#FF0055]'
                  : ev.kind === 'APPROVAL'
                    ? 'text-[#FFAA00]'
                    : ev.kind === 'ACTION'
                      ? 'text-[#00FF9D]'
                      : ev.kind === 'FEEDBACK'
                        ? 'text-violet-300'
                        : 'text-cyan-200';
              return (
                <div
                  key={ev.id}
                  className="flex items-start gap-2 border-b border-slate-400/10 py-1 text-slate-300"
                >
                  <span className="shrink-0 text-slate-500 tabular-nums">
                    {eventTime(ev.timestampIso)}
                  </span>
                  <span className={`shrink-0 font-semibold ${tone}`}>
                    {ev.edgeLabel ?? ev.node}
                  </span>
                  <span className="min-w-0 break-words">{ev.message}</span>
                </div>
              );
            })}
          </div>
        )}
      </HudCard>
    </div>
  );
};
