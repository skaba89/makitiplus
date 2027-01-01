import { Link } from "react-router-dom";
import { BrandLogo } from "@/components/shared/BrandMark";
import { ContactPhones } from "@/components/ContactPhones";
import { navLinks } from "./content";

export const Footer = () => {
  const footerLinks = {
    legal: [
      { name: "Confidentialité", href: "/legal/confidentialite" },
      { name: "CGU", href: "/legal/cgu" },
    ],
  };
  const link = "inline-flex min-h-6 items-center py-1 text-muted-foreground hover:text-foreground transition-colors";

  return (
    <footer className="bg-muted/50 border-t border-border">
      <div className="container-app py-12">
        <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-8">
          <div>
            <BrandLogo markClassName="h-9 w-9" />
            <p className="text-muted-foreground mt-3">Caisse et gestion commerciale pour les commerces de Guinée.</p>
          </div>
          <nav aria-label="Produit">
            <p className="font-semibold mb-3">Produit</p>
            <ul className="space-y-1">
              {navLinks.slice(0, 3).map((l) => (
                <li key={l.name}><a href={l.href} className={link}>{l.name}</a></li>
              ))}
              <li><Link to="/pricing" className={link}>Tarifs</Link></li>
            </ul>
          </nav>
          <div id="contact" className="scroll-mt-24">
            <p className="font-semibold mb-3">Contact</p>
            <p><ContactPhones className={`${link} underline underline-offset-4`} /></p>
            <p className="text-muted-foreground mt-1">Conakry, République de Guinée</p>
          </div>
          <nav aria-label="Légal">
            <p className="font-semibold mb-3">Légal</p>
            <ul className="space-y-1">
              {footerLinks.legal.map((link) => (
                <li key={link.name}>
                  <Link to={link.href} className="inline-flex min-h-6 items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                    {link.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <p className="border-t border-border mt-10 pt-6 text-sm text-muted-foreground">
          © {new Date().getFullYear()} MakitiPlus. Édité par DataSphere Innovation Guinée.
        </p>
      </div>
    </footer>
  );
};
