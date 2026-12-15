import {useCallback, useEffect, useState} from "react";
import {fetchPunishment, fetchPunishmentReasons, fetchPunishments} from "../api/punishments";
import type {PunishmentReason, PunishmentResponse, PunishmentType} from "../api/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

export type PunishmentStatus = "Active" | "Revoked" | "Expired";

/**
 * Revoked and Expired are both "no longer in effect" but are not the same thing: revoked means staff
 * lifted it, expired means it ran its term. The API's `status=expired` filter covers both, since it is
 * defined as "not active".
 */
export function getPunishmentStatus(p: PunishmentResponse): PunishmentStatus {
  if (p.revoked) return "Revoked";
  if (p.expiresAt && new Date(p.expiresAt) <= new Date()) return "Expired";
  return "Active";
}

export type LookupStatus = "idle" | "invalid" | "loading" | "found" | "notFound";

/**
 * Looks up a single punishment by its UUID via the dedicated endpoint.
 * Returns "idle" for empty input and "invalid" until a full UUID is entered.
 */
export function usePunishmentLookup(id: string) {
  const [result, setResult] = useState<PunishmentResponse | null>(null);
  const [status, setStatus] = useState<LookupStatus>("idle");

  useEffect(() => {
    const trimmed = id.trim();
    if (trimmed === "") {
      setResult(null);
      setStatus("idle");
      return;
    }
    if (!isUuid(trimmed)) {
      setResult(null);
      setStatus("invalid");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    fetchPunishment(trimmed)
      .then((p) => {
        if (cancelled) return;
        setResult(p);
        setStatus("found");
      })
      .catch(() => {
        if (cancelled) return;
        setResult(null);
        setStatus("notFound");
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return { result, status };
}

export function usePunishments(opts: {
  page: number;
  limit: number;
  type?: string | string[];
  target?: string[];
  targetName?: string;
  issuerName?: string;
  status?: "active" | "expired";
}) {
  const { page, limit, type, target, targetName, issuerName, status } = opts;
  const [punishments, setPunishments] = useState<PunishmentResponse[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  // Bumped by `reload` after a punishment action so the list reflects it.
  const [reloadKey, setReloadKey] = useState(0);

  // Stringify array-valued opts for the effect's dependency list — `type`/`target` are often
  // passed as fresh array literals on every render, which would otherwise refetch in a loop.
  const typeKey = Array.isArray(type) ? type.join(",") : type ?? "";
  const targetKey = target ? target.join(",") : "";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPunishments({
      page: page - 1,
      limit,
      type: Array.isArray(type) ? (type as PunishmentType[]) : type ? [type as PunishmentType] : undefined,
      target,
      targetName,
      issuerName,
      status,
    })
      .then((p) => {
        if (cancelled) return;
        setPunishments(p.content);
        setTotalElements(p.totalElements);
        setTotalPages(Math.max(1, p.totalPages));
      })
      .catch(() => {
        if (!cancelled) {
          setPunishments([]);
          setTotalElements(0);
          setTotalPages(1);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, limit, typeKey, targetKey, targetName, issuerName, status, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  return { punishments, totalElements, totalPages, loading, reload };
}

/**
 * The proxy's configured punishment reasons with the step each would apply to `targetId`. Only
 * fetched while `enabled` (e.g. while the punish dialog is open) so the preview is fresh each time.
 */
export function usePunishmentReasons(targetId: string, enabled: boolean) {
  const [reasons, setReasons] = useState<PunishmentReason[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setReasons(null);
    setError(null);
    fetchPunishmentReasons(targetId)
      .then((r) => {
        if (!cancelled) setReasons(r.reasons);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [targetId, enabled]);

  return { reasons, error };
}
