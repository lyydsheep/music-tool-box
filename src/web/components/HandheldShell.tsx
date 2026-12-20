import { ComponentChildren } from 'preact';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';

// ---------------------------------------------------------------------------
// Zone 2: Ergonomics-First ScreenWell + embedded 3.5px 5-segment LED lip
// ---------------------------------------------------------------------------

export interface ScreenWellProps {
  children: ComponentChildren;
  shutterTick?: number;
  flashKey?: number;
  combo?: number;
  comboSweep?: boolean;
  hideLed?: boolean;
  lcdTestId?: string;
}

export function ScreenWell(props: ScreenWellProps) {
  const combo = props.combo ?? 0;
  const litCount = props.hideLed
    ? 0
    : Math.min(5, Math.max(0, combo % 5 === 0 && combo > 0 ? 5 : combo % 5));

  return (
    <section class="pk-screen-well">
      <div class="pk-lcd" data-testid={props.lcdTestId}>
        {props.shutterTick !== undefined && props.shutterTick > 0 && (
          <div key={`shutter-${props.shutterTick}`} class="pk-lcd-shutter" aria-hidden="true" />
        )}
        {props.flashKey !== undefined && props.flashKey > 0 && (
          <div key={`flash-${props.flashKey}`} class="lcd-flash-win" aria-hidden="true" />
        )}
        {props.children}
      </div>
      <div
        class={`pk-led-lip${props.hideLed ? ' dim' : ''}`}
        aria-label={props.hideLed ? undefined : `连击进度 ${combo}`}
        aria-hidden={props.hideLed ? 'true' : undefined}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <span
            key={n}
            class={`pk-led-seg${
              props.hideLed
                ? ''
                : props.comboSweep
                  ? ' sweep'
                  : n <= litCount
                    ? ' lit'
                    : ''
            }`}
          />
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Zone 3: Tactile Braun ActionBar, ActionButton, and Metronome BpmStepper
// ---------------------------------------------------------------------------

export interface ActionBarProps {
  children: ComponentChildren;
  className?: string;
}

export function ActionBar(props: ActionBarProps) {
  return (
    <div class={`pk-action-bar${props.className ? ` ${props.className}` : ''}`}>
      {props.children}
    </div>
  );
}

export interface ActionButtonProps {
  variant: 'primary' | 'secondary';
  label: string;
  icon?: ComponentChildren;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
  ariaLabel?: string;
}

export function ActionButton(props: ActionButtonProps) {
  const trimmedLabel = props.label.trimStart();
  const hasLeadingSymbol =
    trimmedLabel.startsWith('▶') ||
    trimmedLabel.startsWith('■') ||
    trimmedLabel.startsWith('●') ||
    trimmedLabel.startsWith('↻') ||
    trimmedLabel.startsWith('🔊');

  return (
    <button
      type="button"
      class={`pk-action-btn ${props.variant}`}
      data-testid={props.testId}
      aria-label={props.ariaLabel ?? props.label}
      disabled={props.disabled}
      onClick={() => {
        if (props.disabled) return;
        audioEngine.unlock();
        audioEngine.playMechanicalClick('switch');
        triggerHaptic('tap');
        props.onClick();
      }}
    >
      {props.icon ? (
        <span class="pk-action-icon" aria-hidden="true">
          {props.icon}
        </span>
      ) : props.variant === 'primary' && !hasLeadingSymbol ? (
        <span class="pk-orange-dot" aria-hidden="true" />
      ) : null}
      <span>{props.label}</span>
    </button>
  );
}

export interface BpmStepperProps {
  bpm: number;
  onMinus: () => void;
  onPlus: () => void;
  min?: number;
  max?: number;
}

export function BpmStepper(props: BpmStepperProps) {
  const atMin = props.min !== undefined && props.bpm <= props.min;
  const atMax = props.max !== undefined && props.bpm >= props.max;

  return (
    <div class="pk-bpm-stepper" role="group" aria-label="速度 BPM 调节">
      <button
        type="button"
        class="pk-bpm-btn"
        aria-label="降低 BPM"
        disabled={atMin}
        onClick={() => {
          if (atMin) return;
          audioEngine.unlock();
          audioEngine.playMechanicalClick('switch');
          triggerHaptic('tap');
          props.onMinus();
        }}
      >
        −
      </button>
      <div class="pk-bpm-readout tnum">
        <span class="pk-bpm-val">{props.bpm}</span>
        <span class="pk-bpm-unit">BPM</span>
      </div>
      <button
        type="button"
        class="pk-bpm-btn"
        aria-label="提高 BPM"
        disabled={atMax}
        onClick={() => {
          if (atMax) return;
          audioEngine.unlock();
          audioEngine.playMechanicalClick('switch');
          triggerHaptic('tap');
          props.onPlus();
        }}
      >
        +
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Zone 4A + 4B: LowerHardwareDeck with mandatory non-interactive guard rail
// ---------------------------------------------------------------------------

export interface LowerDeckProps {
  leftLabel: string;
  rightLabel?: string;
  children: ComponentChildren;
}

export function LowerHardwareDeck(props: LowerDeckProps) {
  return (
    <section class="pk-lower-deck">
      <div class="pk-guard-rail" aria-hidden="true">
        <span>{props.leftLabel}</span>
        {props.rightLabel && <span>{props.rightLabel}</span>}
      </div>
      {props.children}
    </section>
  );
}
