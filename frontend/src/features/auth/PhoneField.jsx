import { useId, useState } from "react";
import { useController } from "react-hook-form";
import PropTypes from "prop-types";
import { ChevronDown } from "lucide-react";
import { Button, Input } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { parseInternational, phoneCountries } from "./phone";

const flagPrefix = "../../../node_modules/flag-icons/flags/4x3/";
const flags = import.meta.glob("../../../node_modules/flag-icons/flags/4x3/*.svg", {
  eager: true, import: "default", query: "?url&no-inline",
});

function CountryFlag({ option }) {
  const src = flags[flagPrefix + option.country.toLowerCase() + ".svg"];
  return src ? <img src={src} alt="" aria-hidden="true" width={20} height={15} loading="lazy" className="shrink-0 rounded-sm" /> :
    <span aria-hidden="true">{option.flag}</span>;
}
CountryFlag.propTypes = { option: PropTypes.object.isRequired };

export function PhoneField({ name = "phone", label = "Phone", defaultCountry, optional = false }) {
  const { field, fieldState } = useController({ name });
  const id = useId();
  const [selected, setSelected] = useState(() => parseInternational(field.value)?.country ?? defaultCountry);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [legacyOnLoad] = useState(() => Boolean(field.value && !field.value.startsWith("+")));
  const current = phoneCountries.find(({ country }) => country === selected);
  const legacy = legacyOnLoad && Boolean(field.value) && !current;
  const parsed = parseInternational(field.value);
  const value = field.value ?? "";
  const prefix = current ? current.code + " " : "";
  const national = prefix && value.startsWith(prefix) ? value.slice(prefix.length) :
    parsed?.country === selected ? parsed?.nationalNumber ?? value : value;
  const query = search.trim().toLowerCase();
  const matches = phoneCountries.filter(({ name: title, code, country }) =>
    title.toLowerCase().includes(query) || code.includes(query) || country.toLowerCase() === query);

  function type(value) {
    const international = parseInternational(value);
    if (international?.isValid() && !international.ext && international.country) {
      setSelected(international.country);
      field.onChange(international.number);
      return;
    }
    field.onChange(value.trim().startsWith("+") || !current || !value.trim() ? value.trim() : current.code + " " + value);
  }

  return <div className="min-w-0 space-y-1.5">
    <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
    <div className="flex min-w-0 gap-2">
      <Dialog title="Select a phone country" open={open} onOpenChange={(value) => { setOpen(value); if (value) setSearch(""); }}
        trigger={<Button variant="outline" className="shrink-0 px-2" aria-label={current ? `Phone country: ${current.name} ${current.code}` : "Select phone country"}>
          {current && <CountryFlag option={current} />}{current?.code ?? "Code"}<ChevronDown size={14} aria-hidden="true" />
        </Button>}>
        <Input aria-label="Search countries or dialing codes" placeholder="Search country or code" value={search} onChange={(event) => setSearch(event.target.value)} />
        <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
          {matches.map((option) => <li key={option.country}>
            <Button variant="ghost" className="w-full justify-start text-left" aria-pressed={selected === option.country} onClick={() => {
              setSelected(option.country);
              const digits = national.trim().startsWith("+") ? parseInternational(national)?.nationalNumber ?? "" : national.trim();
              field.onChange(digits ? option.code + " " + digits : "");
              setOpen(false);
            }}>
              <CountryFlag option={option} /><span>{option.name}</span><span className="ml-auto">{option.code}</span>
            </Button>
          </li>)}
          {!matches.length && <li className="p-2 muted-copy">No matching countries.</li>}
        </ul>
      </Dialog>
      <Input id={id} name={field.name} ref={field.ref} value={national} onBlur={field.onBlur} onChange={(event) => type(event.target.value)}
        type="tel" autoComplete="tel-national" maxLength={64} aria-invalid={Boolean(fieldState.error)} aria-describedby={`${id}-hint${fieldState.error ? ` ${id}-error` : ""}`} />
    </div>
    <p id={`${id}-hint`} className="muted-copy">{legacy ? "Saved without a country code. Choose a country to update it or leave it unchanged." :
      optional ? "Optional. Select a country or paste an international number." : "Enter your national number or paste a number with its country code."}</p>
    {fieldState.error && <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{fieldState.error.message}</p>}
  </div>;
}
PhoneField.propTypes = { name: PropTypes.string, label: PropTypes.string, defaultCountry: PropTypes.string, optional: PropTypes.bool };
