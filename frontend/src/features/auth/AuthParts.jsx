import { useWatch } from "react-hook-form";
import PropTypes from "prop-types";
import { FormField } from "@/components/common/FormFields";

export function PayoutFields() {
  return <div className="grid min-w-0 gap-3 sm:grid-cols-2">
    <FormField name="bankName" label="Bank name" />
    <FormField name="bankAccountName" label="Account holder" />
    <FormField name="bankAccountNumber" label="Bank account number" inputMode="numeric" />
    <FormField name="easypaisaAccountNumber" label="Easypaisa account number" inputMode="numeric" />
    <FormField name="paypalEmail" label="PayPal email" type="email" />
  </div>;
}

export function RegistrationPayout() {
  const role = useWatch({ name: "role" });
  if (role !== "Auctioneer") return null;
  return <fieldset className="space-y-3 rounded-xl border p-4"><legend className="px-1 font-semibold">Auctioneer payment details</legend>
    <PayoutFields />
  </fieldset>;
}

export function AuthHeading({ title, description }) {
  return <header className="page-intro">
    <h1 className="display-title">{title}</h1><p className="muted-copy">{description}</p>
  </header>;
}
AuthHeading.propTypes = { title: PropTypes.string.isRequired, description: PropTypes.string.isRequired };
