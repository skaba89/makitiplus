/** Coordonnées publiées de MakitiPlus. Rien ici ne doit être inventé : aucun e-mail tant qu'aucun domaine n'est à nous. */
export const CONTACT_PHONES = [
  { label: "+224 615 55 40 09", href: "tel:+224615554009" },
  { label: "+224 622 95 21 55", href: "tel:+224622952155" },
] as const;

export const CONTACT_PHONES_TEXT = CONTACT_PHONES.map((phone) => phone.label).join(" / ");
