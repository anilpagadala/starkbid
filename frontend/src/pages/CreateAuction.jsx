import { Link, useNavigate } from "react-router-dom";
import { useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/controls";
import { FormField, ImageField, RequestFeedback } from "@/components/common/FormFields";
import { AccountHeading } from "@/features/account/DashboardParts";
import { categories, dateTime, inrPaise } from "@/features/account/presentation";
import { useAccountMutation } from "@/features/account/requests";
import { singleImage } from "@/features/auth/schemas";
import { minorUnits } from "@/features/market/presentation";
import api from "@/lib/api";

import { checkSchedule, date } from "@/features/account/schedule";

const schema = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(150),
  description: z.string().trim().min(1, "Describe the item.").max(5000),
  condition: z.enum(["New", "Used"]),
  category: z.enum(categories),
  startingBid: z.string().trim().refine(minorUnits, "Enter a positive rupee amount with up to two decimal places."),
  startTime: date, endTime: date, image: singleImage,
}).superRefine(checkSchedule);

function Summary() {
  const [title, startingBid, startTime, endTime] = useWatch({ name: ["title", "startingBid", "startTime", "endTime"] });
  return <aside className="editorial-card min-w-0 space-y-3 p-4 sm:p-6">
    <h2 className="section-title">Auction summary</h2>
    <p className="break-words font-semibold">{title || "Your listing title"}</p>
    <dl className="grid gap-2 text-sm">
      <div><dt className="muted-copy">Starting price</dt><dd>{inrPaise(minorUnits(startingBid))}</dd></div>
      <div><dt className="muted-copy">Starts (local time)</dt><dd>{dateTime(startTime)}</dd></div>
      <div><dt className="muted-copy">Ends (local time)</dt><dd>{dateTime(endTime)}</dd></div>
    </dl>
  </aside>;
}

export default function CreateAuction() {
  const [progress, setProgress] = useState(null);
  const navigate = useNavigate();
  const create = useAccountMutation((data) => api.post("/auctionitem/create", data, {
    onUploadProgress: ({ total, loaded }) => setProgress(total ? Math.round(loaded * 100 / total) : null),
  }), { auctions: true, scopes: ["seller-overview", "my-auctions"], silent: true });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { title: "", description: "", condition: "", category: "", startingBid: "", startTime: "", endTime: "" } });

  function submit({ image, startTime, endTime, ...values }) {
    setProgress(0);
    const body = new FormData();
    Object.entries({ ...values, startTime: new Date(startTime).toISOString(), endTime: new Date(endTime).toISOString() })
      .forEach(([key, value]) => body.append(key, value));
    body.append("image", image[0]);
    create.mutate(body, { onSuccess: () => navigate("/view-my-auctions") });
  }

  return <div className="space-y-5">
    <AccountHeading title="Create auction" description="Publish a single lot and set its bidding window.">
      <Link className="text-link" to="/view-my-auctions">My auctions</Link>
    </AccountHeading>
    <FormProvider {...form}>
      <form className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" onSubmit={form.handleSubmit(submit)} noValidate>
        <div className="space-y-5">
          <section className="editorial-card grid gap-3 p-4 sm:p-6">
            <h2 className="section-title">Product information</h2>
            <FormField name="title" label="Title" maxLength={150} />
            <FormField name="description" label="Description" type="textarea" maxLength={5000} />
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField name="category" label="Category" options={categories.map((option) => [option, option])} />
              <FormField name="condition" label="Condition" options={[["New", "New"], ["Used", "Used"]]} />
            </div>
            <ImageField name="image" label="Auction image" />
          </section>
          <section className="editorial-card grid gap-3 p-4 sm:p-6">
            <h2 className="section-title">Pricing & schedule</h2>
            <FormField name="startingBid" label="Starting price (INR)" inputMode="decimal" />
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <FormField name="startTime" label="Start time" type="datetime-local" />
              <FormField name="endTime" label="End time" type="datetime-local" />
            </div>
            <p className="muted-copy">Times are entered in your local time zone.</p>
            <RequestFeedback error={create.error} />
            {create.isPending && progress !== null && <progress aria-label="Image upload progress" value={progress} max={100} />}
            <Button type="submit" className="justify-self-start" disabled={create.isPending}>{create.isPending ? "Publishing…" : "Publish auction"}</Button>
          </section>
        </div>
        <Summary />
      </form>
    </FormProvider>
  </div>;
}
