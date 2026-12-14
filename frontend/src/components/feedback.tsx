"use client";
import * as Dialog from "@radix-ui/react-alert-dialog";
import { CircleAlert, ClipboardCheck, X } from "lucide-react";
import { ToastContainer, Slide } from "react-toastify";
import { useLabels } from "../lib";

export function Notifications() {
  const { label: l } = useLabels();
  return (
    <ToastContainer
      aria-label={l("notifications")}
      position="bottom-center"
      transition={Slide}
      autoClose={3200}
      limit={2}
      theme="colored"
      hideProgressBar
      toastClassName="ks-toast"
      closeButton={({ closeToast }) => (
        <button
          type="button"
          className="toast-dismiss"
          aria-label={l("dismiss")}
          onClick={() => closeToast()}
        >
          <X size={17} aria-hidden />
        </button>
      )}
    />
  );
}
export type Confirmation = {
  title: string;
  subject: string;
  detail?: string;
  destructive?: boolean;
  account?: boolean;
  accept: () => void;
  trigger: HTMLElement | null;
};
export function ConfirmationDialog({
  request,
  close,
}: {
  request: Confirmation | null;
  close: () => void;
}) {
  const { label: l } = useLabels();
  if (!request) return null;
  const Icon = request.destructive ? CircleAlert : ClipboardCheck;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="decision-shade" />
        <Dialog.Content
          className="decision-dialog"
          data-danger={request.destructive}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            request.trigger?.focus();
          }}
        >
          <div className="decision-heading">
            <div className="decision-icon">
              <Icon aria-hidden size={24} />
            </div>
            <Dialog.Title className="decision-title">
              {request.title}
            </Dialog.Title>
            <button
              type="button"
              className="decision-close"
              aria-label={l("dismiss")}
              onClick={close}
            >
              <X size={22} aria-hidden />
            </button>
          </div>
          <Dialog.Description asChild>
            <div className="decision-body" tabIndex={0}>
              <p>{l(request.account ? "confirmAccess" : "confirm")}</p>
              <div className="decision-summary">
                <b>{request.subject}</b>
                {request.detail && <p>{request.detail}</p>}
              </div>
              {request.destructive && (
                <p className="decision-warning">
                  {l(request.account ? "accountWarning" : "finalWarning")}
                </p>
              )}
            </div>
          </Dialog.Description>
          <div className="decision-buttons">
            <Dialog.Cancel className="outlineBtn">{l("cancel")}</Dialog.Cancel>
            <Dialog.Action className="primary" onClick={request.accept}>
              {l("confirmAction")}
            </Dialog.Action>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
