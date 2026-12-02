export function formatMoney(
  amountMinor: number,
  options: { currency: string; locale: string; maximumFractionDigits?: number },
): string {
  try {
    return new Intl.NumberFormat(options.locale, {
      style: "currency",
      currency: options.currency,
      currencyDisplay: "code",
      maximumFractionDigits: options.maximumFractionDigits ?? 0,
    })
      .format(amountMinor / 100)
      .replaceAll("\u00a0", " ");
  } catch {
    return `${options.currency} ${(amountMinor / 100).toLocaleString(options.locale, {
      maximumFractionDigits: options.maximumFractionDigits ?? 0,
    })}`;
  }
}
