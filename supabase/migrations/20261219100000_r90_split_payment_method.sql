-- R90-06 : valeur d'enum dédiée aux ventes payées avec plusieurs moyens.
-- Fichier séparé : une valeur ajoutée par ALTER TYPE ne peut pas être
-- utilisée dans la transaction qui l'ajoute.
ALTER TYPE public.payment_method ADD VALUE IF NOT EXISTS 'mixed';
