import * as DialogPrimitive from "@radix-ui/react-dialog";
import { m, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import PropTypes from "prop-types";
import { cn } from "@/lib/utils";
import { Button } from "./controls";

export function Dialog({ open, onOpenChange, trigger, title, description, children, side = false, wide = false, restoreFocus }) {
  const reduce = useReducedMotion();
  return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    {trigger && <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>}
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/55" />
      <DialogPrimitive.Content asChild onCloseAutoFocus={restoreFocus ? (event) => {
        event.preventDefault();
        restoreFocus.current?.focus();
      } : undefined}>
        <m.section initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduce ? 0 : .18 }} className={cn(
            "fixed z-[51] max-h-[calc(100dvh-2rem)] overflow-y-auto border bg-popover p-5 text-popover-foreground shadow-xl",
            side ? "inset-y-0 right-0 w-[min(100%,24rem)] max-h-[100dvh] rounded-none" :
              "inset-x-0 top-[8vh] mx-auto w-[calc(100%-2rem)] rounded-xl",
            !side && (wide ? "max-w-3xl" : "max-w-lg"),
          )}>
          <div className="mb-4 pr-9">
            <DialogPrimitive.Title className="text-xl font-bold">{title}</DialogPrimitive.Title>
            {description ? <DialogPrimitive.Description className="mt-1 muted-copy">{description}</DialogPrimitive.Description> :
              <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
          </div>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" className="absolute right-2 top-2 px-2" aria-label="Close dialog"><X size={19} /></Button>
          </DialogPrimitive.Close>
          {children}
        </m.section>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}
Dialog.propTypes = {
  open: PropTypes.bool, onOpenChange: PropTypes.func, trigger: PropTypes.node, title: PropTypes.string.isRequired,
  description: PropTypes.string, children: PropTypes.node, side: PropTypes.bool, wide: PropTypes.bool, restoreFocus: PropTypes.shape({ current: PropTypes.object }),
};

export function Sheet(props) {
  return <Dialog side {...props} />;
}
