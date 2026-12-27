-- MKP-017 (#97) : nouvelle valeur du cache organizations.subscription_plan.
-- Fichier séparé : une valeur d'enum ajoutée ne peut pas être utilisée dans la
-- transaction qui l'ajoute. Additif, idempotent, sans modification de données.
ALTER TYPE public.subscription_plan ADD VALUE IF NOT EXISTS 'essentiel' BEFORE 'croissance';
