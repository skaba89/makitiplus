import { Fragment } from "react";
import { CONTACT_PHONES } from "@/lib/contact";

/** Numéros de MakitiPlus, cliquables. */
export function ContactPhones({ className = "underline underline-offset-4" }: { className?: string }) {
  return (
    <>
      {CONTACT_PHONES.map((phone, index) => (
        <Fragment key={phone.href}>
          {index > 0 && " / "}
          <a href={phone.href} className={`whitespace-nowrap ${className}`}>{phone.label}</a>
        </Fragment>
      ))}
    </>
  );
}
