import type {PunishmentActorType} from "../api/types";
import {Badge} from "./ui/badge";
import {PlayerLink} from "./PlayerLink";

const ACTOR_LABEL: Partial<Record<PunishmentActorType, string>> = {
  DASHBOARD: "Dashboard",
  CONSOLE: "Console",
  SYSTEM: "System",
};

/**
 * Who issued (or revoked) a punishment. Links to the player when there is one — including a
 * dashboard user's linked account — and tags non-player actors so they are not mistaken for players.
 */
export function PunishmentIssuer({ id, name, type }: { id: string | null; name: string; type: PunishmentActorType | null }) {
  const label = type ? ACTOR_LABEL[type] : undefined;
  const text = <span className="text-xs font-mono text-muted-foreground whitespace-nowrap hover:text-foreground">{name}</span>;

  return (
    <span className="inline-flex items-center gap-1.5">
      {id ? <PlayerLink id={id} name={name}>{text}</PlayerLink> : text}
      {label && (
        <Badge variant="outline" className="text-[9px] px-1 py-0 font-mono text-muted-foreground">
          {label}
        </Badge>
      )}
    </span>
  );
}
