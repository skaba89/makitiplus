import { ArrowRight, Check, WifiOff, ShoppingCart, Package, BarChart3 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CONTACT_MAILTO } from "./content";

const points = [
  "Vente enregistrée sur l'appareil, envoyée au retour du réseau",
  "Espèces, crédit client et référence Mobile Money",
  "Français et anglais, montants en franc guinéen",
];

export const Hero = () => (
  <section className="border-b border-border bg-gradient-to-br from-background via-background to-secondary/60">
    <div className="container-app grid lg:grid-cols-[1.1fr_0.9fr] gap-10 lg:gap-14 items-center py-16 sm:py-24 lg:py-28">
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
        <div className="rounded-2xl border bg-card p-5 shadow-soft">
          <div className="flex items-center justify-between gap-2 border-b pb-4"><span className="font-bold">MakitiPlus</span><span className="rounded-full bg-secondary px-3 py-1 text-xs text-secondary-foreground">Aperçu illustratif</span></div>
          <div className="grid gap-3 mt-4 sm:grid-cols-3">
            {[[ShoppingCart,"Ventes"],[Package,"Stocks"],[BarChart3,"Rapports"]].map(([Icon,label]) => {
              const FeatureIcon = Icon as typeof ShoppingCart;
              return <div key={String(label)} className="rounded-xl border bg-muted/30 p-3"><FeatureIcon className="h-5 w-5 text-primary mb-3" aria-hidden="true"/><p className="text-sm font-semibold">{String(label)}</p></div>;
            })}
          </div>
          <div className="mt-4 rounded-xl bg-primary/5 p-4"><p className="text-xs text-muted-foreground">Exemple de panier</p><p className="mt-1 text-2xl font-bold tabular-nums">505 000 GNF</p><p className="text-sm text-muted-foreground mt-1">Riz et huile — données fictives</p></div>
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
          Schéma de fonctionnement, pas une capture d'écran.
        </figcaption>
      </figure>
    </div>
  </section>
);
