import { Link } from "react-router-dom";
import PropTypes from "prop-types";
import { Search } from "lucide-react";
import { Reveal, State } from "@/components/common/States";
import { Button, Input, Select, Skeleton } from "@/components/ui/controls";

export function AccountHeading({ title, description, children }) {
  return <header className="flex flex-wrap items-end justify-between gap-3">
    <div className="min-w-0 space-y-2"><h1 className="display-title">{title}</h1>{description && <p className="muted-copy">{description}</p>}</div>
    {children}
  </header>;
}
AccountHeading.propTypes = { title: PropTypes.string.isRequired, description: PropTypes.string, children: PropTypes.node };

export function MetricGrid({ metrics }) {
  return <dl className="grid grid-cols-2 gap-3 xl:grid-cols-3">
    {metrics.map(({ title, value, detail }) => <Reveal className="editorial-card min-w-0 p-3 sm:p-5" key={title}>
      <dt className="text-sm font-semibold text-muted-foreground">{title}</dt>
      <dd className="mt-1 break-words text-lg font-extrabold tabular-nums text-primary sm:text-2xl">{value}</dd>
      {detail && <dd className="mt-2 muted-copy">{detail}</dd>}
    </Reveal>)}
  </dl>;
}
MetricGrid.propTypes = { metrics: PropTypes.arrayOf(PropTypes.shape({ title: PropTypes.string, value: PropTypes.node, detail: PropTypes.string })).isRequired };

export function QueryState({ query, label, children }) {
  if (query.isPending) return <div className="space-y-2" role="status" aria-label={`Loading ${label}`}>
    <Skeleton className="h-12" /><Skeleton className="h-32" />
  </div>;
  if (query.isError && !query.data) return <State compact kind="error" title={`Could not load ${label}`} retry={query.refetch} />;
  return children(query.data);
}
QueryState.propTypes = { query: PropTypes.object.isRequired, label: PropTypes.string.isRequired, children: PropTypes.func.isRequired };

export function PageControls({ page, setPage }) {
  if (!page || (page.number === 1 && !page.hasNext)) return null;
  return <nav aria-label="Result pages" className="flex flex-wrap items-center justify-between gap-2">
    <Button variant="outline" disabled={page.number <= 1} onClick={() => setPage(page.number - 1)}>Previous</Button>
    <span className="muted-copy" aria-live="polite">Page {page.number}</span>
    <Button variant="outline" disabled={!page.hasNext || page.number >= 100} onClick={() => setPage(page.number + 1)}>Next</Button>
  </nav>;
}
PageControls.propTypes = { page: PropTypes.object, setPage: PropTypes.func.isRequired };

export function FilterControls({ filters, update, statuses, search = false, label = "Search lots" }) {
  return <div className="editorial-card grid gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(9rem,15rem)]">
    {search && <form className="flex min-w-0 items-center gap-2" role="search" aria-label={label} onSubmit={(event) => {
      event.preventDefault();
      update({ q: new FormData(event.currentTarget).get("q") });
    }}>
      <Input key={filters.q ?? ""} name="q" aria-label={label} placeholder={label} defaultValue={filters.q} maxLength={80} />
      <Button type="submit" variant="outline"><Search size={16} aria-hidden="true" /> Search</Button>
    </form>}
    <Select value={filters.status ?? ""} aria-label="Status filter" onChange={(event) => update({ status: event.target.value })}>
      <option value="">All statuses</option>{Object.entries(statuses).map(([status, text]) => <option key={status} value={status}>{text}</option>)}
    </Select>
  </div>;
}
FilterControls.propTypes = { filters: PropTypes.object.isRequired, update: PropTypes.func.isRequired,
  statuses: PropTypes.object.isRequired, search: PropTypes.bool, label: PropTypes.string };

export function LotLink({ id, title, managed = false }) {
  return id && title ? <Link className="text-link whitespace-normal" to={managed ? `/auction/details/${id}` : `/auction/item/${id}`}>{title}</Link> : "Unavailable lot";
}
LotLink.propTypes = { id: PropTypes.string, title: PropTypes.string, managed: PropTypes.bool };
