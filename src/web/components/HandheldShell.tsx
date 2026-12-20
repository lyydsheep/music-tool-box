import { ComponentChildren } from 'preact';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';

export interface BraunStripProps {
  combo: number;
  comboSweep?: boolean;
  hideCombo?: boolean;
  rockerLabel: string;
  onRockerMinus: () => void;
  onRockerPlus: () => void;
  actionLabel: string;
  actionTestId?: string;
  onAction: () => void;
  muted: boolean;
  onToggleMute: () => void;
}

export function BraunControlStrip(props: BraunStripProps) {
  const litCount = Math.min(5, Math.max(0, props.combo % 5 === 0 && props.combo > 0 ? 5 : props.combo % 5));
  return (
    <div class="pk-control-strip">
      {props.hideCombo ? (
        <div class="pk-combo-row" aria-label="硬件模式就绪">
          <span class="pk-silk-lbl">BANK</span>
          <div class="pk-led-bar" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((n) => (
              <span key={n} class="pk-led-pip" />
            ))}
          </div>
          <span class="pk-silk-lbl">READY</span>
        </div>
      ) : (
        <div class="pk-combo-row">
          <span class="pk-silk-lbl">COMBO</span>
          <div class="pk-led-bar" aria-label={`连击 ${props.combo}`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <span
                key={n}
                class={`pk-led-pip ${props.comboSweep ? 'sweep' : n <= litCount ? 'lit' : ''}`}
              />
            ))}
          </div>
          <span class="pk-silk-lbl tnum">×{props.combo}</span>
        </div>
      )}

      <div class="pk-braun-row">
        <div class="pk-ctrl-col">
          <span class="pk-silk-lbl">{props.rockerLabel}</span>
          <div class="pk-rocker">
            <button
              type="button"
              aria-label={`${props.rockerLabel} 减`}
              onClick={() => {
                audioEngine.unlock();
                audioEngine.playMechanicalClick('switch');
                triggerHaptic('tap');
                props.onRockerMinus();
              }}
            >
              −
            </button>
            <button
              type="button"
              aria-label={`${props.rockerLabel} 加`}
              onClick={() => {
                audioEngine.unlock();
                audioEngine.playMechanicalClick('switch');
                triggerHaptic('tap');
                props.onRockerPlus();
              }}
            >
              +
            </button>
          </div>
        </div>

        <div class="pk-ctrl-col">
          <span class="pk-silk-lbl">功能键</span>
          <button
            type="button"
            class="pk-orange-btn"
            data-testid={props.actionTestId}
            onClick={() => {
              audioEngine.unlock();
              audioEngine.playMechanicalClick('switch');
              triggerHaptic('tap');
              props.onAction();
            }}
          >
            <span class="pk-orange-dot" aria-hidden="true" />
            <span>{props.actionLabel}</span>
          </button>
        </div>

        <div class="pk-ctrl-col">
          <span class="pk-silk-lbl">声音开关</span>
          <div class="pk-mute-wrap">
            <span class={`pk-mute-led ${props.muted ? 'off' : ''}`} aria-hidden="true" />
            <button
              type="button"
              class={`pk-slide-switch ${props.muted ? 'muted' : ''}`}
              data-testid="toggle-mute"
              aria-label={props.muted ? '解除静音' : '开启静音'}
              onClick={() => {
                audioEngine.unlock();
                props.onToggleMute();
                triggerHaptic('tap');
              }}
            >
              <span class="pk-slide-txt off">OFF</span>
              <span class="pk-slide-txt on">ON</span>
              <span class="pk-slide-knob" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface LowerDeckProps {
  leftLabel: string;
  rightLabel?: string;
  children: ComponentChildren;
}

export function LowerHardwareDeck(props: LowerDeckProps) {
  return (
    <section class="pk-lower-deck">
      <div class="pk-deck-bar">
        <span>{props.leftLabel}</span>
        {props.rightLabel && <span>{props.rightLabel}</span>}
      </div>
      {props.children}
    </section>
  );
}
