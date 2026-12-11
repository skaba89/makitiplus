/** Single-currency minor-unit preview; not an authoritative sales price. */
export function wholesaleBreakdown(packages: number, unitsPerPackage: number, packagePriceMinor: number) {
  if (![packages,unitsPerPackage,packagePriceMinor].every(Number.isSafeInteger) ||
      packages <= 0 || unitsPerPackage <= 0 || packagePriceMinor < 0)
    throw new RangeError("Invalid wholesale inputs");
  const units = packages * unitsPerPackage;
  const totalMinor = packages * packagePriceMinor;
  if (!Number.isSafeInteger(units) || !Number.isSafeInteger(totalMinor))
    throw new RangeError("Wholesale overflow");
  return { units, totalMinor, unitPriceMinor: packagePriceMinor / unitsPerPackage };
}
