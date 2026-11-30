import { ArrowRight, Check, WifiOff } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CONTACT_MAILTO } from "./content";

const points = [
  "Vente enregistrée sur l'appareil, envoyée au retour du réseau",
  "Espèces, crédit client et référence Mobile Money",
  "Français et anglais, montants en franc guinéen",
];

export const Hero = () => (
  <section className="border-b border-border">
    <div className="container-app grid lg:grid-cols-[1.1fr_0.9fr] gap-12 lg:gap-16 items-center py-14 sm:py-20 lg:py-24">
      <div>
        <p className="text-sm font-semibold text-primary mb-4">
          Caisse et gestion commerciale, depuis Conakry
        </p>
        <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold leading-[1.08] tracking-tight text-balance">
          Le réseau coupe. La caisse continue.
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

      <figure>
        <div
          className="rounded-lg border border-border bg-card shadow-medium"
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
