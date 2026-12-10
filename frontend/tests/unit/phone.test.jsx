import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import PropTypes from "prop-types";
import { z } from "zod";
import { PhoneField } from "@/features/auth/PhoneField";
import { phoneSchema } from "@/features/auth/schemas";

function Form({ submit }) {
  const form = useForm({ defaultValues: { phone: "" }, resolver: zodResolver(z.object({ phone: phoneSchema })) });
  return <FormProvider {...form}><form onSubmit={form.handleSubmit(submit)}>
    <PhoneField defaultCountry="IN" /><button type="submit">Save</button>
  </form></FormProvider>;
}
Form.propTypes = { submit: PropTypes.func.isRequired };

it("rejects an incomplete national number and normalizes a pasted international one", async () => {
  const submit = vi.fn();
  const user = userEvent.setup();
  render(<Form submit={submit} />);
  const field = screen.getByRole("textbox", { name: "Phone" });
  const button = screen.getByRole("button", { name: "Save" });
  await user.type(field, "123");
  await user.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid number");
  expect(submit).not.toHaveBeenCalled();
  await user.clear(field);
  await user.click(field);
  await user.paste("+1 (202) 555-0123");
  expect(field).toHaveValue("2025550123");
  expect(screen.getByRole("button", { name: "Phone country: United States +1" })).toBeVisible();
  await user.click(button);
  expect(submit).toHaveBeenCalledWith({ phone: "+12025550123" }, expect.anything());
});
