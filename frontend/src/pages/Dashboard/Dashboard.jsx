import { useState } from "react";
import { Link } from "react-router-dom";
import { Bar } from "react-chartjs-2";
import { BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip } from "chart.js";
import PropTypes from "prop-types";
import { useSelector } from "react-redux";
import { Button, Input, Select, Table } from "@/components/ui/controls";
import { AccountHeading, MetricGrid, QueryState } from "@/features/account/DashboardParts";
import { inrPaise } from "@/features/account/presentation";
import { useAccountQuery } from "@/features/account/requests";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const ranges = { today: "Today", week: "Last seven days", thirty: "Last thirty days", month: "This month", year: "This year", custom: "Custom range" };
const day = (value) => value.toISOString().slice(0, 10);
function standardRange(selection, now = new Date()) {
  const end = day(now);
  const start = new Date(end + "T00:00:00Z");
  if (selection === "week") start.setUTCDate(start.getUTCDate() - 6);
  if (selection === "thirty") start.setUTCDate(start.getUTCDate() - 29);
  if (selection === "month") start.setUTCDate(1);
  if (selection === "year") start.setUTCMonth(0, 1);
  return { from: day(start), to: end };
}

function AdminChart({ title, rows, series }) {
  const dark = useSelector((state) => state.ui.theme === "dark");
  const ink = dark ? "#e4e4e7" : "#334155";
  return <section className="editorial-card min-w-0 space-y-3 p-4 sm:p-5">
    <h2 className="section-title">{title}</h2>
    <div className="relative h-56 min-w-0 sm:h-64">
      <Bar className="max-w-full" data={{ labels: rows.map(({ date }) => date),
        datasets: series.map(({ key, label, color, currency }) => ({
          label, backgroundColor: color, data: rows.map((row) => currency ? Number(row[key]) / 100 : row[key]),
        })),
      }} options={{ responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { labels: { color: ink } } },
        scales: { x: { ticks: { color: ink, maxTicksLimit: 8 }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: ink } } } }}
      role="img" aria-label={`${title}. Exact values appear in the data table below.`} />
    </div>
    <details><summary className="text-link w-fit cursor-pointer text-sm">View chart data</summary>
      <Table aria-label={`${title} data`}>
        <thead><tr><th scope="col">UTC bucket</th>{series.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.date}><th scope="row">{row.date}</th>
          {series.map(({ key, currency }) => <td key={key}>{currency ? inrPaise(row[key]) : row[key]}</td>)}
        </tr>)}</tbody>
      </Table>
    </details>
  </section>;
}
AdminChart.propTypes = { title: PropTypes.string.isRequired, rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  series: PropTypes.arrayOf(PropTypes.object).isRequired };

const registrationSeries = [{ key: "bidders", label: "Bidders", color: "#047857" }, { key: "auctioneers", label: "Auctioneers", color: "#d4a574" }];
const commissionSeries = [{ key: "assessedMinor", label: "Assessed (INR)", color: "#d4a574", currency: true },
  { key: "collectedMinor", label: "Collected (INR)", color: "#047857", currency: true }];
const activitySeries = [{ key: "created", label: "Created", color: "#047857" }, { key: "completed", label: "Completed", color: "#d4a574" },
  { key: "bids", label: "Accepted bids", color: "#64748b" }];

export default function Dashboard({ analytics = false }) {
  const [choice, setChoice] = useState("thirty");
  const [range, setRange] = useState(() => standardRange("thirty"));
  const [validation, setValidation] = useState("");
  const query = useAccountQuery("admin-overview", `/superadmin/overview?${new URLSearchParams(range)}`, (data) => data.overview);
  return <div className="space-y-5">
    <AccountHeading title={analytics ? "Marketplace analytics" : "Super Admin overview"} description="Registration, auction activity, and commission totals. Reporting dates use UTC." />
    <section className="editorial-card space-y-3 p-4" aria-label="Reporting dates">
      <label className="grid max-w-xs gap-1.5 text-sm font-semibold">Date range
        <Select value={choice} onChange={(event) => {
          const value = event.target.value;
          setChoice(value);
          setValidation("");
          if (value !== "custom") setRange(standardRange(value));
        }}>{Object.entries(ranges).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
      </label>
      {choice === "custom" && <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        const { from, to } = Object.fromEntries(new FormData(event.currentTarget));
        const days = (Date.parse(to) - Date.parse(from)) / 86400000;
        if (!Number.isFinite(days) || days < 0 || days > 366 * 5) {
          setValidation("Choose an ordered date range of up to five years.");
          return;
        }
        setValidation("");
        setRange({ from, to });
      }}>
        <label className="grid gap-1 text-sm">From <Input name="from" type="date" defaultValue={range.from} required /></label>
        <label className="grid gap-1 text-sm">Through <Input name="to" type="date" defaultValue={range.to} required /></label>
        <Button type="submit">Apply dates</Button>
        {validation && <p role="alert" className="basis-full text-sm text-destructive">{validation}</p>}
      </form>}
      <p className="muted-copy" aria-live="polite">{range.from} through {range.to} (UTC)</p>
    </section>
    <QueryState query={query} label="marketplace metrics">{({ metrics, buckets }) => <>
      <MetricGrid metrics={[
        { title: "Registered accounts", value: metrics.registrations }, { title: "Bidder registrations", value: metrics.bidders },
        { title: "Auctioneer registrations", value: metrics.auctioneers }, { title: "Auctions created", value: metrics.auctionsCreated },
        { title: "Active now", value: metrics.active, detail: "Runs created in this date range" },
        { title: "Completed runs", value: metrics.completed }, { title: "Accepted bids", value: metrics.committedBids },
        { title: "Pending proofs", value: metrics.pendingProofs, detail: "Current queue across all dates" },
        { title: "Commission assessed", value: inrPaise(metrics.assessedMinor) },
        { title: "Commission collected", value: inrPaise(metrics.collectedMinor) },
        { title: "Outstanding commission", value: inrPaise(metrics.outstandingMinor), detail: "Current canonical balance across all dates" },
        { title: "Auction sale value", value: inrPaise(metrics.saleMinor), detail: "Recorded winning prices" },
      ]} />
      {metrics.legacyBalanceAccounts > 0 && <p className="editorial-card p-3 muted-copy">Legacy balances require separate reconciliation.</p>}
      <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-2">
        <AdminChart title="Bidder & auctioneer registrations" rows={buckets} series={registrationSeries} />
        <AdminChart title="Commission trends" rows={buckets} series={commissionSeries} />
        <AdminChart title="Auction activity" rows={buckets} series={activitySeries} />
      </div>
    </>}</QueryState>
    <div className="flex flex-wrap gap-4"><Link className="text-link" to="/dashboard/auctions">Auction management</Link>
      <Link className="text-link" to="/dashboard/proofs">Commission proof review</Link></div>
  </div>;
}
Dashboard.propTypes = { analytics: PropTypes.bool };
