const amountFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat("en-US");
const shortFormat = new Intl.NumberFormat("en-US", { notation: "compact" });

export const formatAmount = (value) => amountFormat.format(value);
export const formatCount = (value) => countFormat.format(value);
// Short numbers for the chart axis, for example 2M.
export const formatShort = (value) => shortFormat.format(value);
