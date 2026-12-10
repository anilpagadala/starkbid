import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js/max";

const names = new Intl.DisplayNames(["en"], { type: "region" });
const flag = (iso) => [...iso].map((letter) => String.fromCodePoint(127397 + letter.charCodeAt(0))).join("");
export const phoneCountries = getCountries().map((country) => ({
  country, name: names.of(country), code: "+" + getCountryCallingCode(country), flag: flag(country),
})).sort((a, b) => a.name.localeCompare(b.name));

export function parseInternational(value) {
  return value?.trim().startsWith("+") ? parsePhoneNumberFromString(value.trim(), { extract: false }) : undefined;
}

export function normalizedPhone(value) {
  const parsed = parseInternational(value);
  return parsed?.isValid() && !parsed.ext ? parsed.number : null;
}
