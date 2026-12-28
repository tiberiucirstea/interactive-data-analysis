const amountFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat("en-US");

export const formatAmount = (value) => amountFormat.format(value);
export const formatCount = (value) => countFormat.format(value);
