import React from 'react';

interface AvailabilityToggleProps {
  /** The current answer: true = can make it, false = can't, null = not answered. */
  answer: boolean | null;
  /** Describes the partner and date, e.g. "Alice, 2025-07-01 6:00 PM", for screen readers. */
  label: string;
  /** Called with the new answer; null when the active button is clicked again. */
  onChange: (answer: boolean | null) => void;
}

/**
 * Two direct toggle buttons (can make it / can't make it). Clicking the active
 * one clears the answer.
 */
const AvailabilityToggle: React.FC<AvailabilityToggleProps> = ({ answer, label, onChange }) => (
  <div className="btn-group btn-group-sm" role="group" aria-label={label}>
    <button
      type="button"
      className={`btn ${answer === true ? 'btn-success' : 'btn-outline-secondary'}`}
      aria-pressed={answer === true}
      aria-label={`${label}: can make it`}
      title="Can make it"
      onClick={() => onChange(answer === true ? null : true)}
    >
      ✓
    </button>
    <button
      type="button"
      className={`btn ${answer === false ? 'btn-danger' : 'btn-outline-secondary'}`}
      aria-pressed={answer === false}
      aria-label={`${label}: can't make it`}
      title="Can't make it"
      onClick={() => onChange(answer === false ? null : false)}
    >
      ✗
    </button>
  </div>
);

export default AvailabilityToggle;
