let baseOverflow = '';
let lockCount = 0;

export function lockBodyScroll(): () => void {
  if (lockCount === 0) baseOverflow = document.body.style.overflow;
  lockCount += 1;
  document.body.style.overflow = 'hidden';
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) document.body.style.overflow = baseOverflow;
  };
}
