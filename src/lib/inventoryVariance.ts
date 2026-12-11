/** Read-only physical inventory preview; never changes stock. */
export function inventoryVariance(expected: number, counted: number) {
  if (![expected, counted].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647))
    throw new RangeError("Invalid inventory quantity");
  const difference = counted - expected;
  return { difference, status: difference === 0 ? "matched" : difference < 0 ? "shortage" : "surplus" };
}
