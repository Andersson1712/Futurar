/**
 * FocusStage - "Escenario de foco" scanning surface (design/student-kiosk/02).
 *
 * Two zones:
 *  - Spotlight stage: the active option rendered huge (medallion, label,
 *    description, voice cue, choose button, countdown bar).
 *  - Option map: numbered tiles in a grid that respects the student's
 *    configured column count; the active tile is marked with ring + badge.
 *
 * SPEC-011 rules are preserved: pointerdown selects the pressed option and
 * always beats scan focus, release alone never selects, Space/Enter select the
 * active option, selection pauses the scan for 500 ms, paused state ignores
 * input, and sweep/input-mode settings gate the auto-advance.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ScanOption } from '../types';
import { useInputDevice } from '../hooks/useInputDevice';
import { useScanSettingsOptional } from '../contexts/ScanSettingsContext';
import { playSelectionSound } from '../utils/audio';
import { speakOption, stopSpeaking } from '../utils/speech';
import { t } from '../utils/messages';

interface FocusStageProps {
  options: ScanOption[];
  onSelect: (option: ScanOption) => void;
  mapTitle: string;
  stepLabel: string;
  columns?: number;
  scanInterval?: number;
  soundEnabled?: boolean;
  voiceEnabled?: boolean;
  isPaused?: boolean;
  studentName?: string;
  studentIcon?: string;
  stageTop?: React.ReactNode;
  mapExtra?: React.ReactNode;
  descriptionFor?: (option: ScanOption) => string | undefined;
  emptyTitle?: string;
  emptyHint?: string;
}

function clampColumns(columns: number): number {
  if (!Number.isFinite(columns)) return 2;
  return Math.min(4, Math.max(1, Math.round(columns)));
}

/**
 * Static class strings (Tailwind only emits classes it can read literally),
 * and the tile grid is the direct parent of every [data-option] element.
 */
function gridColumnsClass(columns: number): string {
  switch (clampColumns(columns)) {
    case 1:
      return 'grid-cols-1';
    case 2:
      return 'grid-cols-1 sm:grid-cols-2';
    case 3:
      return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3';
    default:
      return 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4';
  }
}

const FocusStage: React.FC<FocusStageProps> = ({
  options,
  onSelect,
  mapTitle,
  stepLabel,
  columns = 2,
  scanInterval = 3000,
  soundEnabled = true,
  voiceEnabled = true,
  isPaused = false,
  studentName,
  studentIcon = 'person',
  stageTop,
  mapExtra,
  descriptionFor,
  emptyTitle,
  emptyHint,
}) => {
  const [index, setIndex] = useState(0);
  const [isSelecting, setIsSelecting] = useState(false);
  const selectionTimeoutRef = useRef<number | null>(null);

  // Per-profile scanning: sweep on/off + input mode (SPEC-015)
  const scanSettings = useScanSettingsOptional();
  const scanningAllowed = scanSettings
    ? scanSettings.sweepEnabled &&
      (scanSettings.inputMode === 'scan' || scanSettings.inputMode === 'switch')
    : true;

  const safeIndex = options.length === 0 ? 0 : Math.min(index, options.length - 1);
  const active = options[safeIndex];
  const columnsCount = clampColumns(columns);
  const gridClass = gridColumnsClass(columnsCount);
  // Parent views recreate the options array on every render; key the reset
  // and speech effects on the actual option list so rerenders never reset the
  // scan focus or replay the active label.
  const optionsKey = options.map((option) => `${option.id}:${option.label}`).join('\u0001');
  const activeId = active?.id;
  const activeLabel = active?.label;

  // Reset the scan focus when the option list changes
  useEffect(() => {
    setIndex(0);
    setIsSelecting(false);

    if (selectionTimeoutRef.current !== null) {
      window.clearTimeout(selectionTimeoutRef.current);
      selectionTimeoutRef.current = null;
    }
  }, [optionsKey]);

  // Clean the timeout on unmount
  useEffect(() => {
    return () => {
      if (selectionTimeoutRef.current !== null) {
        window.clearTimeout(selectionTimeoutRef.current);
      }
    };
  }, []);

  // Keep the option list steady while a selection is in flight or paused
  useEffect(() => {
    if (isPaused || isSelecting || !scanningAllowed || options.length === 0) return;

    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % options.length);
    }, scanInterval);
    return () => clearInterval(timer);
  }, [options.length, scanInterval, isPaused, isSelecting, scanningAllowed]);

  // Read the active option aloud while sweeping (respects pause)
  useEffect(() => {
    if (voiceEnabled && activeLabel && !isPaused && !isSelecting) {
      speakOption(activeLabel);
    }
  }, [safeIndex, activeId, activeLabel, voiceEnabled, isPaused, isSelecting]);

  // Single selection: pause the sweep, act immediately, release shortly after
  const selectOption = useCallback(
    (option: ScanOption) => {
      if (isSelecting || isPaused) return;

      setIsSelecting(true);
      stopSpeaking();

      if (soundEnabled) {
        playSelectionSound();
      }

      onSelect(option);

      selectionTimeoutRef.current = window.setTimeout(() => {
        setIsSelecting(false);
        selectionTimeoutRef.current = null;
      }, 500);
    },
    [isSelecting, isPaused, onSelect, soundEnabled],
  );

  const handleActivate = useCallback(() => {
    if (!active) return;
    selectOption(active);
  }, [active, selectOption]);

  // SPEC-011: the pressed tile wins over the scan focus (pointerdown, no release)
  const handleTilePointerDown = useCallback(
    (event: React.PointerEvent, option: ScanOption) => {
      event.preventDefault();
      event.stopPropagation();
      selectOption(option);
    },
    [selectOption],
  );

  useInputDevice({
    onActivate: handleActivate,
    enabled: true,
  });

  const activeDescription = active
    ? descriptionFor
      ? descriptionFor(active)
      : active.description
    : undefined;

  return (
    <div className="focus-container">
    <div className="focus-layout">
      {/* Spotlight stage */}
      <section
        className="focus-spotlight relative flex flex-col items-center justify-center overflow-hidden rounded-3xl border border-border-accent bg-gradient-to-br from-surface-dark/95 to-slate-950/85 px-7 pt-16 pb-12 text-center"
        aria-label={stepLabel}
      >
        <div className="spotlight-meta absolute top-[18px] left-6 flex items-center gap-2.5 text-[13px] font-bold text-slate-400">
          {studentName && (
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.04em] text-slate-300">
              <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">
                {studentIcon}
              </span>
              {studentName}
            </span>
          )}
          <span>{stepLabel}</span>
        </div>

        {stageTop}

        {options.length === 0 ? (
          <div role="status" className="flex flex-col items-center gap-2 py-10">
            <span className="material-symbols-outlined text-6xl text-slate-700" aria-hidden="true">
              person_off
            </span>
            <p className="text-xl font-extrabold text-slate-300">
              {emptyTitle ?? t('scan.gridLabel')}
            </p>
            {emptyHint && <p className="text-base text-slate-400">{emptyHint}</p>}
          </div>
        ) : (
          <>
            <p className="mt-4 mb-1.5 text-sm font-extrabold uppercase tracking-[0.14em] text-blue-400">
              Opción {safeIndex + 1} de {options.length}
            </p>

            <div
              className={
                active?.image
                  ? 'my-4 size-[clamp(140px,17vw,210px)] overflow-hidden rounded-full border-4 border-white bg-primary shadow-[0_0_30px_rgba(19,127,236,0.5)]'
                  : 'my-4 flex size-[clamp(120px,15vw,186px)] items-center justify-center rounded-full border-4 border-white bg-primary text-white shadow-[0_0_30px_rgba(19,127,236,0.5)]'
              }
            >
              {active?.image ? (
                <img
                  src={active.image}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <span
                  className="material-symbols-outlined text-[clamp(60px,8vw,96px)]"
                  aria-hidden="true"
                >
                  {active?.icon}
                </span>
              )}
            </div>

            <h1 className="spotlight-title max-w-[20ch] text-[clamp(28px,3.4vw,46px)] font-black leading-[1.05] tracking-tight">
              {active?.label}
            </h1>
            {activeDescription && (
              <p className="mt-2.5 min-h-7 text-lg font-medium text-slate-300">
                {activeDescription}
              </p>
            )}

            {voiceEnabled && active && (
              <p className="mt-1 inline-flex items-center gap-2.5 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-[15px] font-bold text-slate-300">
                <span aria-hidden="true">🔊</span>
                <span>
                  Leyendo: <b className="text-white">{active.label}</b>
                </span>
              </p>
            )}

            <button
              type="button"
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (active) selectOption(active);
              }}
              onClick={() => {
                if (active) selectOption(active);
              }}
              className="mt-5 min-h-14 rounded-2xl bg-primary px-9 text-lg font-extrabold text-white transition hover:brightness-110"
            >
              Elegir {active?.label}
            </button>

            <p className="mt-3.5 text-[13px] text-slate-400">
              {t('scan.keyboardHint')}
            </p>

            <p className="sr-only" aria-live="polite">
              {active ? `Opción ${safeIndex + 1} de ${options.length}: ${active.label}` : ''}
            </p>

            <div className="absolute bottom-0 left-0 h-2 w-full bg-white/10" aria-hidden="true">
              <i
                key={`${options.length}-${safeIndex}`}
                className="scan-progress-bar block h-full bg-primary"
                style={{ '--scan-duration': `${scanInterval}ms` } as React.CSSProperties}
              />
            </div>
          </>
        )}
      </section>

      {/* Numbered option map */}
      <section
        className="option-map flex min-h-0 flex-col rounded-3xl border border-border-accent bg-surface-dark/60 p-4"
        aria-label={mapTitle}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-extrabold uppercase tracking-[0.08em] text-slate-300">
            {mapTitle}
          </h2>
          <span className="text-xs font-bold text-slate-400">
            {options.length} {options.length === 1 ? 'opción' : 'opciones'}
          </span>
        </div>
        {mapExtra}
        {options.length > 0 && (
          <div
            className={`option-grid grid gap-2.5 overflow-y-auto content-start ${gridClass}`}
            data-columns={columnsCount}
            role="group"
            aria-label={mapTitle}
          >
            {options.map((opt, i) => {
              const isActive = i === safeIndex;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-option={opt.id}
                  data-active={String(isActive)}
                  aria-current={isActive ? 'true' : undefined}
                  onPointerDown={(event) => handleTilePointerDown(event, opt)}
                  style={{ '--i': i } as React.CSSProperties}
                  className={[
                    'relative flex min-h-[62px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer',
                    columnsCount === 1 ? 'min-h-[74px]' : '',
                    isActive
                      ? 'border-[3px] border-white bg-primary text-white shadow-[0_0_30px_rgba(19,127,236,0.5)]'
                      : 'border-slate-700 bg-slate-800 text-slate-300 hover:opacity-95',
                  ].join(' ')}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-flex size-7 flex-none items-center justify-center rounded-full text-[13px] font-extrabold ${
                      isActive ? 'bg-white text-primary' : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`material-symbols-outlined flex-none text-[22px] ${
                      isActive ? 'text-white' : 'text-primary'
                    }`}
                  >
                    {opt.icon}
                  </span>
                  <span
                    className={`font-extrabold leading-tight ${
                      columnsCount === 1 ? 'text-lg' : 'text-[15px]'
                    }`}
                  >
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

    </div>
    </div>
  );
};

export default FocusStage;
