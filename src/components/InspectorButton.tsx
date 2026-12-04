import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion } from 'motion/react';
import { InspectorStore, buildInspectCopy, discardInspectorChanges, togglePicking } from '../inspector/inspector';
import { copyText } from '../copy-instruction';
import { ICON_CLIPBOARD_PLAIN, ICON_CHECK } from '../icons';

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

/** How many property changes the inspector holds across every element it has touched. */
export function useInspectorChanges(): number {
  const subscribe = useCallback((listener: () => void) => InspectorStore.subscribe(listener), []);
  const getChanges = useCallback(() => InspectorStore.getState().changes, []);
  return useSyncExternalStore(subscribe, getChanges, () => 0);
}

/** Copy parameters for the inspector's changes: one prompt covering every element, with a badge for the changes. */
export function InspectorCopyButton({ badge, wide = true }: { badge?: number; wide?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copyTimeout = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(copyTimeout.current), []);

  const handleCopy = async () => {
    if (!(await copyText(buildInspectCopy()))) return;
    setCopied(true);
    clearTimeout(copyTimeout.current);
    copyTimeout.current = setTimeout(() => setCopied(false), 1500);
  };

  return (
    <motion.button
      className="dialkit-toolbar-add dialkit-toolbar-primary"
      data-wide={wide ? 'true' : undefined}
      data-badge={badge ? 'true' : undefined}
      onClick={handleCopy}
      onPointerDown={(e) => e.stopPropagation()}
      title="Copy parameters"
      whileTap={{ scale: wide ? 0.98 : 0.9 }}
      transition={{ type: 'spring', visualDuration: 0.15, bounce: 0.3 }}
    >
      <span style={{ position: 'relative', width: 16, height: 16 }}>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ position: 'absolute', inset: 0, width: 16, height: 16, color: 'inherit' }}
          aria-hidden="true"
        >
          {copied ? <path d={ICON_CHECK} /> : (
            <>
              <path d={ICON_CLIPBOARD_PLAIN.board} />
              <path d={ICON_CLIPBOARD_PLAIN.body} />
            </>
          )}
        </svg>
      </span>
      {wide && <span>{copied ? 'Copied' : 'Copy parameters'}</span>}
      {badge ? <span className="dialkit-copy-badge" aria-label={`${badge} changes`}>{badge}</span> : null}
    </motion.button>
  );
}

/** Puts every change back as it was. Shown only while there are changes to discard. */
export function InspectorDiscardButton({ count }: { count: number }) {
  return (
    <button className="dialkit-inspect-discard" onClick={() => discardInspectorChanges()}>
      Discard {count} {count === 1 ? 'change' : 'changes'}
    </button>
  );
}
