import type { ReactNode } from "react";
import { X } from "lucide-react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogBackdrop,
  DialogClose,
} from "@ui-sdk/react/dialog";
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogBackdrop className="shade" />
      <DialogContent className="dialog">
        <div className="row">
          <DialogTitle>{title}</DialogTitle>
          <DialogClose className="circle ml-auto" aria-label="Close">
            <X />
          </DialogClose>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}
