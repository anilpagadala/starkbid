import { useEffect, useId, useState } from "react";
import { Eye, EyeOff, ImagePlus } from "lucide-react";
import PropTypes from "prop-types";
import { useFormContext, useWatch } from "react-hook-form";
import { Button, Input, Select, Textarea } from "@/components/ui/controls";
import { apiErrorMessage } from "@/lib/api";

export function FormField({ name, label, type = "text", options, help, autoComplete, maxLength, inputMode }) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const { register, formState: { errors } } = useFormContext();
  const error = errors[name]?.message;
  const attrs = { id, "aria-invalid": Boolean(error), "aria-describedby": error ? `${id}-error` : help ? `${id}-help` : undefined,
    maxLength, autoComplete, inputMode, ...register(name) };
  return <div className="min-w-0 space-y-1.5">
    <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
    {options ? <Select {...attrs}><option value="">Select {label.toLowerCase()}</option>
      {options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
    </Select> : type === "textarea" ? <Textarea {...attrs} rows={4} /> :
      type === "password" ? <div className="relative">
        <Input {...attrs} type={revealed ? "text" : "password"} className="pr-11" />
        <Button variant="ghost" className="absolute inset-y-0 right-0 px-3" aria-label={`${revealed ? "Hide" : "Show"} ${label.toLowerCase()}`}
          aria-pressed={revealed} onClick={() => setRevealed(!revealed)}>{revealed ? <EyeOff size={17} /> : <Eye size={17} />}</Button>
      </div> : <Input {...attrs} type={type} />}
    {help && <p id={`${id}-help`} className="muted-copy">{help}</p>}
    {error && <p id={`${id}-error`} className="text-sm text-destructive" role="alert">{error}</p>}
  </div>;
}
FormField.propTypes = { name: PropTypes.string.isRequired, label: PropTypes.string.isRequired, type: PropTypes.string,
  options: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.string)), help: PropTypes.string,
  autoComplete: PropTypes.string, maxLength: PropTypes.number, inputMode: PropTypes.string };

export function ImageField({ name, label }) {
  const id = useId();
  const { register, formState: { errors } } = useFormContext();
  const files = useWatch({ name });
  const file = files?.[0];
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type) || !URL.createObjectURL) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const error = errors[name]?.message;
  return <div className="min-w-0 space-y-2">
    <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
    <div className="grid min-w-0 gap-2 rounded-lg border border-dashed p-3">
      {preview ? <img className="max-h-44 w-full rounded-md object-contain" src={preview} alt={`${label} preview`} /> :
        <ImagePlus className="text-primary" size={24} aria-hidden="true" />}
      <Input id={id} type="file" accept="image/jpeg,image/png,image/webp" aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : `${id}-hint`} {...register(name)}
        className="h-auto file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:p-1.5" />
      <p id={`${id}-hint`} className="muted-copy">Use one PNG, JPEG, or WebP image.</p>
    </div>
    {error && <p id={`${id}-error`} className="text-sm text-destructive" role="alert">{error}</p>}
  </div>;
}
ImageField.propTypes = { name: PropTypes.string.isRequired, label: PropTypes.string.isRequired };

export function RequestFeedback({ error, success }) {
  return <>
    {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{apiErrorMessage(error)}</p>}
    {success && <p role="status" className="rounded-lg bg-secondary p-3 text-sm text-primary">{success}</p>}
  </>;
}
RequestFeedback.propTypes = { error: PropTypes.object, success: PropTypes.string };
