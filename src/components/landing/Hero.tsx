import { ArrowRight, Check, WifiOff, ShoppingCart, Package, BarChart3 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/shared/BrandMark";
import { CONTACT_MAILTO } from "./content";

const points = [
  "Vente enregistrée sur l'appareil, envoyée au retour du réseau",
  "Espèces, crédit client et référence Mobile Money",
  "Français et anglais, montants en franc guinéen",
];

/** Répartition fictive, affichée dans l'aperçu illustratif. */
const paymentMix = [
  { label: "Espèces", share: 52, bar: "bg-pay-cash" },
  { label: "Orange Money", share: 31, bar: "bg-pay-orange" },
  { label: "MTN MoMo", share: 17, bar: "bg-pay-mtn" },
];

export const Hero = () => (
  <section className="relative overflow-hidden border-b border-border bg-background">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_85%_10%,hsl(var(--primary)/0.10),transparent_55%),radial-gradient(ellipse_at_10%_95%,hsl(var(--highlight)/0.08),transparent_45%)]" />
    <div className="container-app relative grid lg:grid-cols-[1.1fr_0.9fr] gap-10 lg:gap-14 items-center py-16 sm:py-24 lg:py-28">
      <div>
        <p className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-4 py-2 text-sm font-semibold text-primary mb-6">
          Caisse et gestion commerciale, depuis Conakry
        </p>
        <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold leading-[1.08] tracking-tight text-balance">
          Pilotez votre commerce. <span className="text-primary">Même quand le réseau coupe.</span>
        </h1>
        <p className="text-lg text-muted-foreground mt-6 max-w-xl leading-relaxed">
          MakitiPlus réunit la vente, le stock, le crédit client et la clôture de
          caisse dans un seul outil, pensé pour les commerces de Guinée.
        </p>
        <ul className="mt-6 space-y-3">
          {points.map((p) => (
            <li key={p} className="flex gap-3">
              <Check className="h-5 w-5 mt-0.5 shrink-0 text-success" aria-hidden="true" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col sm:flex-row gap-3 mt-8">
          <Button asChild size="lg" className="h-auto min-h-14 px-5 sm:px-8 whitespace-normal text-center">
            <a href={CONTACT_MAILTO}>
              Demander une démonstration
              <ArrowRight aria-hidden="true" />
            </a>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/pricing">Voir les tarifs</Link>
          </Button>
        </div>
      </div>

      <figure className="min-w-0 space-y-4">
        <div className="rounded-2xl border bg-card shadow-medium overflow-hidden ring-1 ring-foreground/[0.03]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <span className="flex items-center gap-2 font-bold"><BrandMark className="h-8 w-8" /> MakitiPlus</span>
            <span className="rounded-full bg-secondary px-3 py-1 text-xs text-secondary-foreground">Aperçu illustratif</span>
          </div>
          <div className="bg-muted/30 p-3 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg font-bold tracking-tight">Tableau de bord</p>
              <span className="text-xs text-muted-foreground">Exemple de présentation</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              {[
                { icon: ShoppingCart, label: "Ventes", value: "4 800 000 GNF" },
                { icon: Package, label: "Produits", value: "128" },
                { icon: BarChart3, label: "Transactions", value: "86" },
                { icon: WifiOff, label: "Ventes en attente", value: "2" },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} className="min-w-0 rounded-xl border bg-card p-3">
                  <Icon className="h-4 w-4 text-primary mb-2" aria-hidden="true" />
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="text-sm sm:text-base font-bold tabular-nums [overflow-wrap:anywhere]">{value}</p>
                </div>
              ))}
            </div>
            <div className="rounded-xl border bg-card p-4">
              <p className="font-semibold text-sm">Paiements du jour</p>
              <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                {paymentMix.map((m) => (
                  <span key={m.label} className={m.bar} style={{ width: `${m.share}%` }} />
                ))}
              </div>
              <ul className="mt-3 grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-3">
                {paymentMix.map((m) => (
                  <li key={m.label} className="flex min-w-0 items-center gap-1.5">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${m.bar}`} aria-hidden="true" />
                    <span className="truncate text-muted-foreground">{m.label}</span>
                    <span className="ml-auto font-semibold tabular-nums sm:ml-0">{m.share} %</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border bg-card p-4">
              <p className="font-semibold text-sm">Évolution des ventes</p>
              <svg viewBox="0 0 320 100" className="w-full mt-3 text-primary" aria-hidden="true">
                <path d="M0 25H320 M0 50H320 M0 75H320" fill="none" stroke="currentColor" opacity=".12" />
                <path d="M0 88 L40 70 L80 76 L120 46 L160 56 L200 30 L240 40 L280 15 L320 8 V100 H0Z" fill="currentColor" opacity=".09" />
                <path d="M0 88 L40 70 L80 76 L120 46 L160 56 L200 30 L240 40 L280 15 L320 8" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" fill="none" />
              </svg>
              <p className="text-xs text-muted-foreground mt-2">Graphique et chiffres fictifs, non contractuels.</p>
            </div>
          </div>
        </div>
        <div
          className="rounded-2xl border border-border bg-card shadow-soft"
          role="img"
          aria-label="Schéma du parcours d'une vente hors connexion : enregistrée sur l'appareil, mise en attente, puis envoyée au retour du réseau"
        >
          <div className="flex items-center gap-2 border-b border-border px-5 py-4 font-semibold">
            <WifiOff className="h-5 w-5 text-primary" aria-hidden="true" />
            Une vente sans réseau
          </div>
          <ol className="divide-y divide-border">
            {[
              ["Encaisser", "Le panier est validé, même hors connexion."],
              ["Conserver", "La vente est gardée sur l'appareil, sous un numéro unique."],
              ["Envoyer", "Au retour du réseau, elle part vers le serveur."],
              ["Contrôler", "Le même numéro renvoyé deux fois ne crée qu'une vente."],
            ].map(([title, text], i) => (
              <li key={title} className="flex gap-4 px-5 py-4">
                <span className="font-bold text-primary tabular-nums">{i + 1}</span>
                <span>
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-sm text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <figcaption className="text-sm text-muted-foreground mt-3">
          Illustration du produit et schéma de fonctionnement, pas une capture d’écran réelle.
        </figcaption>
      </figure>
    </div>
  </section>
);
