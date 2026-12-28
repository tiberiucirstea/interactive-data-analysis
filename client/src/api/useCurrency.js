import { useServerData } from "./useServerData.js";

const RON = { currency: "RON", rate: 1 };

// All amounts come from the server in RON. "money" says in which currency to show them and the rate
// to multiply them by. It stays RON until a good rate arrives, so a wrong amount is never shown.
export function useCurrency(chosen) {
  const wantsEuro = chosen === "EUR";
  const { loading, answer, error, retry } = useServerData(wantsEuro ? "/api/exchange-rates/latest" : null);
  if (!wantsEuro) return { chosen: "RON", money: RON };
  const money = answer ? { currency: "EUR", rate: answer.data.rate, date: answer.data.date } : RON;
  return { chosen, money, loading, error, retry };
}
