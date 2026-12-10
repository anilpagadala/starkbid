import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";

export const internationalPhone = z.string().trim().max(64).transform((input, ctx) => {
  const phone = input.startsWith("+") ? parsePhoneNumberFromString(input, { extract: false }) : undefined;
  if (phone?.isValid() && !phone.ext) return phone.number;
  ctx.addIssue({ code: "custom", message: "Enter a valid international phone number with its country code." });
  return z.NEVER;
});
