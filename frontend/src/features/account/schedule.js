import { z } from "zod";

export const date = z.string().refine((value) => Number.isFinite(Date.parse(value)), "Choose a date and time.");
export const scheduleSchema = z.object({ startTime: date, endTime: date }).superRefine(checkSchedule);
export function checkSchedule(values, ctx) {
  if (Date.parse(values.startTime) <= Date.now()) ctx.addIssue({ code: "custom", path: ["startTime"], message: "Choose a future start time." });
  if (Date.parse(values.endTime) <= Date.parse(values.startTime)) ctx.addIssue({ code: "custom", path: ["endTime"], message: "Choose an end time after the start." });
}
