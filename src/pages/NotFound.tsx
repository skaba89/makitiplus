import { useLocation } from "react-router-dom";
import { useEffect } from "react";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { reportError } from "@/lib/sentry";

const NotFound = () => {
  useDocumentTitle("Page introuvable");
  const location = useLocation();

  useEffect(() => {
    // Log navigation to non-existent route for monitoring
    if (import.meta.env.DEV) {
      reportError(new Error(`404: route inexistante ${location.pathname}`));
    }
  }, [location.pathname]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background">
      <div className="text-center">
        <h1 className="mb-4 text-4xl font-bold">404</h1>
        <p className="mb-4 text-xl text-muted-foreground">Page introuvable</p>
        <a href="/" className="inline-flex min-h-11 items-center text-primary underline hover:text-primary/90">
          Retour à l'accueil
        </a>
      </div>
    </main>
  );
};

export default NotFound;
