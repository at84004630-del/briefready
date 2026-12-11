import { useEffect, useRef, useState } from 'react';

/** Shared popover menu controller: tracks container/viewport fit (left/right & dropup) and Escape/outside dismissal. */
export function usePopoverMenu() {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(true);
  const [openUpward, setOpenUpward] = useState(false);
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

      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUpward(spaceBelow < 340 && rect.top > spaceBelow);
    }
    setOpen((v) => !v);
  };

  return {
    open,
    setOpen,
    alignRight,
    openUpward,
    wrapRef,
    triggerRef,
    toggle,
  };
}
