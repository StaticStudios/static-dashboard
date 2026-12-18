import {apiFetch, apiSend} from "./client";
import type {
  Page,
  PunishmentActionResponse,
  PunishmentReasonsResponse,
  PunishmentResponse,
  PunishmentType,
} from "./types";

export function fetchPunishments(
  opts: {
    page?: number;
    limit?: number;
    type?: PunishmentType[];
    target?: string[];
    targetName?: string;
    issuerName?: string;
    status?: "active" | "expired";
  } = {}
) {
  return apiFetch<Page<PunishmentResponse>>("/api/v1/internal/punishments", {
    page: opts.page,
    limit: opts.limit,
    type: opts.type,
    target: opts.target,
    targetName: opts.targetName,
    issuerName: opts.issuerName,
    status: opts.status,
  });
}

export function fetchPunishment(id: string) {
  return apiFetch<PunishmentResponse>(`/api/v1/internal/punishments/${id}`);
}

/** Configured reasons; with `target`, each carries the escalation step that player would receive. */
export function fetchPunishmentReasons(target?: string) {
  return apiFetch<PunishmentReasonsResponse>("/api/v1/internal/punishments/reasons", { target });
}

/**
 * Punishes a player. Without `type`, `reason` must be a configured reason and the proxy picks the
 * punishment from its escalation ladder; with `type` that punishment is issued directly.
 * `duration` is ISO-8601 (BAN/IP_BAN/MUTE only); omit it for permanent.
 */
export function issuePunishment(body: {
  targetId: string;
  reason: string;
  type?: PunishmentType;
  duration?: string;
  silent?: boolean;
}) {
  return apiSend<PunishmentActionResponse>("/api/v1/internal/punishments", "POST", { silent: false, ...body });
}

export function revokePunishment(id: string) {
  return apiSend<PunishmentActionResponse>(`/api/v1/internal/punishments/${id}/revoke`, "POST");
}

export function unbanPlayer(targetId: string, silent = false) {
  return apiSend<PunishmentActionResponse>("/api/v1/internal/punishments/unban", "POST", { targetId, silent });
}

export function unmutePlayer(targetId: string, silent = false) {
  return apiSend<PunishmentActionResponse>("/api/v1/internal/punishments/unmute", "POST", { targetId, silent });
}

/** Revokes every punishment `staffId` issued within the last `duration` (ISO-8601). */
export function staffRollback(staffId: string, duration: string) {
  return apiSend<PunishmentActionResponse>("/api/v1/internal/punishments/staff-rollback", "POST", { staffId, duration });
}
