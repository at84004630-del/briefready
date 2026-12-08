import type React from 'react';
import { useEffect, useRef } from 'react';
import { isPointerOutsideElement } from '../utils/browser';

export function useModalDialog(open: boolean, onClose: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (dialogRef.current) {
      pressedOutsideRef.current = isPointerOutsideElement(e, dialogRef.current);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (
      dialogRef.current &&
      pressedOutsideRef.current &&
      isPointerOutsideElement(e, dialogRef.current)
    ) {
      onClose();
    }
    pressedOutsideRef.current = false;
  };

  return { dialogRef, handlePointerDown, handlePointerUp };
}
