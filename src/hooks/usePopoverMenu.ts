import { useEffect, useRef, useState } from 'react';

/** Shared popover menu controller: tracks viewport edge alignment, outside pointer dismissal, and Escape focus restore. */
export function usePopoverMenu() {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(true);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const toggle = () => {
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const container = triggerRef.current.closest('.sheet');
      const boundsRight = container ? container.getBoundingClientRect().right : window.innerWidth;
      const boundsLeft = container ? container.getBoundingClientRect().left : 0;
      const spaceRight = boundsRight - rect.left;
      const spaceLeft = rect.right - boundsLeft;
      setAlignRight(spaceRight < 270 && spaceLeft >= spaceRight);
    }
    setOpen((v) => !v);
  };

  return {
    open,
    setOpen,
    alignRight,
    wrapRef,
    triggerRef,
    toggle,
  };
}
