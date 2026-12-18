import {useState} from "react";
import {toast} from "sonner";
import {revokePunishment} from "../api/punishments";
import type {PunishmentResponse} from "../api/types";
import {Button} from "./ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";

function actionLabel(p: PunishmentResponse): string {
  if (p.type === "MUTE") return "Unmute";
  if (p.type === "BAN" || p.type === "IP_BAN") return "Unban";
  return "Revoke";
}

/** Revokes one active punishment after confirmation, then calls `onRevoked` so the list can refresh. */
export function RevokePunishmentButton({ punishment, onRevoked }: { punishment: PunishmentResponse; onRevoked: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = actionLabel(punishment);

  const revoke = async () => {
    setBusy(true);
    try {
      const result = await revokePunishment(punishment.id);
      if (result.success) {
        toast.success(`${label} successful`, { description: result.message });
        onRevoked();
      } else {
        toast.error(`${label} refused`, { description: result.message });
      }
    } catch (e) {
      toast.error(`${label} failed`, { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <>
      <Button variant="destructive-outline" size="sm" disabled={busy} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{label} {punishment.targetName}?</AlertDialogTitle>
            <AlertDialogDescription>
              This revokes the {punishment.type.toLowerCase().replace("_", " ")} for “{punishment.reason}”. It is recorded
              with your name and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void revoke();
              }}
            >
              {busy ? "Revoking…" : label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
