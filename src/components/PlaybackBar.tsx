import { FastForward, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';

interface PlaybackBarProps {
  currentIndex: number;
  totalSteps: number;
  isPlaying: boolean;
  speedMs: number;
  hasBreakpoints?: boolean;
  onPlayToggle: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onJumpBreakpoint?: () => void;
  onReset: () => void;
  onSeek: (idx: number) => void;
  onSpeedChange: (ms: number) => void;
}

export function PlaybackBar({
  currentIndex,
  totalSteps,
  isPlaying,
  speedMs,
  hasBreakpoints,
  onPlayToggle,
  onStepBack,
  onStepForward,
  onJumpBreakpoint,
  onReset,
  onSeek,
  onSpeedChange,
}: PlaybackBarProps) {
  const disabled = totalSteps === 0;
  return (
    <div className="playback-bar">
      <div className="playback-controls">
        <button
          type="button"
          className="btn btn-icon"
          onClick={onReset}
          disabled={disabled || currentIndex === 0}
          title="Reset to step 1"
        >
          <RotateCcw size={14} />
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onStepBack}
          disabled={disabled || currentIndex <= 0}
          title="Step backward"
        >
          <SkipBack size={14} />
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onPlayToggle}
          disabled={disabled}
          style={{ minWidth: 80 }}
        >
          {isPlaying ? <Pause size={14} /> : <Play size={14} />}
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onStepForward}
          disabled={disabled || currentIndex >= totalSteps - 1}
          title="Step forward"
        >
          <SkipForward size={14} />
        </button>
        {onJumpBreakpoint && (
          <button
            type="button"
            className="btn btn-icon"
            onClick={onJumpBreakpoint}
            disabled={disabled || !hasBreakpoints || currentIndex >= totalSteps - 1}
            title="Run to next breakpoint"
          >
            <FastForward size={14} color={hasBreakpoints ? '#fb7185' : undefined} />
          </button>
        )}
      </div>

      <div className="scrubber-wrap">
        <input
          type="range"
          className="scrubber"
          min={0}
          max={Math.max(0, totalSteps - 1)}
          value={Math.min(currentIndex, Math.max(0, totalSteps - 1))}
          disabled={disabled}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Execution step scrubber"
        />
        <span className="step-counter">
          {totalSteps > 0 ? `${currentIndex + 1} / ${totalSteps}` : '0 / 0'}
        </span>
      </div>

      <select
        className="select-control"
        value={speedMs}
        onChange={(e) => onSpeedChange(Number(e.target.value))}
        aria-label="Playback speed"
      >
        <option value={1400}>0.5x Speed</option>
        <option value={850}>1x Speed</option>
        <option value={450}>1.8x Speed</option>
        <option value={220}>3.5x Speed</option>
      </select>
    </div>
  );
}
