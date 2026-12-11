import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

const migrationPath = path.join(process.cwd(), "supabase/migrations/20261211230000_g14_payment_reminders_loyalty.sql");
const sql = fs.readFileSync(migrationPath, "utf8");

function functionBody(name: string): string {
  const marker = `FUNCTION public.${name}`;
  const start = sql.indexOf(marker);
  expect(start, name).toBeGreaterThan(-1);
  const slice = sql.slice(start);
  const open = slice.indexOf("$fn$");
  const close = slice.indexOf("$fn$", open + 4);
  expect(open, name).toBeGreaterThan(-1);
  expect(close, name).toBeGreaterThan(open);
  return slice.slice(open + 4, close);
}

describe("server-side reminder and loyalty checks", () => {
  it("rejects a queue without consent, after unsubscribe, and on a duplicate key before insert", () => {
    const queue = functionBody("queue_payment_reminder");
    const missing = queue.indexOf("RAISE EXCEPTION 'missing_consent'");
    const unsubscribed = queue.indexOf("RAISE EXCEPTION 'unsubscribed'");
    const duplicate = queue.indexOf("RAISE EXCEPTION 'duplicate'");
    const insert = queue.indexOf("INSERT INTO public.payment_reminder_history");
    expect(missing).toBeGreaterThan(-1);
    expect(unsubscribed).toBeGreaterThan(missing);
    expect(duplicate).toBeGreaterThan(unsubscribed);
    expect(insert).toBeGreaterThan(duplicate);
    expect(sql).toContain("UNIQUE (organization_id, dedup_key)");
    expect(queue).toMatch(/p_amount_minor IS NULL OR p_amount_minor <= 0/);
  });

  it("unsubscribes by token and does not expose that path as a staff-only function", () => {
    const unsubscribe = functionBody("unsubscribe_message_consent");
    expect(unsubscribe).toContain("SET unsubscribed_at = now()");
    expect(unsubscribe).toContain("unsubscribe_token = p_token");
    expect(unsubscribe).toContain("unsubscribed_at IS NULL");
    expect(unsubscribe).toContain("v_caller := auth.uid()");
    expect(unsubscribe).toContain("v_caller IS NULL");
    expect(unsubscribe).toContain("organization_id = v_caller_org");
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.unsubscribe_message_consent\(text\) TO anon, authenticated/);
    expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.queue_payment_reminder\([^)]*\) TO [^;]*\banon\b/);
  });

  it("returns an existing earn before it changes the points balance", () => {
    const earn = functionBody("earn_loyalty_points_for_sale");
    const existing = earn.indexOf("already_earned");
    const update = earn.indexOf("points_balance = points_balance +");
    expect(existing).toBeGreaterThan(-1);
    expect(update).toBeGreaterThan(existing);
    expect(earn).toMatch(/v_sale\.total_amount <> trunc\(v_sale\.total_amount\)/);
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS loyalty_earn_org_sale_number_uidx[\s\S]*loyalty_transactions \(organization_id, sale_number\)[\s\S]*WHERE type = 'earn' AND sale_number IS NOT NULL/,
    );
  });

  it("keeps provider I/O out of the dispatch function until both flags pass", () => {
    const dispatch = functionBody("dispatch_payment_reminder");
    const configured = dispatch.indexOf("not_configured");
    const authorized = dispatch.indexOf("not_authorized");
    const unwired = dispatch.indexOf("provider_not_wired");
    expect(configured).toBeGreaterThan(-1);
    expect(authorized).toBeGreaterThan(configured);
    expect(unwired).toBeGreaterThan(authorized);
    expect(dispatch).not.toMatch(/net\.http|pg_net|twilio|sendgrid|resend|api\.whatsapp|graph\.facebook/i);
    expect(sql).not.toMatch(/net\.http|pg_net|twilio|sendgrid|resend|api\.whatsapp|graph\.facebook/i);

    const page = fs.readFileSync(path.join(process.cwd(), "src/pages/PaymentReminders.tsx"), "utf8");
    const unsubscribePage = fs.readFileSync(path.join(process.cwd(), "src/pages/Unsubscribe.tsx"), "utf8");
    expect(page).toContain('supabase.rpc("queue_payment_reminder"');
    expect(page).toContain('supabase.rpc("dispatch_payment_reminder"');
    expect(unsubscribePage).toContain('supabase.rpc("unsubscribe_message_consent"');
    expect(page).not.toMatch(/send-whatsapp|twilio|sendgrid|resend|api\.whatsapp|graph\.facebook/i);
  });
});
