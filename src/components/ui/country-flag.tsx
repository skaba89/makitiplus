import { cn } from "@/lib/utils";

interface CountryFlagProps {
  countryCode: string;
  className?: string;
  size?: "sm" | "md" | "lg";
}

/**
 * Renders a country flag from the self-hosted set in `public/flags/`
 * (40px-wide PNGs, see public/flags/SOURCES.md). Served by the app itself,
 * so flags stay visible offline and on networks that block third-party hosts.
 * Replaces emoji flags for consistent cross-platform rendering.
 */
export const CountryFlag = ({ countryCode, className, size = "md" }: CountryFlagProps) => {
  const code = countryCode.toLowerCase();
  const dimensions = {
    sm: { w: 16, h: 12 },
    md: { w: 20, h: 15 },
    lg: { w: 28, h: 21 },
  };

  const { w, h } = dimensions[size];

  return (
    <img
      src={`/flags/${code}.png`}
      alt={`Drapeau ${countryCode}`}
      width={w}
      height={h}
      className={cn("inline-block rounded-sm object-cover", className)}
      loading="lazy"
      onError={(e) => {
        // Fallback: hide the broken image
        (e.target as HTMLImageElement).style.display = "none";
      }}
    />
  );
};
