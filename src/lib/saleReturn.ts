import { previewReturnRefund } from "@/lib/returnRefundPreview";
import { validateReturnQuantities } from "@/lib/returnQuantity";
import { SALE_RETURN_PERMISSION, SALE_RETURN_ROLES, type AppRole } from "@/types";

/** Server RPC `create_sale_return` is authoritative. This module quotes amounts
 * and mirrors the same rules for tests: historical integers, locked quantities,
 * stock, cash, customer credit, permission, audit and idempotent replay. */

export type SalePaymentMethod =
  | "cash"
  | "wave"
  | "orange_money"
  | "mtn_money"
  | "moov_money"
  | "mpesa"
  | "card"
  | "credit";

export type RefundSettlement = "cash" | "customer_credit" | "tender";

export interface SaleLineRecord {
  id: string;
  productId: string | null;
  productName: string;
  quantity: number;
  totalMinor: number;
}

export interface SaleRecord {
  id: string;
  organizationId: string;
  storeId: string | null;
  saleNumber: string;
  paymentMethod: SalePaymentMethod;
  totalMinor: number;
  customerId: string | null;
  lines: SaleLineRecord[];
}

export interface ReturnLineRequest {
  saleItemId: string;
  quantity: number;
  restock: boolean;
}

export interface QuotedReturnLine {
  saleItemId: string;
  productId: string | null;
  productName: string;
  quantity: number;
  refundMinor: number;
  restock: boolean;
  remainingAfterReturn: number;
}

export interface QuotedReturn {
  totalMinor: number;
  settlement: RefundSettlement;
  lines: QuotedReturnLine[];
}

export interface RefundReceiptLine {
  saleItemId: string;
  productName: string;
  quantity: number;
  refundMinor: number;
  restock: boolean;
}

export interface RefundReceipt {
  kind: "refund";
  returnId: string;
  returnNumber: string;
  saleId: string;
  saleNumber: string;
  organizationId: string;
  settlement: RefundSettlement;
  paymentMethod: SalePaymentMethod;
  totalMinor: number;
  lines: RefundReceiptLine[];
  createdAt: string;
}

export type SaleReturnErrorCode = "not_found" | "forbidden" | "over_return" | "conflict" | "invalid" | "credit";

export class SaleReturnError extends Error {
  readonly code: SaleReturnErrorCode;
  constructor(code: SaleReturnErrorCode, message: string) {
    super(message);
    this.name = "SaleReturnError";
    this.code = code;
  }
}

export interface PostSaleReturnInput {
  organizationId: string;
  actorId: string;
  role: AppRole;
  /** Explicit organization override of sales.return. Undefined uses the default roles. */
  permissionOverride?: boolean;
  saleId: string;
  clientRequestId: string;
  lines: ReturnLineRequest[];
  now?: string;
}

interface StoredReturn {
  organizationId: string;
  saleId: string;
  clientRequestId: string;
  fingerprint: string;
  settlement: RefundSettlement;
  totalMinor: number;
  lines: RefundReceiptLine[];
  receipt: RefundReceipt;
}

interface ProductStock {
  id: string;
  organizationId: string;
  storeId: string | null;
  stock: number;
}

interface CustomerBalance {
  id: string;
  organizationId: string;
  totalCredit: number;
}

export interface SaleReturnAuditEntry {
  action: "sale.return";
  actorId: string;
  organizationId: string;
  saleId: string;
  returnNumber: string;
  totalMinor: number;
  settlement: RefundSettlement;
}

export interface CreditLedgerEntry {
  organizationId: string;
  customerId: string;
  saleId: string;
  amount: number;
  type: "refund";
}

function assertMinor(value: number, message: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new SaleReturnError("invalid", message);
}

export function settlementFor(method: SalePaymentMethod): RefundSettlement {
  if (method === "cash") return "cash";
  if (method === "credit") return "customer_credit";
  return "tender";
}

export function returnRequestFingerprint(saleId: string, lines: ReturnLineRequest[]): string {
  const normalized = [...lines]
    .map((line) => ({ saleItemId: line.saleItemId, quantity: line.quantity, restock: line.restock }))
    .sort((a, b) => (a.saleItemId < b.saleItemId ? -1 : a.saleItemId > b.saleItemId ? 1 : 0));
  return JSON.stringify({ saleId, lines: normalized });
}

/** Net historical amount of one line after the sale-level total is allocated. */
export function historicalNetLineMinor(saleTotalMinor: number, lines: Pick<SaleLineRecord, "id" | "totalMinor">[], lineId: string): number {
  assertMinor(saleTotalMinor, "Montant historique non entier");
  const ordered = [...lines].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!ordered.some((line) => line.id === lineId)) throw new SaleReturnError("invalid", "Ligne hors de la vente");
  for (const line of ordered) assertMinor(line.totalMinor, "Montant historique non entier");
  const weight = ordered.reduce((sum, line) => sum + line.totalMinor, 0);
  if (!Number.isSafeInteger(weight)) throw new SaleReturnError("invalid", "Montant historique non entier");
  if (weight === 0 && saleTotalMinor !== 0) throw new SaleReturnError("invalid", "Historique de vente incohérent");
  if (weight === saleTotalMinor) return ordered.find((line) => line.id === lineId)!.totalMinor;
  let previous = 0;
  for (const line of ordered) {
    if (line.totalMinor === 0) {
      if (line.id === lineId) return 0;
      continue;
    }
    const share = previewReturnRefund(saleTotalMinor, weight, previous, line.totalMinor);
    previous += line.totalMinor;
    if (line.id === lineId) return share;
  }
  throw new SaleReturnError("invalid", "Ligne hors de la vente");
}

export function quoteSaleReturn(sale: SaleRecord, alreadyReturned: ReadonlyMap<string, number>, requested: ReturnLineRequest[]): QuotedReturn {
  assertMinor(sale.totalMinor, "Montant historique non entier");
  if (!requested.length) throw new SaleReturnError("invalid", "Retour sans ligne");
  const seen = new Set<string>();
  for (const row of requested) {
    if (!row.saleItemId || seen.has(row.saleItemId) || typeof row.restock !== "boolean" || !Number.isSafeInteger(row.quantity) || row.quantity <= 0) {
      throw new SaleReturnError("invalid", "Demande de retour invalide");
    }
    seen.add(row.saleItemId);
    const line = sale.lines.find((item) => item.id === row.saleItemId);
    const already = line ? alreadyReturned.get(line.id) ?? 0 : 0;
    if (line && (!Number.isSafeInteger(already) || row.quantity > line.quantity - already)) {
      throw new SaleReturnError("over_return", "Quantité retournée supérieure au maximum retournable");
    }
  }
  let checked;
  try {
    checked = validateReturnQuantities(
      sale.lines.map((line) => ({ id: line.id, sold: line.quantity, alreadyReturned: alreadyReturned.get(line.id) ?? 0 })),
      requested.map((row) => ({ saleLineId: row.saleItemId, quantity: row.quantity })),
    );
  } catch (error) {
    throw new SaleReturnError("invalid", error instanceof Error ? error.message : "Demande de retour invalide");
  }
  const lines = checked.map((row) => {
    const source = sale.lines.find((line) => line.id === row.saleLineId)!;
    const request = requested.find((line) => line.saleItemId === row.saleLineId)!;
    const already = source.quantity - row.remainingAfterReturn - row.quantity;
    const net = historicalNetLineMinor(sale.totalMinor, sale.lines, source.id);
    const refundMinor = previewReturnRefund(net, source.quantity, already, row.quantity);
    return {
      saleItemId: source.id,
      productId: source.productId,
      productName: source.productName,
      quantity: row.quantity,
      refundMinor,
      restock: request.restock,
      remainingAfterReturn: row.remainingAfterReturn,
    };
  });
  const totalMinor = lines.reduce((sum, line) => sum + line.refundMinor, 0);
  if (!Number.isSafeInteger(totalMinor)) throw new SaleReturnError("invalid", "Montant historique non entier");
  return { totalMinor, settlement: settlementFor(sale.paymentMethod), lines };
}

function mayReturn(role: AppRole, override: boolean | undefined): boolean {
  if (override !== undefined) return override;
  return SALE_RETURN_ROLES.includes(role);
}

export class SaleReturnLedger {
  private readonly sales = new Map<string, SaleRecord>();
  private readonly products = new Map<string, ProductStock>();
  private readonly customers = new Map<string, CustomerBalance>();
  private readonly returns: StoredReturn[] = [];
  private readonly audits: SaleReturnAuditEntry[] = [];
  private readonly credits: CreditLedgerEntry[] = [];
  private readonly tails = new Map<string, Promise<void>>();
  private sequence = 0;

  addSale(sale: SaleRecord): void {
    if (this.sales.has(sale.id)) throw new SaleReturnError("invalid", "Vente déjà enregistrée");
    quoteSaleReturn(sale, new Map(), sale.lines.map((line) => ({ saleItemId: line.id, quantity: line.quantity, restock: false })));
    this.sales.set(sale.id, sale);
  }

  addProduct(product: ProductStock): void {
    this.products.set(product.id, { ...product });
  }

  addCustomer(customer: CustomerBalance): void {
    assertMinor(customer.totalCredit, "Montant historique non entier");
    this.customers.set(customer.id, { ...customer });
  }

  /** Sale rows visible to one organization. A second organization gets nothing. */
  visibleSale(organizationId: string, saleId: string): SaleRecord | null {
    const sale = this.sales.get(saleId);
    return sale && sale.organizationId === organizationId ? sale : null;
  }

  visibleSales(organizationId: string): SaleRecord[] {
    return [...this.sales.values()].filter((sale) => sale.organizationId === organizationId);
  }

  stockOf(productId: string): number {
    const product = this.products.get(productId);
    if (!product) throw new SaleReturnError("invalid", "Produit introuvable");
    return product.stock;
  }

  creditOf(customerId: string): number {
    const customer = this.customers.get(customerId);
    if (!customer) throw new SaleReturnError("invalid", "Client introuvable");
    return customer.totalCredit;
  }

  auditLog(): readonly SaleReturnAuditEntry[] {
    return this.audits;
  }

  creditLedger(): readonly CreditLedgerEntry[] {
    return this.credits;
  }

  returnCount(organizationId?: string): number {
    return this.returns.filter((row) => organizationId === undefined || row.organizationId === organizationId).length;
  }

  cashRefundMinor(organizationId: string): number {
    return this.returns
      .filter((row) => row.organizationId === organizationId && row.settlement === "cash")
      .reduce((sum, row) => sum + row.totalMinor, 0);
  }

  expectedCash(organizationId: string, openingMinor: number, cashSalesMinor: number, cashExpensesMinor: number): number {
    for (const amount of [openingMinor, cashSalesMinor, cashExpensesMinor]) assertMinor(amount, "Montant de caisse non entier");
    const expected = openingMinor + cashSalesMinor - cashExpensesMinor - this.cashRefundMinor(organizationId);
    if (!Number.isSafeInteger(expected)) throw new SaleReturnError("invalid", "Montant de caisse non entier");
    return expected;
  }

  post(input: PostSaleReturnInput): Promise<RefundReceipt> {
    const sale = this.sales.get(input.saleId);
    const key = `${input.organizationId}:${sale && sale.organizationId === input.organizationId ? input.saleId : "missing"}`;
    return this.lock(key, () => this.apply(input));
  }

  private lock<T>(key: string, fn: () => T): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    this.tails.set(key, run.then(() => undefined, () => undefined));
    return run;
  }

  private returnedQuantities(saleId: string): Map<string, number> {
    const quantities = new Map<string, number>();
    for (const row of this.returns) {
      if (row.saleId !== saleId) continue;
      for (const line of row.lines) quantities.set(line.saleItemId, (quantities.get(line.saleItemId) ?? 0) + line.quantity);
    }
    return quantities;
  }

  private apply(input: PostSaleReturnInput): RefundReceipt {
    const sale = this.visibleSale(input.organizationId, input.saleId);
    if (!sale) throw new SaleReturnError("not_found", "Vente introuvable");
    if (!input.actorId || !input.clientRequestId) throw new SaleReturnError("invalid", "Demande de retour invalide");
    if (!mayReturn(input.role, input.permissionOverride)) {
      throw new SaleReturnError("forbidden", `Permission ${SALE_RETURN_PERMISSION} requise`);
    }
    const fingerprint = returnRequestFingerprint(input.saleId, input.lines);
    const existing = this.returns.find((row) => row.organizationId === input.organizationId && row.clientRequestId === input.clientRequestId);
    if (existing) {
      if (existing.fingerprint === fingerprint) return existing.receipt;
      throw new SaleReturnError("conflict", "Conflit de rejeu de retour");
    }
    const quote = quoteSaleReturn(sale, this.returnedQuantities(sale.id), input.lines);
    if (quote.settlement === "customer_credit") {
      if (!sale.customerId) throw new SaleReturnError("invalid", "Client requis pour un remboursement de crédit");
      const customer = this.customers.get(sale.customerId);
      if (!customer || customer.organizationId !== sale.organizationId || customer.totalCredit < quote.totalMinor) {
        throw new SaleReturnError("credit", "Crédit client insuffisant pour ce remboursement");
      }
    }
    for (const line of quote.lines) {
      if (!line.restock) continue;
      const product = line.productId ? this.products.get(line.productId) : undefined;
      if (!product || product.organizationId !== sale.organizationId || product.storeId !== sale.storeId) {
        throw new SaleReturnError("invalid", "Produit hors magasin pour réintégration");
      }
    }
    for (const line of quote.lines) {
      if (!line.restock || !line.productId) continue;
      this.products.get(line.productId)!.stock += line.quantity;
    }
    if (quote.settlement === "customer_credit" && quote.totalMinor > 0 && sale.customerId) {
      this.customers.get(sale.customerId)!.totalCredit -= quote.totalMinor;
      this.credits.push({
        organizationId: sale.organizationId,
        customerId: sale.customerId,
        saleId: sale.id,
        amount: quote.totalMinor,
        type: "refund",
      });
    }
    this.sequence += 1;
    const returnId = `return-${this.sequence}`;
    const receipt: RefundReceipt = {
      kind: "refund",
      returnId,
      returnNumber: `RMB-${String(this.sequence).padStart(6, "0")}`,
      saleId: sale.id,
      saleNumber: sale.saleNumber,
      organizationId: sale.organizationId,
      settlement: quote.settlement,
      paymentMethod: sale.paymentMethod,
      totalMinor: quote.totalMinor,
      lines: quote.lines.map((line) => ({
        saleItemId: line.saleItemId,
        productName: line.productName,
        quantity: line.quantity,
        refundMinor: line.refundMinor,
        restock: line.restock,
      })),
      createdAt: input.now ?? "2026-12-11T22:00:00.000Z",
    };
    this.returns.push({
      organizationId: sale.organizationId,
      saleId: sale.id,
      clientRequestId: input.clientRequestId,
      fingerprint,
      settlement: quote.settlement,
      totalMinor: quote.totalMinor,
      lines: receipt.lines,
      receipt,
    });
    this.audits.push({
      action: "sale.return",
      actorId: input.actorId,
      organizationId: sale.organizationId,
      saleId: sale.id,
      returnNumber: receipt.returnNumber,
      totalMinor: quote.totalMinor,
      settlement: quote.settlement,
    });
    return receipt;
  }
}
