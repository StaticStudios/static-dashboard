import {useEffect, useState} from "react";
import {toast} from "sonner";
import {issuePunishment} from "../api/punishments";
import type {PunishmentType} from "../api/types";
import {usePunishmentReasons} from "../hooks/usePunishments";
import {DURATION_PRESETS, formatIsoDuration} from "../lib/punishmentDuration";
import {cn} from "../../lib/utils";
import {Button} from "./ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "./ui/dialog";
import {Input} from "./ui/input";
import {Label} from "./ui/label";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "./ui/select";
import {Switch} from "./ui/switch";
import {FilterSelect} from "./FilterSelect";
import {PunishmentBadge} from "./PunishmentBadge";

type Mode = "reason" | "manual";

const MANUAL_TYPES: { value: PunishmentType; label: string }[] = [
  { value: "WARN", label: "Warn" },
  { value: "KICK", label: "Kick" },
  { value: "MUTE", label: "Mute" },
  { value: "BAN", label: "Ban" },
  { value: "IP_BAN", label: "IP Ban" },
];

const TIMED_TYPES: PunishmentType[] = ["MUTE", "BAN", "IP_BAN"];

function stepLabel(step: { type: PunishmentType; duration: string | null }): string {
  return TIMED_TYPES.includes(step.type) ? formatIsoDuration(step.duration) : "";
}

/**
 * Punish a player from the dashboard. "By reason" mirrors `/punish` (the proxy picks the type and
 * duration from the reason's escalation ladder, previewed here); "Manual" mirrors `/ban`, `/mute`, …
 * Every check — permissions, exempt players, duplicate reasons — happens on the proxy, whose
 * message is shown when it refuses.
 */
export function PunishDialog({
  targetId,
  targetName,
  open,
  onOpenChange,
  onIssued,
}: {
  targetId: string;
  targetName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIssued: () => void;
}) {
  const [mode, setMode] = useState<Mode>("reason");
  const { reasons, error: reasonsError } = usePunishmentReasons(targetId, open);
  const [selectedReason, setSelectedReason] = useState("");
  const [manualType, setManualType] = useState<PunishmentType>("WARN");
  const [manualReason, setManualReason] = useState("");
  const [duration, setDuration] = useState("P1D");
  const [silent, setSilent] = useState(false);
  const [busy, setBusy] = useState(false);

  // Start each opening from a clean form.
  useEffect(() => {
    if (!open) return;
    setSelectedReason("");
    setManualReason("");
    setSilent(false);
  }, [open, targetId]);

  const reason = reasons?.find((r) => r.reason === selectedReason) ?? null;
  const isTimed = TIMED_TYPES.includes(manualType);
  const canSubmit = !busy && (mode === "reason" ? reason !== null && reason.allowed : manualReason.trim() !== "");

  const submit = async () => {
    setBusy(true);
    try {
      const result = await issuePunishment(
        mode === "reason"
          ? { targetId, reason: selectedReason, silent }
          : {
              targetId,
              reason: manualReason.trim(),
              type: manualType,
              duration: isTimed && duration !== "permanent" ? duration : undefined,
              silent,
            }
      );
      if (result.success) {
        toast.success(`Punished ${targetName}`, { description: result.message });
        onIssued();
        onOpenChange(false);
      } else {
        toast.error("Punishment refused", { description: result.message });
      }
    } catch (e) {
      toast.error("Punishment failed", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Punish {targetName}</DialogTitle>
          <DialogDescription>Applied on the network immediately and recorded with your name.</DialogDescription>
        </DialogHeader>

        <div className="flex gap-1.5">
          {(["reason", "manual"] as const).map((m) => (
            <Button key={m} variant={mode === m ? "default" : "outline"} size="sm" onClick={() => setMode(m)}>
              {m === "reason" ? "By reason" : "Manual"}
            </Button>
          ))}
        </div>

        {mode === "reason" ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Reason</Label>
              {reasonsError ? (
                <p className="text-xs text-red-400 font-mono">Could not load reasons: {reasonsError}</p>
              ) : (
                <Select value={selectedReason} onValueChange={setSelectedReason} disabled={reasons === null}>
                  <SelectTrigger className="w-full font-mono text-sm">
                    <SelectValue placeholder={reasons === null ? "Loading reasons…" : "Select a reason"} />
                  </SelectTrigger>
                  <SelectContent>
                    {reasons?.map((r) => (
                      <SelectItem key={r.reason} value={r.reason} disabled={!r.allowed} className="font-mono text-xs">
                        {r.reason}
                        {!r.allowed && " (no permission)"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {reason && (
              <div className="rounded-md border p-3 space-y-2">
                {reason.next && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Will apply:</span>
                    <PunishmentBadge type={reason.next.type} />
                    <span className="font-mono">{stepLabel(reason.next)}</span>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                  <span>Ladder:</span>
                  {reason.steps.map((step, i) => (
                    <span
                      key={i}
                      className={cn(
                        "rounded border px-1.5 py-0.5",
                        reason.next && step.type === reason.next.type && step.duration === reason.next.duration && "border-primary text-foreground"
                      )}
                    >
                      {step.type.replace("_", " ").toLowerCase()} {stepLabel(step)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex gap-3">
              <div className="space-y-1.5 flex-1">
                <Label>Type</Label>
                <FilterSelect
                  className="w-full"
                  value={manualType}
                  onValueChange={(v) => setManualType(v as PunishmentType)}
                  options={MANUAL_TYPES}
                />
              </div>
              {isTimed && (
                <div className="space-y-1.5 flex-1">
                  <Label>Duration</Label>
                  <FilterSelect className="w-full" value={duration} onValueChange={setDuration} options={DURATION_PRESETS} />
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="punish-reason">Reason</Label>
              <Input
                id="punish-reason"
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                placeholder="Shown to the player"
              />
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          <Switch id="punish-silent" checked={silent} onCheckedChange={setSilent} />
          <Label htmlFor="punish-silent" className="text-xs text-muted-foreground">
            Silent — don't broadcast to online players
          </Label>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? "Punishing…" : "Punish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
