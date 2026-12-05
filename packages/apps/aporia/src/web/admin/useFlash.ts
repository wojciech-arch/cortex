import { useEffect, useState } from 'react';

const FLASH_MS = 3000;

export function useFlash(): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    const id = setTimeout(() => setOn(false), FLASH_MS);
    return () => clearTimeout(id);
  }, [on]);
  return [on, () => setOn(true)];
}
