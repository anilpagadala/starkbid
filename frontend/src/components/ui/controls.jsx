import { forwardRef } from "react";
import PropTypes from "prop-types";
import { cn } from "@/lib/utils";

import { buttonClass } from "./buttonStyles";

export const Button = forwardRef(function Button({ variant, className, type = "button", ...props }, ref) {
  return <button ref={ref} type={type} className={buttonClass(variant, className)} {...props} />;
});
Button.propTypes = { variant: PropTypes.string, className: PropTypes.string, type: PropTypes.string };

const field = "min-w-0 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground";
export const Input = forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(field, "h-10", className)} {...props} />;
});
Input.propTypes = { className: PropTypes.string };

export const Textarea = forwardRef(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(field, className)} {...props} />;
});
Textarea.propTypes = { className: PropTypes.string };

export const Select = forwardRef(function Select({ className, ...props }, ref) {
  return <select ref={ref} className={cn(field, "h-10 pr-8", className)} {...props} />;
});
Select.propTypes = { className: PropTypes.string };

export function Badge({ tone = "neutral", children }) {
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
    {
      neutral: "bg-secondary text-secondary-foreground",
      live: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
      soon: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
      danger: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
    }[tone])}>{children}</span>;
}
Badge.propTypes = { tone: PropTypes.string, children: PropTypes.node };

export function Skeleton({ className }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-lg bg-muted motion-reduce:animate-none", className)} />;
}
Skeleton.propTypes = { className: PropTypes.string };

export function Table({ children, "aria-label": label, ...props }) {
  return <div tabIndex={label ? 0 : undefined} role={label ? "region" : undefined} aria-label={label ? `${label} table area` : undefined} className="max-w-full overflow-x-auto rounded-xl border bg-card">
    <table aria-label={label} className="w-full whitespace-nowrap text-left text-sm [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3 [&_thead]:bg-secondary [&_tbody_tr]:border-t" {...props}>{children}</table>
  </div>;
}
Table.propTypes = { children: PropTypes.node, "aria-label": PropTypes.string };
