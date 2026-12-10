import { z } from "zod";
import { normalizedPhone } from "./phone";

export const phoneSchema = z.string().transform((input, context) => {
  const valid = normalizedPhone(input);
  if (valid) return valid;
  context.addIssue({ code: "custom", message: "Enter a valid number for the selected country, or paste a complete international number." });
  return z.NEVER;
});

const text = (min, max, message) => z.string().trim().min(min, message).max(max);
export const emailSchema = z.string().trim().max(254).pipe(z.email("Enter a valid email address."));
const bytes = (value) => new TextEncoder().encode(value).length;
export const currentPassword = z.string().min(1, "Enter your password.").refine((value) => bytes(value) <= 72, "Use at most 72 UTF-8 bytes.");
export const password = z.string().min(8, "Use at least 8 characters.").refine((value) => bytes(value) <= 72, "Use at most 72 UTF-8 bytes.");
export const profileFields = {
  userName: text(3, 40, "Enter a name with at least 3 characters."),
  phone: phoneSchema,
  address: text(1, 500, "Enter your address."),
};
export const payoutFields = {
  bankAccountName: text(1, 120, "Enter the bank account holder name."),
  bankAccountNumber: z.string().trim().regex(/^\d{1,64}$/, "Enter a numeric bank account number."),
  bankName: text(1, 100, "Enter the bank name."),
  easypaisaAccountNumber: z.string().trim().regex(/^\d{1,15}$/, "Enter a numeric Easypaisa account number."),
  paypalEmail: emailSchema,
};
export const matchesPassword = ({ password, confirmation }) => password === confirmation;
export const confirmIssue = { message: "Passwords must match.", path: ["confirmation"] };
export const singleImage = z.custom((files) => files?.length === 1 &&
  ["image/png", "image/jpeg", "image/webp"].includes(files[0].type) && files[0].size > 0,
"Select one PNG, JPEG, or WebP image.");
export const loginSchema = z.object({ email: emailSchema, password: currentPassword });
const registration = {
  ...profileFields, email: emailSchema, password, confirmation: z.string(), profileImage: z.union([z.custom((files) => files?.length === 0), singleImage]).optional(),
};
export const registrationSchema = z.discriminatedUnion("role", [
  z.object({ ...registration, role: z.literal("Bidder") }),
  z.object({ ...registration, ...payoutFields, role: z.literal("Auctioneer") }),
]).refine(matchesPassword, confirmIssue);
