import { cn } from "@/lib/utils";

/**
 * Marque MakitiPlus « Sahel Pro » : un M au trait arrondi sur fond émeraude,
 * avec une pastille terracotta « + ». SVG inline, couleurs tirées des tokens
 * (`primary`, `primary-foreground`, `highlight`) : suit le thème clair, sombre
 * et contraste élevé, sans ressource externe (CSP).
 */
export interface BrandMarkProps {
  className?: string;
  /** Texte accessible. Laisser vide quand le nom est déjà écrit à côté. */
  title?: string;
}

export const BrandMark = ({ className, title }: BrandMarkProps) => (
  <svg
    viewBox="0 0 40 40"
    className={cn("h-10 w-10 shrink-0", className)}
    role={title ? "img" : undefined}
    aria-label={title || undefined}
    aria-hidden={title ? undefined : true}
    focusable="false"
  >
    <rect width="40" height="40" rx="10" className="fill-primary" />
    <path
      d="M8.5 29V12.5l8.25 8.25L25 12.5V29"
      fill="none"
      className="stroke-primary-foreground"
      strokeWidth="3.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="32" cy="29" r="4.75" className="fill-highlight" />
    <path d="M32 26.6v4.8M29.6 29h4.8" className="stroke-highlight-foreground" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

export interface BrandLogoProps {
  className?: string;
  markClassName?: string;
  /** Sur fond sombre (panneau de connexion) : texte clair. */
  onDark?: boolean;
  /** Ligne secondaire sous le nom. */
  tagline?: string;
}

/** Marque + nom « MakitiPlus ». Le nom est du texte réel (lisible, traduisible). */
export const BrandLogo = ({ className, markClassName, onDark = false, tagline }: BrandLogoProps) => (
  <span className={cn("inline-flex items-center gap-2.5", className)}>
    <BrandMark className={markClassName} />
    <span className="min-w-0 leading-tight">
      <span className={cn("block text-xl font-extrabold tracking-tight", onDark ? "text-sidebar-foreground" : "text-foreground")}>
        Makiti<span className={onDark ? "text-sidebar-primary" : "text-primary"}>Plus</span>
      </span>
      {tagline && (
        <span className={cn("block text-micro font-semibold uppercase tracking-[0.16em]", onDark ? "text-sidebar-foreground/60" : "text-muted-foreground")}>
          {tagline}
        </span>
      )}
    </span>
  </span>
);
