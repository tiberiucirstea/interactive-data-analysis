// The filters of the Explore page. The sales table and the chart use the same ones.
export const FILTERS = ["from", "to", "categoryId", "productId", "city"];

// Copies only the parameters with these names, so other parts of the address are not sent to the server.
export function pickParameters(params, names) {
  const picked = new URLSearchParams();
  for (const name of names) if (params.has(name)) picked.set(name, params.get(name));
  return picked;
}
