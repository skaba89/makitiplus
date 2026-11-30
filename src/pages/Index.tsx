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
      <section id="limits" className="scroll-mt-20"><Clarity /></section>
      <section id="faq" className="scroll-mt-20"><Faq /></section>
      <section id="contact" className="scroll-mt-20"><CTA /></section>
    </main>
    <Footer />
  </div>
);

export default Index;
