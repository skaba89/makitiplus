import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { format } from "date-fns";
import { fr } from "date-fns/locale";

// Tailles de texte propres à Sahel Pro (tailwind.config.ts > fontSize).
// Sans cette déclaration, tailwind-merge prend `text-micro` pour une couleur
// et le supprime dès qu'une classe `text-<couleur>` le suit dans cn().
const twMerge = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: ["micro", "fine", "display", "amount-lg"] }] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Short date format: "25/06/2026" */
export const formatDate = (date: Date | string): string =>
  format(new Date(date), "dd/MM/yyyy");

/** Full date+time format: "25 juin 2026 à 14:30" */
export const formatDateTime = (date: Date | string): string =>
  format(new Date(date), "dd MMM yyyy 'à' HH:mm", { locale: fr });
