import { BarChart3, Package, ReceiptText, Store, Truck, Users, Wallet, WifiOff, type LucideIcon } from "lucide-react";

const groups: { title: string; items: { icon: LucideIcon; title: string; text: string }[] }[] = [
  {
    title: "Au comptoir",
    items: [
      { icon: WifiOff, title: "Vente hors connexion", text: "File d'attente conservée sur l'appareil et écran de suivi des ventes non envoyées." },
      { icon: ReceiptText, title: "Reçus", text: "Tickets 58 et 80 mm, PDF et partage par WhatsApp." },
      { icon: Wallet, title: "Clôture de caisse", text: "Fond de caisse, écart constaté et validation par un responsable." },
    ],
  },
  {
    title: "En réserve",
    items: [
      { icon: Package, title: "Stock", text: "Seuils d'alerte, dates de péremption et historique des mouvements." },
      { icon: Truck, title: "Achats", text: "Fournisseurs, bons de commande et réceptions partielles." },
      { icon: Store, title: "Plusieurs magasins", text: "Un stock et des ventes suivis par magasin." },
    ],
  },
  {
    title: "Au bureau",
    items: [
      { icon: Users, title: "Crédit client", text: "Solde par client, paiements partiels et historique." },
      { icon: BarChart3, title: "Rapports", text: "Ventes, dépenses, marge et activité des vendeurs." },
      { icon: Users, title: "Rôles", text: "Administrateur, manager, vendeur et comptable." },
    ],
  },
];

export const Features = () => (
  <div className="container-app py-20 sm:py-24">
    <p className="text-sm font-semibold text-primary mb-3">Une plateforme, plusieurs métiers</p>
    <h2 className="text-3xl sm:text-4xl font-bold tracking-tight max-w-2xl text-balance">
      Du comptoir au bureau, les mêmes chiffres
    </h2>
    <p className="mt-4 max-w-2xl text-muted-foreground leading-relaxed">Retrouvez les outils essentiels de votre activité, de la première vente au suivi des achats et des clients.</p>
    <div className="grid lg:grid-cols-3 gap-4 lg:gap-6 mt-10">
      {groups.map((g) => (
        <div key={g.title} className="rounded-2xl border bg-card p-5 sm:p-6 shadow-soft min-w-0">
          <h3 className="font-bold text-xl border-b border-border pb-4">{g.title}</h3>
          <ul className="divide-y divide-border">
            {g.items.map((f) => (
              <li key={f.title} className="flex gap-4 py-5">
                <span className="shrink-0 rounded-xl bg-primary/10 p-2.5"><f.icon className="h-5 w-5 text-primary" aria-hidden="true" /></span>
                <div>
                  <p className="font-semibold">{f.title}</p>
                  <p className="text-sm leading-relaxed text-muted-foreground mt-1">{f.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  </div>
);
