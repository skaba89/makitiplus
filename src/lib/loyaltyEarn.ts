/** Idempotent loyalty earn. Amounts are integer minor units. Keyed by sale number. */

export interface LoyaltyEarn {
  saleNumber: string;
  points: number;
  amountMinor: number;
}

export interface LoyaltyBook {
  customerId: string;
  pointsBalance: number;
  earns: LoyaltyEarn[];
}

export function emptyLoyaltyBook(customerId: string): LoyaltyBook {
  return { customerId, pointsBalance: 0, earns: [] };
}

export function assertMinorUnitsPerPoint(minorUnitsPerPoint: number): void {
  if (!Number.isSafeInteger(minorUnitsPerPoint) || minorUnitsPerPoint < 1) {
    throw new RangeError("invalid_rate");
  }
}

export function pointsForAmount(amountMinor: number, minorUnitsPerPoint: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new RangeError("invalid_amount");
  assertMinorUnitsPerPoint(minorUnitsPerPoint);
  const points = Math.floor(amountMinor / minorUnitsPerPoint);
  if (!Number.isSafeInteger(points)) throw new RangeError("invalid_amount");
  return points;
}

export function earnLoyaltyPoints(
  book: LoyaltyBook,
  command: { saleNumber: string; amountMinor: number; minorUnitsPerPoint: number },
): { book: LoyaltyBook; points: number; idempotentReplay: boolean } {
  const saleNumber = command.saleNumber.trim();
  if (!saleNumber) throw new RangeError("missing_sale_number");

  const existing = book.earns.find((row) => row.saleNumber === saleNumber);
  if (existing) {
    return { book, points: existing.points, idempotentReplay: true };
  }

  const points = pointsForAmount(command.amountMinor, command.minorUnitsPerPoint);
  const pointsBalance = book.pointsBalance + points;
  if (!Number.isSafeInteger(pointsBalance)) throw new RangeError("invalid_amount");

  return {
    points,
    idempotentReplay: false,
    book: {
      ...book,
      pointsBalance,
      earns: [...book.earns, { saleNumber, points, amountMinor: command.amountMinor }],
    },
  };
}
