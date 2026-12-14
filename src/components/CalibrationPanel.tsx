import { useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { ModelCalibration } from '../types/catalog';

interface CalibrationPanelProps {
  sku: string;
  calibration: ModelCalibration;
  showHeadOccluder: boolean;
  onToggleHeadOccluder: (next: boolean) => void;
  onChange: (next: ModelCalibration) => void;
  onReset: () => void;
}

interface SliderSpec {
  key: keyof ModelCalibration;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: SliderSpec[] = [
  { key: 'scale', label: 'Scale', min: 0.5, max: 1.5, step: 0.01 },
  { key: 'offsetX', label: 'Offset X', min: -0.05, max: 0.05, step: 0.001 },
  { key: 'offsetY', label: 'Offset Y', min: -0.05, max: 0.05, step: 0.001 },
  { key: 'offsetZ', label: 'Offset Z', min: -0.08, max: 0.08, step: 0.001 },
  { key: 'rotationX', label: 'Tilt X', min: -0.4, max: 0.4, step: 0.01 },
];

export function CalibrationPanel({
  sku,
  calibration,
  showHeadOccluder,
  onToggleHeadOccluder,
  onChange,
  onReset,
}: CalibrationPanelProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function handleCopyJson() {
    const json = JSON.stringify(calibration, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = json;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      setCopied(true);
    }
  }

  return (
    <aside
      aria-label="Debug Calibration Panel"
      className="border-t border-burgundy/15 bg-burgundy-tint/60 px-4 py-2.5 text-xs md:border-t"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 font-semibold text-burgundy">
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Calibration · {sku}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyJson()}
            className="inline-flex items-center gap-1 rounded-md border border-burgundy/25 bg-white px-2 py-0.5 text-[11px] font-medium text-burgundy hover:bg-burgundy-tint"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy JSON
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-md border border-burgundy/25 bg-white px-2 py-0.5 text-[11px] font-medium text-burgundy hover:bg-burgundy-tint"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>
      </div>

      <div className="mb-2 flex items-center justify-between rounded-lg border border-burgundy/15 bg-white/80 px-2.5 py-1.5">
        <span className="text-[11px] font-medium text-ink">
          Head Occluder Wireframe
        </span>
        <button
          type="button"
          aria-pressed={showHeadOccluder}
          onClick={() => onToggleHeadOccluder(!showHeadOccluder)}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
            showHeadOccluder
              ? 'bg-burgundy text-white'
              : 'border border-burgundy/25 bg-white text-burgundy hover:bg-burgundy-tint'
          }`}
        >
          {showHeadOccluder ? (
            <>
              <Eye className="h-3 w-3" />
              Showing
            </>
          ) : (
            <>
              <EyeOff className="h-3 w-3" />
              Show Head Occluder
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {SLIDERS.map(({ key, label, min, max, step }) => (
          <label key={key} className="flex flex-col gap-0.5">
            <span className="flex justify-between text-[11px] text-ink">
              <span>{label}</span>
              <span className="font-mono text-muted">
                {calibration[key].toFixed(
                  key === 'scale' || key === 'rotationX' ? 2 : 3,
                )}
              </span>
            </span>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={calibration[key]}
              onChange={(event) =>
                onChange({
                  ...calibration,
                  [key]: Number(event.target.value),
                })
              }
              className="accent-burgundy"
            />
          </label>
        ))}
      </div>
    </aside>
  );
}
