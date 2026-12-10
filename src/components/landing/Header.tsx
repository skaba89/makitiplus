import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { CONTACT_MAILTO, navLinks } from "./content";

export const Header = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { user } = useAuth();
  const close = () => setIsMenuOpen(false);

  const actions = user ? (
    <Button asChild><Link to="/dashboard" onClick={close}>Tableau de bord</Link></Button>
  ) : (
    <>
      <Button asChild variant="ghost"><Link to="/auth" onClick={close}>Connexion</Link></Button>
      <Button asChild><a href={CONTACT_MAILTO} onClick={close}>Démonstration</a></Button>
    </>
  );

  return (
    <header className="fixed top-0 inset-x-0 z-50 bg-background/95 backdrop-blur-md border-b border-border safe-top">
      <div className="container-app">
        <div className="flex items-center justify-between h-16 sm:h-20">
          <Link to="/" className="flex items-center gap-2.5 shrink-0" aria-label="MakitiPlus, accueil">
            <span className="w-10 h-10 rounded-xl bg-primary text-primary-foreground grid place-items-center text-lg font-bold" aria-hidden="true">M</span>
            <span className="text-xl font-bold tracking-tight">Makiti<span className="text-primary">Plus</span></span>
          </Link>

          <nav aria-label="Navigation principale" className="hidden xl:flex items-center gap-5">
            {navLinks.map((l) => (
              <a key={l.name} href={l.href} className="py-2 font-medium text-muted-foreground hover:text-foreground transition-colors">{l.name}</a>
            ))}
          </nav>
          <div className="hidden xl:flex items-center gap-2">{actions}</div>

          <button
            type="button"
            className="xl:hidden h-11 w-11 grid place-items-center rounded-md"
            onClick={() => setIsMenuOpen((v) => !v)}
            onKeyDown={(e) => e.key === "Escape" && close()}
            aria-label={isMenuOpen ? "Fermer le menu" : "Ouvrir le menu"}
            aria-expanded={isMenuOpen}
            aria-controls="menu-mobile"
          >
            {isMenuOpen ? <X className="w-6 h-6" aria-hidden="true" /> : <Menu className="w-6 h-6" aria-hidden="true" />}
          </button>
        </div>

        {isMenuOpen && (
          <div id="menu-mobile" className="xl:hidden py-4 border-t border-border max-h-[75dvh] overflow-y-auto">
            <nav aria-label="Navigation mobile" className="flex flex-col">
              {navLinks.map((l) => (
                <a key={l.name} href={l.href} onClick={close} className="px-3 py-3 rounded-lg font-medium hover:bg-muted">{l.name}</a>
              ))}
            </nav>
            <div className="flex flex-col gap-2 mt-3">{actions}</div>
          </div>
        )}
      </div>
    </header>
  );
};
