import { useId, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Search, SlidersHorizontal } from "lucide-react";
import PropTypes from "prop-types";
import { Button, Input, Select } from "@/components/ui/controls";
import { Sheet } from "@/components/ui/dialog";
import { CardSkeletons, State } from "@/components/common/States";
import { AuctionCard } from "@/features/market/AuctionCard";
import { discoveryOptions } from "@/features/market/marketApi";
import { minorUnits } from "@/features/market/presentation";

const categories = ["Electronics", "Furniture", "Art & Antiques", "Jewelry & Watches", "Automobiles",
  "Real Estate", "Collectibles", "Fashion & Accessories", "Sports Memorabilia", "Books & Manuscripts"];
const statuses = { active: "Live", scheduled: "Upcoming", ended: "Ended", settled: "Settled", cancelled: "Cancelled" };
const sorts = { recent: "Newest first", ending: "Ending soon", "price-asc": "Price low to high", "price-desc": "Price high to low" };

function readFilters(params) {
  const status = params.get("status");
  const sort = params.get("sort");
  const minPrice = params.get("minPrice") || undefined;
  const maxPrice = params.get("maxPrice") || undefined;
  const min = minorUnits(minPrice);
  const max = minorUnits(maxPrice);
  const validRange = !min || !max || min <= max;
  return {
    page: Math.max(1, Math.min(100, Number.parseInt(params.get("page"), 10) || 1)),
    limit: 12,
    q: params.get("q")?.trim().slice(0, 80) || undefined,
    category: params.get("category")?.trim().slice(0, 100) || undefined,
    status: Object.hasOwn(statuses, status) ? status : undefined,
    sort: Object.hasOwn(sorts, sort) ? sort : "recent",
    minPrice: validRange && min ? minPrice : undefined,
    maxPrice: validRange && max ? maxPrice : undefined,
  };
}

function Filters({ values, apply, clear }) {
  const field = useId();
  const [priceError, setPriceError] = useState("");
  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const min = minorUnits(data.minPrice);
    const max = minorUnits(data.maxPrice);
    if ((data.minPrice && !min) || (data.maxPrice && !max) || (min && max && min > max)) {
      setPriceError("Enter a valid price range in rupees with up to two decimal places.");
      return;
    }
    setPriceError("");
    apply(data);
  }
  return <form onSubmit={submit} className="grid gap-4">
    <label className="grid gap-1.5 text-sm font-semibold">Category
      <Select name="category" defaultValue={values.category || ""}>
        <option value="">All categories</option>
        {[...new Set([...categories, values.category].filter(Boolean))].map((category) => <option key={category}>{category}</option>)}
      </Select>
    </label>
    <label className="grid gap-1.5 text-sm font-semibold">Auction status
      <Select name="status" defaultValue={values.status || ""}>
        <option value="">All statuses</option>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select>
    </label>
    <fieldset className="grid grid-cols-2 gap-2">
      <legend className="mb-1.5 text-sm font-semibold">Price range (₹)</legend>
      <label className="grid gap-1 text-sm">Min <Input name="minPrice" defaultValue={values.minPrice} inputMode="decimal" maxLength={20} aria-describedby={priceError ? field : undefined} /></label>
      <label className="grid gap-1 text-sm">Max <Input name="maxPrice" defaultValue={values.maxPrice} inputMode="decimal" maxLength={20} aria-describedby={priceError ? field : undefined} /></label>
      {priceError && <p className="col-span-2 text-sm text-destructive" id={field} role="alert">{priceError}</p>}
    </fieldset>
    <Button type="submit">Apply filters</Button>
    <Button variant="ghost" onClick={() => { setPriceError(""); clear(); }}>Clear filters</Button>
  </form>;
}
Filters.propTypes = { values: PropTypes.object.isRequired, apply: PropTypes.func.isRequired, clear: PropTypes.func.isRequired };

export default function Auctions() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const filters = readFilters(params);
  const query = useQuery({ ...discoveryOptions(filters), placeholderData: keepPreviousData });
  function update(updateValues, page = 1) {
    const values = { ...filters, ...updateValues };
    setParams(Object.fromEntries(Object.entries({ q: values.q?.trim(), category: values.category, status: values.status,
      sort: values.sort !== "recent" ? values.sort : undefined, minPrice: values.minPrice, maxPrice: values.maxPrice,
      page: page === 1 ? undefined : page }).filter(([, value]) => value)));
  }
  const clear = () => { setParams({}); setOpen(false); };
  const apply = (values) => { update(values); setOpen(false); };
  const filterKey = JSON.stringify([filters.category, filters.status, filters.minPrice, filters.maxPrice]);
  const items = query.data?.items ?? [];
  return <div className="shell section-space">
    <header className="page-intro"><h1 className="display-title">Explore auctions</h1><p className="muted-copy">Find live, upcoming and past lots across the marketplace.</p></header>
    <div className="mb-6 flex flex-wrap items-end gap-3">
      <form className="flex min-w-0 flex-1 basis-full gap-2 sm:basis-auto" onSubmit={(event) => {
        event.preventDefault();
        update({ q: new FormData(event.currentTarget).get("q") });
      }}>
        <Input key={filters.q || ""} name="q" aria-label="Search auctions" placeholder="Search auctions" maxLength={80} defaultValue={filters.q} />
        <Button type="submit" aria-label="Submit search"><Search size={18} /></Button>
      </form>
      <label className="min-w-0 grow basis-32 text-sm font-semibold sm:grow-0">Sort by
        <Select className="mt-1" value={filters.sort} onChange={(event) => update({ sort: event.target.value })}>
          {Object.entries(sorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </label>
      <div className="lg:hidden">
        <Sheet title="Filter auctions" open={open} onOpenChange={setOpen} trigger={<Button variant="outline"><SlidersHorizontal size={16} /> Filters</Button>}>
          <Filters key={filterKey} values={filters} apply={apply} clear={clear} />
        </Sheet>
      </div>
    </div>
    <div role="group" aria-label="Quick auction status filters" className="mb-5 flex flex-wrap gap-2">
      {[[undefined, "All"], ...Object.entries(statuses)].map(([status, label]) => <Button key={label}
        variant={filters.status === status ? "primary" : "outline"} aria-pressed={filters.status === status}
        onClick={() => update({ status })}>{label}</Button>)}
    </div>
    <div className="grid items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside aria-label="Auction filters" className="editorial-card sticky top-24 hidden p-4 lg:block">
        <h2 className="mb-4 flex items-center gap-2 font-bold"><SlidersHorizontal size={16} /> Filters</h2>
        <Filters key={filterKey} values={filters} apply={apply} clear={clear} />
      </aside>
      <section aria-label="Auction results" aria-busy={query.isFetching} className="min-w-0 space-y-5">
        {query.isPending || query.isPlaceholderData ? <CardSkeletons count={6} /> :
          query.isError ? <State kind="error" title="Could not load auctions" retry={query.refetch} /> :
            items.length ? <div className="grid min-w-0 gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((auction) => <AuctionCard key={auction._id} auction={auction} />)}
            </div> : <State title="No auctions match your search" text="Change your search or filters to see more lots.">
              <Button variant="outline" onClick={clear}>Clear filters</Button>
            </State>}
        {(filters.page > 1 || query.data?.page?.hasNext) && <nav aria-label="Auction result pages" className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" disabled={filters.page === 1 || query.isPlaceholderData} onClick={() => update({}, filters.page - 1)}>Previous</Button>
          <span className="muted-copy" aria-live="polite">Page {filters.page}</span>
          <Button variant="outline" disabled={filters.page === 100 || query.isPlaceholderData || !query.data?.page?.hasNext} onClick={() => update({}, filters.page + 1)}>Next</Button>
        </nav>}
      </section>
    </div>
  </div>;
}
