import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "react-router-dom";
import { LifeBuoy, Send } from "lucide-react";
import PropTypes from "prop-types";
import emailjs from "@emailjs/browser";
import api from "@/lib/api";
import { PhoneField } from "@/features/auth/PhoneField";
import { phoneSchema } from "@/features/auth/schemas";
import { Button, Input, Select, Textarea } from "@/components/ui/controls";

const subjects = ["General inquiry", "Auction support", "Account support", "Commission question"];
const contactSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(100),
  email: z.email("Enter a valid email address.").max(254),
  phone: z.literal("").or(phoneSchema),
  subject: z.enum(subjects, { error: "Select a subject." }),
  message: z.string().trim().min(10, "Enter at least 10 characters.").max(2000),
});
const config = {
  service: import.meta.env.VITE_EMAILJS_SERVICE_ID,
  template: import.meta.env.VITE_EMAILJS_TEMPLATE_ID,
  publicKey: import.meta.env.VITE_EMAILJS_PUBLIC_KEY,
};
const mockDelivery = import.meta.env.DEV && import.meta.env.VITE_LOCAL_CONTACT === "true";
const configured = mockDelivery || Boolean(config.service && config.template && config.publicKey);

function Field({ id, label, error, children }) {
  return <div className="grid gap-1.5">
    <label className="text-sm font-semibold" htmlFor={id}>{label}</label>{children}
    {error && <p id={`${id}-error`} className="text-sm text-destructive" role="alert">{error}</p>}
  </div>;
}
Field.propTypes = { id: PropTypes.string.isRequired, label: PropTypes.string.isRequired, error: PropTypes.string, children: PropTypes.node };

export default function Contact() {
  const [result, setResult] = useState("");
  const form = useForm({
    resolver: zodResolver(contactSchema), defaultValues: { name: "", email: "", phone: "", subject: "", message: "" },
  });
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = form;
  const field = (name) => ({ id: name, "aria-invalid": Boolean(errors[name]), "aria-describedby": errors[name] ? `${name}-error` : undefined, ...register(name) });
  async function send(data) {
    if (!configured) return;
    setResult("");
    try {
      if (mockDelivery) await api.post("/dev/contact", data);
      else await emailjs.send(config.service, config.template, data, { publicKey: config.publicKey });
      reset();
      setResult("sent");
    } catch {
      setResult("failed");
    }
  }
  return <div className="shell section-space max-w-5xl">
    <header className="page-intro"><h1 className="display-title">Contact StarkBid</h1><p className="muted-copy">Get help with your account, auction, or commission.</p></header>
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <FormProvider {...form}><form className="editorial-card grid gap-4 p-5 sm:p-6" onSubmit={handleSubmit(send)} noValidate aria-label="Contact StarkBid">
        {!configured && <p className="rounded-lg bg-secondary p-3 muted-copy" role="status">Message delivery is currently unavailable.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="name" label="Full name" error={errors.name?.message}><Input {...field("name")} autoComplete="name" maxLength={100} /></Field>
          <Field id="email" label="Email" error={errors.email?.message}><Input {...field("email")} type="email" autoComplete="email" maxLength={254} /></Field>
        </div>
        <PhoneField label="Phone (optional)" optional />
        <Field id="subject" label="Subject" error={errors.subject?.message}><Select {...field("subject")}><option value="">Select a subject</option>{subjects.map((subject) => <option key={subject}>{subject}</option>)}</Select></Field>
        <Field id="message" label="Message" error={errors.message?.message}><Textarea {...field("message")} rows={6} maxLength={2000} /></Field>
        <Button type="submit" disabled={!configured || isSubmitting} className="justify-self-start"><Send size={16} /> {isSubmitting ? "Sending…" : "Send message"}</Button>
        {result === "sent" && <p role="status" className="text-sm font-semibold text-primary">{mockDelivery ? "Message saved to the local outbox." : "Your message was sent."}</p>}
        {result === "failed" && <p role="alert" className="text-sm text-destructive">We could not send your message. Try again.</p>}
      </form></FormProvider>
      <aside className="editorial-card space-y-3 p-5"><LifeBuoy className="text-primary" size={22} aria-hidden="true" />
        <h2 className="text-lg font-bold">Need help with an auction?</h2>
        <p className="muted-copy">Read how bidding and settlement work before submitting your question.</p>
        <Link to="/how-it-works-info" className="text-link text-sm">How StarkBid works</Link>
      </aside>
    </div>
  </div>;
}
