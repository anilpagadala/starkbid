import { useSearchParams } from "react-router-dom";

export function useListFilters(statuses, limit = 8) {
  const [params, setParams] = useSearchParams();
  const candidate = params.get("status");
  const filters = { q: params.get("q")?.trim().slice(0, 80) || undefined,
    status: Object.hasOwn(statuses, candidate) ? candidate : undefined,
    page: Math.max(1, Math.min(100, Number.parseInt(params.get("page"), 10) || 1)),
  };
  function update(changes, page = 1) {
    const { q, status } = { ...filters, ...changes };
    setParams(Object.fromEntries(Object.entries({ q: q?.trim(), status, page: page === 1 ? undefined : page }).filter(([, value]) => value)));
  }
  return { filters, update, setPage: (page) => update({}, page),
    queryString: new URLSearchParams(Object.fromEntries(Object.entries({ ...filters, limit }).filter(([, value]) => value))).toString() };
}
