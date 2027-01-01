import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import {
  BUILT_IN_PRESETS,
  WorkspacePreset,
  exportAuditMarkdown,
  exportFullBundleJson,
  exportPresetJson,
  exportTelemetryCsv,
  parseImportedPresetJson,
  snapshotCurrentPreset,
} from '../services/presetExportService';
import { LocalVaultState } from '../services/storageService';

interface PresetExportModalProps {
  initialSection: 'PRESETS' | 'EXPORT';
  state: AxiomState;
  vault: LocalVaultState;
  customPresets: WorkspacePreset[];
  activePresetId: string;
  onApplyPreset: (preset: WorkspacePreset) => void;
  onSaveCustomPreset: (preset: WorkspacePreset) => void;
  onDeleteCustomPreset: (id: string) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const PresetExportModal: React.FC<PresetExportModalProps> = ({
  initialSection,
  state,
  vault,
  customPresets,
  activePresetId,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onClose,
  onToast,
}) => {
  const [section, setSection] = useState<'PRESETS' | 'EXPORT'>(initialSection);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const allPresets = [...BUILT_IN_PRESETS, ...customPresets];
  const activePreset = allPresets.find((p) => p.id === activePresetId) ?? BUILT_IN_PRESETS[0];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      onToast('Enter a name for your custom preset');
      return;
    }
    const created = snapshotCurrentPreset(state, trimmed, newDesc);
    onSaveCustomPreset(created);
    setNewName('');
    setNewDesc('');
    onToast(`Saved custom preset "${created.name}"`);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const res = parseImportedPresetJson(reader.result);
      if (res.error || !res.preset) {
        setImportError(res.error ?? 'Import failed');
        onToast(res.error ?? 'Import failed');
        return;
      }
      onSaveCustomPreset(res.preset);
      onApplyPreset(res.preset);
      onToast(`Imported and applied "${res.preset.name}"`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="lattice-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#050711]/78 p-3 backdrop-blur-sm md:p-6"
      onClick={onClose}
    >
      <div
        className="glass-panel flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-400/14 px-5 py-3.5">
          <div>
            <h2 className="font-display text-sm font-bold tracking-wider text-slate-100">
              Workspace Presets & Export Hub
            </h2>
            <p className="mt-0.5 text-[11px] text-[#94A3B8]">
              Apply unified profiles across WebGL, EEG/RGB, Control Room, OFSM, and Ops
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preset modal"
            className="rounded-xl border border-slate-400/20 bg-slate-700/35 p-1.5 text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-200 active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-nav */}
        <div className="flex shrink-0 items-center gap-1 border-b border-slate-400/14 bg-[#050711]/55 px-5 py-2">
          <button
            type="button"
            onClick={() => setSection('PRESETS')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'PRESETS'
                ? 'bg-[#00F3FF]/15 text-[#00F3FF]'
                : 'text-[#94A3B8] hover:text-[#E2E8F0]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Presets ({allPresets.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('EXPORT')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'EXPORT'
                ? 'bg-[#00FF9D]/15 text-[#00FF9D]'
                : 'text-[#94A3B8] hover:text-[#E2E8F0]'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            Export & Import
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {section === 'PRESETS' && (
            <div className="space-y-4">
              {/* Built-in + Custom Preset Grid */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {allPresets.map((preset) => {
                  const isActive = preset.id === activePresetId;
                  return (
                    <div
                      key={preset.id}
                      className={`flex flex-col justify-between rounded-xl border p-3 transition ${
                        isActive
                          ? 'border-[#00F3FF]/70 bg-[#00F3FF]/8'
                          : 'border-[#1E293B] bg-[#05070B]/70 hover:border-[#334155]'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-display text-xs font-bold text-[#E2E8F0]">
                            {preset.name}
                          </span>
                          <span className="shrink-0 font-mono-tech text-[9px] text-[#94A3B8]">
                            {preset.builtIn ? 'BUILT-IN' : 'CUSTOM'}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-[#94A3B8]">
                          {preset.description}
                        </p>
                        <div className="mt-2 font-mono-tech text-[9px] text-[#64748B]">
                          {preset.shader.activeShader} · {preset.biometrics.rgbMode} · {preset.targetTab}
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center gap-1.5 border-t border-[#1E293B]/70 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            onApplyPreset(preset);
                            onToast(`Applied preset "${preset.name}"`);
                          }}
                          className="flex flex-1 items-center justify-center gap-1 rounded-md border border-[#00F3FF]/45 bg-[#00F3FF]/10 px-2.5 py-1 text-[10px] font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
                        >
                          {isActive ? <Check className="h-3 w-3" /> : null}
                          {isActive ? 'Active' : 'Apply'}
                        </button>
                        <button
                          type="button"
                          title="Export preset JSON"
                          aria-label={`Export ${preset.name}`}
                          onClick={() => {
                            exportPresetJson(preset);
                            onToast(`Exported "${preset.name}" JSON`);
                          }}
                          className="rounded-md border border-[#1E293B] bg-[#0C1322] p-1 text-[#94A3B8] hover:border-[#00FF9D]/50 hover:text-[#00FF9D]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {!preset.builtIn && (
                          <button
                            type="button"
                            title="Delete custom preset"
                            aria-label={`Delete ${preset.name}`}
                            onClick={() => {
                              onDeleteCustomPreset(preset.id);
                              onToast(`Deleted preset "${preset.name}"`);
                            }}
                            className="rounded-md border border-[#1E293B] bg-[#0C1322] p-1 text-[#94A3B8] hover:border-[#FF0055]/50 hover:text-[#FF0055]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Save Current State as Custom Preset */}
              <form
                onSubmit={handleSave}
                className="space-y-2.5 rounded-xl border border-[#1E293B] bg-[#05070B]/80 p-3.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E2E8F0]">
                  <Plus className="h-3.5 w-3.5 text-[#00FF9D]" />
                  <span>Save Current Cockpit as Custom Preset</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Preset name (e.g. Night Audit)"
                    className="rounded-lg border border-[#1E293B] bg-[#0C1322] px-3 py-1.5 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#00F3FF]/60 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Short note (optional)"
                    className="rounded-lg border border-[#1E293B] bg-[#0C1322] px-3 py-1.5 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#00F3FF]/60 focus:outline-none"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono-tech text-[10px] text-[#64748B]">
                    Captures: {state.activeShader} · {state.rgbMode} · {state.activeTab} · {state.activeMetallurgiaId}
                  </span>
                  <button
                    type="submit"
                    className="shrink-0 whitespace-nowrap rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/15 px-3 py-1.5 text-xs font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/25"
                  >
                    Save Preset
                  </button>
                </div>
              </form>
            </div>
          )}

          {section === 'EXPORT' && (
            <div className="space-y-4">
              {/* Live Export Payload Summary */}
              <div className="grid grid-cols-2 gap-2 font-mono-tech text-[10px] tabular-nums sm:grid-cols-4">
                <div className="rounded-lg border border-[#1E293B] bg-[#05070B] p-2.5">
                  <div className="text-[9px] text-[#94A3B8]">SPECT Stats</div>
                  <div className="mt-0.5 text-sm font-bold text-[#00F3FF]">{vault.spectStats.length}</div>
                </div>
                <div className="rounded-lg border border-[#1E293B] bg-[#05070B] p-2.5">
                  <div className="text-[9px] text-[#94A3B8]">Room Records</div>
                  <div className="mt-0.5 text-sm font-bold text-[#00FF9D]">{vault.spectRoomRecords.length}</div>
                </div>
                <div className="rounded-lg border border-[#1E293B] bg-[#05070B] p-2.5">
                  <div className="text-[9px] text-[#94A3B8]">Verdicts</div>
                  <div className="mt-0.5 text-sm font-bold text-[#E2E8F0]">{vault.unicriticVerdicts.length}</div>
                </div>
                <div className="rounded-lg border border-[#1E293B] bg-[#05070B] p-2.5">
                  <div className="text-[9px] text-[#94A3B8]">SHA Checks</div>
                  <div className="mt-0.5 text-sm font-bold text-[#FFAA00]">{vault.scriptVerifications.length}</div>
                </div>
              </div>

              {/* 4 Export Format Actions */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    const seal = exportFullBundleJson(state, vault, activePreset.name);
                    onToast(`Exported full workspace JSON (seal ${seal.slice(0, 10)}...)`);
                  }}
                  className="flex items-start gap-3 rounded-xl border border-[#00F3FF]/45 bg-[#05070B] p-3 text-left transition hover:bg-[#00F3FF]/10"
                >
                  <FileJson className="mt-0.5 h-5 w-5 shrink-0 text-[#00F3FF]" />
                  <div>
                    <div className="text-xs font-semibold text-[#E2E8F0]">Full Workspace Bundle (.json)</div>
                    <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                      SHA-256 sealed snapshot, telemetry, workbench prefs, and complete local vault.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportTelemetryCsv(state, vault);
                    onToast('Exported telemetry CSV');
                  }}
                  className="flex items-start gap-3 rounded-xl border border-[#00FF9D]/45 bg-[#05070B] p-3 text-left transition hover:bg-[#00FF9D]/10"
                >
                  <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-[#00FF9D]" />
                  <div>
                    <div className="text-xs font-semibold text-[#E2E8F0]">Telemetry Table (.csv)</div>
                    <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                      Live frame metrics plus all persisted SPECT stat rows ready for spreadsheets.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportAuditMarkdown(state, vault, activePreset.name);
                    onToast('Exported Markdown audit report');
                  }}
                  className="flex items-start gap-3 rounded-xl border border-[#FFAA00]/45 bg-[#05070B] p-3 text-left transition hover:bg-[#FFAA00]/10"
                >
                  <FileCode2 className="mt-0.5 h-5 w-5 shrink-0 text-[#FFAA00]" />
                  <div>
                    <div className="text-xs font-semibold text-[#E2E8F0]">Audit Summary Report (.md)</div>
                    <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                      Clean Markdown summary of active settings, Control Room sync, OFSM, and digests.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportPresetJson(snapshotCurrentPreset(state, activePreset.name, activePreset.description));
                    onToast('Exported active preset JSON');
                  }}
                  className="flex items-start gap-3 rounded-xl border border-[#B829FF]/45 bg-[#05070B] p-3 text-left transition hover:bg-[#B829FF]/10"
                >
                  <Download className="mt-0.5 h-5 w-5 shrink-0 text-[#B829FF]" />
                  <div>
                    <div className="text-xs font-semibold text-[#E2E8F0]">Active Preset Only (.json)</div>
                    <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                      Lightweight shareable profile capturing shader, alloy, filter, and tab settings.
                    </div>
                  </div>
                </button>
              </div>

              {/* Import Preset / Bundle */}
              <div className="rounded-xl border border-[#1E293B] bg-[#05070B]/80 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#E2E8F0]">Import Preset or Bundle (.json)</div>
                    <div className="text-[11px] text-[#94A3B8]">
                      Validates schema before saving to custom presets and applying.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex items-center gap-1.5 rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/10 px-3 py-1.5 text-xs font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Choose File
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </div>
                {importError && (
                  <p className="mt-2 font-mono-tech text-[10px] text-[#FF0055]">{importError}</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
