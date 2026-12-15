import { useCallback, useEffect, useState } from "react";

/**
 * Mode « plein soleil » (contraste élevé).
 *
 * Réglage propre à l'appareil — un même compte peut servir sur un téléphone
 * en extérieur et sur un PC en boutique — donc stocké en localStorage, pas en
 * base. Il ajoute la classe `.hc` sur <html>, qui redéfinit les tokens
 * (voir src/index.css).
 */
export const CONTRAST_STORAGE_KEY = "makitiplus_high_contrast";
const EVENT = "makitiplus:contrast-change";

export function readHighContrast(): boolean {
  try {
    return localStorage.getItem(CONTRAST_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function applyHighContrast(enabled: boolean, root: HTMLElement = document.documentElement) {
  root.classList.toggle("hc", enabled);
}

export function setHighContrast(enabled: boolean) {
  try {
    if (enabled) localStorage.setItem(CONTRAST_STORAGE_KEY, "1");
    else localStorage.removeItem(CONTRAST_STORAGE_KEY);
  } catch {
    // Stockage indisponible (navigation privée) : le réglage vaut pour la session.
  }
  applyHighContrast(enabled);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: enabled }));
}

export function useHighContrast(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState(readHighContrast);
  useEffect(() => {
    const onChange = (e: Event) => setEnabled(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);
  const update = useCallback((value: boolean) => setHighContrast(value), []);
  return [enabled, update];
}
