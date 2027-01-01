import { Check, Minus } from "lucide-react";
import { ContactPhones } from "@/components/ContactPhones";
import { CONTACT_PHONES } from "@/lib/contact";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";

const available = [
  "Vente, stock, achats, dépenses, crédit client",
  "Vente hors connexion après une première connexion",
  "Saisie de la référence Orange Money, MTN MoMo ou Wave",
  "Exports de rapports",
];
const notYet = [
  "Confirmation automatique des paiements Mobile Money",
  "Retours et avoirs depuis la caisse",
  "Journal comptable SYSCOHADA",
  "Boutique en ligne et catalogue public",
];

const faq = [
  ["Que se passe-t-il pendant une coupure Internet ?", "Vous continuez à vendre. Les ventes restent sur l'appareil et partent au retour du réseau. Ne videz pas les données du navigateur tant que des ventes sont en attente."],
  ["Les paiements Mobile Money sont-ils vérifiés ?", "Pas automatiquement. Le vendeur contrôle la réception sur le téléphone, puis saisit la référence de la transaction."],
  ["Comment ouvrir un compte ?", "Les comptes sont ouverts avec notre équipe. Appelez-nous en indiquant votre ville et votre type de commerce."],
];

export const Clarity = () => (
  <div className="bg-secondary/40 border-y border-border">
    <div className="container-app py-16 sm:py-20">
      <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">Une offre claire, sans mauvaises surprises</h2>
      <p className="text-muted-foreground mt-4 max-w-2xl">
        Avant de confier votre caisse à un logiciel, vous devez savoir ce qu'il fait aujourd'hui.
      </p>
      <div className="grid md:grid-cols-2 gap-5 mt-10">
        <div className="rounded-2xl border bg-card p-6">
          <h3 className="font-bold text-lg mb-4">Disponible</h3>
          <ul className="space-y-3">
            {available.map((t) => (
              <li key={t} className="flex gap-3"><Check className="h-5 w-5 mt-0.5 shrink-0 text-success" aria-hidden="true" />{t}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border bg-card p-6">
          <h3 className="font-bold text-lg mb-4">Pas encore disponible</h3>
          <ul className="space-y-3">
            {notYet.map((t) => (
              <li key={t} className="flex gap-3"><Minus className="h-5 w-5 mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />{t}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  </div>
);

export const Faq = () => (
  <div className="container-app py-16 sm:py-20 grid lg:grid-cols-[0.8fr_1.2fr] gap-8 lg:gap-16">
    <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">Questions fréquentes</h2>
    <dl className="divide-y divide-border border-y border-border">
      {faq.map(([q, a]) => (
        <div key={q} className="py-6">
          <dt className="font-semibold text-lg">{q}</dt>
          <dd className="text-muted-foreground mt-2 leading-relaxed">{a}</dd>
        </div>
      ))}
    </dl>
  </div>
);

export const CTA = () => (
  <div className="relative overflow-hidden bg-sidebar text-sidebar-foreground">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_90%_0%,hsl(var(--primary)/0.45),transparent_55%)]" />
    <div className="container-app relative py-16 sm:py-20 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
      <div>
        <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">Votre prochain chapitre commence avec MakitiPlus</h2>
        <p className="mt-4 max-w-xl text-sidebar-foreground/80">Découvrez le produit avec notre équipe et échangez sur les besoins de votre commerce.</p>
        <p className="mt-3">
          Appelez-nous au{" "}
          <ContactPhones className="underline underline-offset-4 font-semibold" />
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-3 shrink-0">
        <Button asChild size="lg" className="h-auto min-h-14 px-5 sm:px-8 whitespace-normal text-center"><a href={CONTACT_PHONES[0].href}>Demander une démonstration</a></Button>
        <Button asChild size="lg" variant="secondary"><Link to="/pricing">Comparer les offres</Link></Button>
      </div>
    </div>
  </div>
);
