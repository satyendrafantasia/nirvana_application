import clsx from 'clsx';
import { Slot } from '../../types/booking';

interface SlotGridProps {
  slots: Slot[];
  selectedSlot?: string;
  onSelect: (slot: Slot) => void;
}

const SlotGrid = ({ slots, selectedSlot, onSelect }: SlotGridProps) => {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {slots.map((slot) => {
        const isSelected = selectedSlot === slot.id;
        return (
          <button
            type="button"
            key={slot.id}
            aria-pressed={isSelected}
            disabled={!slot.available}
            onClick={() => onSelect(slot)}
            className={clsx(
              'booking-slot rounded-xl border px-5 py-2.5 text-sm font-semibold shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600',
              slot.available
                ? 'border-[#20352322] bg-white text-primary-900 hover:border-primary-300'
                : 'cursor-not-allowed border-dashed border-slate-200 bg-transparent text-slate-300'
            )}
          >
            <span className="booking-slot-check" aria-hidden="true">✓</span>
            <div>
              {new Date(slot.startTime).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit'
              })}
            </div>
            <p className="text-xs text-slate-500">
              {new Date(slot.endTime).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit'
              })}
            </p>
          </button>
        );
      })}
    </div>
  );
};

export default SlotGrid;
