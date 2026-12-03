import { useCallback, useSyncExternalStore } from 'react';
import { motion } from 'motion/react';
import { InspectorStore, togglePicking } from '../inspector/inspector';

// The toolbar button that starts (or stops) picking an element to tune. Pressed while picking.
export function InspectorButton() {
  const subscribe = useCallback((listener: () => void) => InspectorStore.subscribe(listener), []);
  const getPicking = useCallback(() => InspectorStore.getState().picking, []);
  const picking = useSyncExternalStore(subscribe, getPicking, () => false);
  const label = picking ? 'Stop selecting (Esc)' : 'Select an element to tune';

  return (
    <motion.button
      className="dialkit-toolbar-add dialkit-inspect-toggle"
      data-active={picking || undefined}
      aria-pressed={picking}
      aria-label={label}
      title={label}
      // Its own press mustn't be taken as the page click that picks an element.
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => togglePicking()}
      whileTap={{ scale: 0.9 }}
      transition={{ type: 'spring', visualDuration: 0.15, bounce: 0.3 }}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 4H5a1 1 0 0 0-1 1v4M4 13v1M4 18v1a1 1 0 0 0 1 1h4M13 4h1M18 4h1a1 1 0 0 1 1 1v4" />
        <path d="M12.5 12.5l8 3-3.5 1.5L15.5 20.5z" fill="currentColor" />
      </svg>
    </motion.button>
  );
}
