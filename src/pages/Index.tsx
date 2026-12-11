import { Header } from "@/components/landing/Header";
import { Hero } from "@/components/landing/Hero";
import { Features } from "@/components/landing/Features";
import { Clarity, CTA, Faq } from "@/components/landing/Clarity";
import { Footer } from "@/components/landing/Footer";

const Index = () => (
  <div className="min-h-screen bg-background">
    <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:bg-card focus:p-3">
      Aller au contenu
    </a>
    <Header />
    <main id="contenu" className="pt-16 sm:pt-20">
      <Hero />
      <section id="features" className="scroll-mt-20"><Features /></section>
      <section aria-labelledby="sectors-title" className="container-app py-16 sm:py-20">
        <p className="text-sm font-semibold text-primary">Conçu pour votre activité</p>
        <h2 id="sectors-title" className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight">Du commerce de proximité à la gestion multi-boutiques</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            ["Boutiques et supérettes", "Encaissement, suivi du stock et crédit client."],
            ["Commerces alimentaires", "Catalogue, alertes de stock et suivi des dates de péremption."],
            ["Réseaux de magasins", "Organisation des points de vente et suivi des activités selon les droits et le forfait."],
          ].map(([title, description]) => <article key={title} className="rounded-2xl border bg-card p-6"><h3 className="font-bold text-lg">{title}</h3><p className="mt-3 text-muted-foreground leading-relaxed">{description}</p></article>)}
        </div>
      </section>
      <section id="limits" className="scroll-mt-20"><Clarity /></section>
      <section id="faq" className="scroll-mt-20"><Faq /></section>
      <section id="contact" className="scroll-mt-20"><CTA /></section>
    </main>
    <Footer />
  </div>
);

export default Index;
