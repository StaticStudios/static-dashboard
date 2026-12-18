import {Fragment, useCallback, useEffect, useMemo, useState} from "react";
import {useLocation, useNavigate, useParams} from "react-router";
import {
    Activity,
    ArrowLeft,
    Calendar,
    ChevronDown,
    Clock,
    ExternalLink,
    Fingerprint,
    Gamepad2,
    Gavel,
    Globe,
    Home,
    Link2,
    Maximize2,
    MessageSquare,
    Search,
    Shield,
    ShoppingCart,
    Sparkles,
    Tags,
    Ticket,
    Users as UsersIcon,
    Wallet,
} from "lucide-react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "../../components/ui/card";
import {Badge} from "../../components/ui/badge";
import {Button} from "../../components/ui/button";
import {Input} from "../../components/ui/input";
import {Separator} from "../../components/ui/separator";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "../../components/ui/table";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "../../components/ui/collapsible";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "../../components/ui/dialog";
import {Tooltip, TooltipContent, TooltipTrigger} from "../../components/ui/tooltip";
import {FilterSelect} from "../../components/FilterSelect";
import {MultiSelectFilter} from "../../components/MultiSelectFilter";
import {SearchInput} from "../../components/SearchInput";
import {SpoilerText} from "../../components/SpoilerText";
import {PlayerAvatar} from "../../components/PlayerAvatar";
import {Timestamp} from "../../components/Timestamp";
import {PlayerLink} from "../../components/PlayerLink";
import {DetailLink} from "../../components/DetailLink";
import {num, StatCard, StatRow} from "../../components/StatBlocks";
import {MinecraftText} from "../../components/MinecraftText";
import {PunishmentBadge} from "../../components/PunishmentBadge";
import {GiftCardTypeBadge} from "../../components/GiftCardTypeBadge";
import {StorePaymentStatusBadge} from "../../components/StorePaymentStatusBadge";
import {TablePager} from "../../components/TablePager";
import {ChatMessageRow, SERVER_COLORS} from "../../components/ChatMessageRow";
import {
    usePlayerActionIds,
    usePlayerActions,
    usePlayerActionSources,
    usePlayerAlts,
    usePlayerChatTags,
    usePlayerConversations,
    usePlayerGameRanks,
    usePlayerIpHistory,
    usePlayerProfile,
} from "../../hooks/usePlayers";
import {useDebounced} from "../../hooks/useDebounced";
import {useMe} from "../../hooks/useMe";
import {usePlayerTickets} from "../../hooks/useTickets";
import {TicketPersonLabel} from "../../components/TicketPersonLabel";
import {usePlayerStorePurchases, usePlayerStoreSummary} from "../../hooks/useStore";
import {PunishmentStatusBadge} from "../../components/PunishmentStatusBadge";
import {PunishmentIssuer} from "../../components/PunishmentIssuer";
import {PunishDialog} from "../../components/PunishDialog";
import {RevokePunishmentButton} from "../../components/RevokePunishmentButton";
import {getPunishmentStatus} from "../../hooks/usePunishments";
import {fetchPunishments} from "../../api/punishments";
import {fetchPlayerGiftCardBalance, fetchPlayerGiftCardHistory} from "../../api/giftcards";
import type {
    GiftCardHistoryEntry,
    MinecraftComponent,
    PlayerAlt,
    PlayerChatTag,
    PlayerGameRank,
    PlayerIpHistory,
    PlayerProfile,
    PunishmentResponse,
    ServerGroup,
    StoreCurrencyTotal,
} from "../../api/types";
import {cn, formatMoney, initials, rankAtLeast} from "../../../lib/utils";
import {actionIdColor} from "../../lib/auditActions";

function formatPlaytime(seconds: number): string {
  if (!seconds || seconds <= 0) return "0m";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

/** A gamemode's AFK-excluded playtime, with the total / AFK / active breakdown on hover. */
function PlaytimeValue({ active, total }: { active: number; total: number }) {
  const rows = [
    ["Total", total],
    ["AFK", Math.max(0, total - active)],
    ["Active", active],
  ] as const;
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <span className="cursor-help">{formatPlaytime(active)}</span>
      </TooltipTrigger>
      <TooltipContent sideOffset={6}>
        <div className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5">
          {rows.map(([label, seconds]) => (
            <Fragment key={label}>
              <span className="text-muted-foreground">{label}</span>
              <span className="text-right tabular-nums">{formatPlaytime(seconds)}</span>
            </Fragment>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/** Mine ranks are lettered A-Z (rank 0 = A), mirroring PrisonMineRankManager.getCapitalLetterForRank. */
function mineRankLetter(rank: number): string {
  return rank >= 0 && rank <= 25 ? String.fromCharCode(65 + rank) : "?";
}

const GAP_THRESHOLD_MS = 10 * 60 * 1000;

function formatGapLabel(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m gap`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  if (hours < 24) return remMinutes ? `${hours}h ${remMinutes}m gap` : `${hours}h gap`;
  const days = Math.floor(hours / 24);
  return `${days}d gap`;
}

const ACTIONS_PAGE_SIZE = 15;
const PUNISHMENTS_PAGE_SIZE = 5;
const TICKETS_PAGE_SIZE = 5;
const CONVERSATIONS_PAGE_SIZE = 5;
const GIFTCARD_HISTORY_PAGE_SIZE = 5;
const PURCHASES_PAGE_SIZE = 5;

/** Gift card amounts are always in the store's own currency, so they keep the default symbol. */
function currency(n: number): string {
  return formatMoney(n);
}

function prettyJson(raw: string | null): string {
  if (!raw) return "—";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function usePlayerPunishments(id: string, page: number) {
  const [punishments, setPunishments] = useState<PunishmentResponse[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  // Bumped by `reload` after a punishment is issued or revoked from this page.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPunishments({ target: [id], page: page - 1, limit: PUNISHMENTS_PAGE_SIZE })
      .then((result) => {
        if (cancelled) return;
        setPunishments(result.content);
        setTotalElements(result.totalElements);
        setTotalPages(Math.max(1, result.totalPages));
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
  }, [id, page, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  return { punishments, totalElements, totalPages, loading, reload };
}

function usePlayerGiftCardBalance(id: string) {
  const [balance, setBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPlayerGiftCardBalance(id)
      .then((result) => {
        if (!cancelled) setBalance(result.balance);
      })
      .catch(() => {
        if (!cancelled) setBalance(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return { balance, loading };
}

function usePlayerGiftCardHistory(id: string, page: number) {
  const [history, setHistory] = useState<GiftCardHistoryEntry[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPlayerGiftCardHistory(id, { page: page - 1, limit: GIFTCARD_HISTORY_PAGE_SIZE })
      .then((result) => {
        if (cancelled) return;
        setHistory(result.content);
        setTotalElements(result.totalElements);
        setTotalPages(Math.max(1, result.totalPages));
      })
      .catch(() => {
        if (!cancelled) {
          setHistory([]);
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
  }, [id, page]);

  return { history, totalElements, totalPages, loading };
}

/**
 * Renders one line per currency the player actually paid in. Tebex reports spend per currency and
 * supplies no exchange rate, so the amounts are never summed or converted — for a single-currency
 * store this is just one line, matching the Giftcard Balance card beside it.
 */
function MoneySpent({ totals }: { totals: StoreCurrencyTotal[] }) {
  // A dash rather than a zero: with nothing bought there is no currency to render it in.
  if (totals.length === 0) {
    return <>—</>;
  }

  // The enclosing StatCard sets `leading-none`, which would collide stacked lines.
  const stacked = totals.length > 1;

  return (
    <>
      {totals.map((total, i) => (
        <span
          key={total.currency}
          className={cn("block truncate", stacked && "leading-tight", i > 0 && "text-sm")}
        >
          {formatMoney(total.total, total.symbol)}
        </span>
      ))}
    </>
  );
}

/** Whether this player has linked a Discord account via the in-game /discord link command. */
function DiscordStatusCard({ discord, loading }: { discord: PlayerProfile["discord"]; loading: boolean }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Link2 size={14} className="text-primary" />
          <CardTitle>Discord</CardTitle>
        </div>
      </CardHeader>
      <Separator />
      <CardContent className="p-3">
        {loading ? (
          <p className="text-xs font-mono text-muted-foreground py-2 px-2">Loading…</p>
        ) : discord ? (
          <div className="space-y-2 px-2 py-1">
            <div className="flex flex-wrap gap-1.5">
              <Badge className="text-emerald-400 border-emerald-500/20 bg-emerald-500/10">Linked</Badge>
              {discord.boosting && (
                <Badge className="text-pink-400 border-pink-500/20 bg-pink-500/10">
                  <Sparkles size={10} /> Boosting
                </Badge>
              )}
            </div>
            <p className="text-xs font-mono text-foreground font-semibold truncate">{discord.username}</p>
            <Button variant="outline" size="sm" asChild>
              <a href={`https://discord.com/users/${discord.snowflake}`} target="_blank" rel="noreferrer">
                <ExternalLink size={10} /> View on Discord
              </a>
            </Button>
          </div>
        ) : (
          <div className="space-y-2 px-2 py-1">
            <Badge variant="ban">Not Linked</Badge>
            <p className="text-xs font-mono text-muted-foreground">This player has not linked a Discord account.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const ALT_LOOKBACK_MIN_DAYS = 1;
const ALT_LOOKBACK_MAX_DAYS = 180;

/** Other accounts that logged in from an IP this player has also used recently — a heuristic, not a confirmed link. */
function PossibleAltsCard({
  alts,
  loading,
  days,
  onDaysChange,
}: {
  alts: PlayerAlt[];
  loading: boolean;
  days: number;
  onDaysChange: (days: number) => void;
}) {
  const [daysInput, setDaysInput] = useState(String(days));

  useEffect(() => {
    setDaysInput(String(days));
  }, [days]);

  useEffect(() => {
    const parsed = Number(daysInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const clamped = Math.min(Math.max(Math.trunc(parsed), ALT_LOOKBACK_MIN_DAYS), ALT_LOOKBACK_MAX_DAYS);
    if (clamped === days) return;
    const handle = setTimeout(() => onDaysChange(clamped), 400);
    return () => clearTimeout(handle);
  }, [daysInput, days, onDaysChange]);

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Fingerprint size={14} className="text-primary" />
          <CardTitle>Possible Alts</CardTitle>
          <Badge variant="secondary" className="text-[10px]">{alts.length}</Badge>
          <div className="ml-auto flex items-center gap-1.5">
            <Input
              type="number"
              min={ALT_LOOKBACK_MIN_DAYS}
              max={ALT_LOOKBACK_MAX_DAYS}
              value={daysInput}
              onChange={(e) => setDaysInput(e.target.value)}
              className="h-7 w-14 text-[10px] font-mono px-2"
            />
            <span className="text-[10px] font-mono text-muted-foreground">days</span>
          </div>
        </div>
        <CardDescription>Accounts sharing an IP, last {days} days</CardDescription>
      </CardHeader>
      <Separator />
      <CardContent className="p-3">
        {alts.length === 0 ? (
          <p className="text-xs font-mono text-muted-foreground py-2 px-2">
            {loading ? "Checking…" : "None found."}
          </p>
        ) : (
          <div className="space-y-1">
            {alts.map((alt) => (
              <PlayerLink
                key={alt.id}
                id={alt.id}
                name={alt.name}
                className="items-start gap-2.5 px-2 py-2 rounded-lg hover:bg-muted/30 transition-colors w-full"
              >
                <PlayerAvatar initials={initials(alt.name)} seed={0} skinTextureValue={alt.skinTextureValue} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-mono text-foreground font-semibold truncate">{alt.name}</p>
                  <p className="text-[10px] font-mono text-muted-foreground flex flex-wrap items-center gap-x-1 gap-y-0.5">
                    {alt.ipAddresses.length > 0 ? (
                      alt.ipAddresses.map((ip, i) => (
                        <span key={ip} className="inline-flex items-center gap-1">
                          <SpoilerText value={ip} />
                          {i < alt.ipAddresses.length - 1 && ","}
                        </span>
                      ))
                    ) : (<div/>)}
                  </p>
                </div>
              </PlayerLink>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** The player's most recent login IP, with a dialog listing every IP they have recently used. ADMIN+ only. */
function IpAddressCard({ ipHistory, loading }: { ipHistory: PlayerIpHistory | null; loading: boolean }) {
  const [open, setOpen] = useState(false);
  const current = ipHistory?.currentIpAddress ?? null;
  const history = ipHistory?.history ?? [];
  const lastLogin = history[0]?.lastSeen ?? null;

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Globe size={14} className="text-primary" />
          <CardTitle>IP Address</CardTitle>
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto h-7 w-7"
            title="Expand IP history"
            disabled={history.length === 0}
            onClick={() => setOpen(true)}
          >
            <Maximize2 size={13} />
          </Button>
        </div>
      </CardHeader>
      <Separator />
      <CardContent className="p-3">
        {loading && !ipHistory ? (
          <p className="text-xs font-mono text-muted-foreground py-2 px-2">Loading…</p>
        ) : current ? (
          <div className="space-y-1.5 px-2 py-1">
            <p className="text-xs font-mono text-foreground font-semibold">
              <SpoilerText value={current} className="text-xs" />
            </p>
            {lastLogin && (
              <p className="text-[10px] font-mono text-muted-foreground">
                Last login <Timestamp value={lastLogin} className="text-[10px]" />
              </p>
            )}
            <p className="text-[10px] font-mono text-muted-foreground">
              {history.length} distinct {history.length === 1 ? "IP" : "IPs"} on record
            </p>
          </div>
        ) : (
          <p className="text-xs font-mono text-muted-foreground py-2 px-2">No IP on record.</p>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>IP History</DialogTitle>
            <DialogDescription>Distinct IPs this player logged in from, most recently used first</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>IP</TableHead>
                  <TableHead className="hidden sm:table-cell">First Seen</TableHead>
                  <TableHead>Last Seen</TableHead>
                  <TableHead className="text-right">Logins</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((entry) => (
                  <TableRow key={entry.ipAddress}>
                    <TableCell>
                      <span className="inline-flex items-center gap-2 text-xs font-mono">
                        <SpoilerText value={entry.ipAddress} className="text-xs" />
                        {entry.ipAddress === current && (
                          <Badge variant="secondary" className="text-[9px]">Current</Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Timestamp value={entry.firstSeen} className="text-xs" />
                    </TableCell>
                    <TableCell>
                      <Timestamp value={entry.lastSeen} className="text-xs" />
                    </TableCell>
                    <TableCell className="text-right">
                      <span className="text-xs font-mono text-muted-foreground tabular-nums">{entry.logins}</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** CUSTOM tags are namespaced `<playerUuid>_<name>` by ChatTagManager.generateTagName. */
const CUSTOM_TAG_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_/i;

const CHAT_TAG_GROUP_ORDER = ["SKYBLOCK", "PRISON", "HUB"] as const;

/**
 * Every active chat tag this player owns. Tags are stored per server group, so they are grouped by
 * gamemode rather than merged — a tag unlocked on skyblock is not unlocked on prison.
 *
 * The MiniMessage `format` is parsed by the proxy (its FormatUtils registers custom tags this app
 * cannot resolve), so a tag with no `rendered` falls back to showing its raw source.
 */
function ChatTagsCard({ chatTags, loading }: { chatTags: PlayerChatTag[]; loading: boolean }) {
  const groups = CHAT_TAG_GROUP_ORDER
    .map((group) => ({ group, tags: chatTags.filter((tag) => tag.serverGroup === group) }))
    .filter(({ tags }) => tags.length > 0);

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Tags size={14} className="text-primary" />
          <CardTitle>Chat Tags</CardTitle>
          <Badge variant="secondary" className="text-[10px]">{chatTags.length}</Badge>
        </div>
        <CardDescription>Unlocked tags, by gamemode</CardDescription>
      </CardHeader>
      <Separator />
      <CardContent className="p-3">
        {groups.length === 0 ? (
          <p className="text-xs font-mono text-muted-foreground py-2 px-2">
            {loading ? "Checking…" : "None found."}
          </p>
        ) : (
          <div className="space-y-3">
            {groups.map(({ group, tags }) => (
              <div key={group} className="space-y-1">
                <p className={cn("text-[10px] font-mono uppercase font-semibold px-2",
                  SERVER_COLORS[group.toLowerCase()] ?? "text-muted-foreground")}>
                  {group}
                </p>
                {tags.map((tag) => (
                  <div key={`${group}-${tag.id}`} className="px-2 py-1.5 rounded-lg hover:bg-muted/30 transition-colors">
                    <MinecraftChip rendered={tag.rendered} format={tag.format} className="block py-1.5" />
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-[10px] font-mono text-muted-foreground truncate min-w-0 flex-1">
                        {tag.name.replace(CUSTOM_TAG_PREFIX, "")}
                      </span>
                      <Badge variant={tag.type === "CUSTOM" ? "outline" : "secondary"} className="text-[9px] shrink-0">
                        {tag.type}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Proxy-rendered Minecraft text (a chat tag or rank prefix) on the dark in-game background. Falls back
 * to the raw MiniMessage `format` when the proxy could not parse it.
 */
function MinecraftChip({ rendered, format, className }: {
  rendered: MinecraftComponent | null;
  format: string;
  className?: string;
}) {
  return (
    <span className={cn("inline-block max-w-full rounded-md border border-border bg-[#161616] px-2 py-0.5 overflow-x-auto font-sans font-normal", className)}>
      {rendered ? (
        <MinecraftText component={rendered} className="text-xs whitespace-nowrap" />
      ) : (
        <span className="text-[10px] font-mono text-muted-foreground whitespace-nowrap">{format}</span>
      )}
    </span>
  );
}

/** A gamemode's rank for its card. Skyblock and Prison keep only the highest rank of their type, so there is at most one. */
function GameRankValue({ gameRanks, serverGroup, loading, error }: {
  gameRanks: PlayerGameRank[];
  serverGroup: ServerGroup;
  loading: boolean;
  error: string | null;
}) {
  if (loading) return "…";
  if (error) return <span className="text-muted-foreground font-normal" title={error}>Unavailable</span>;
  const rank = gameRanks.find((r) => r.serverGroup === serverGroup);
  if (!rank) return "None";
  return (
    <span title={rank.id}>
      <MinecraftChip rendered={rank.prefixRendered} format={rank.prefixFormat} />
    </span>
  );
}

export function PlayerDetail() {
  const { playerId = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = playerId;

  const { profile, loading } = usePlayerProfile(id);
  const [altsDays, setAltsDays] = useState(30);
  const { alts, loading: altsLoading } = usePlayerAlts(id, altsDays);
  const { chatTags, loading: chatTagsLoading } = usePlayerChatTags(id);
  const { gameRanks, loading: gameRanksLoading, error: gameRanksError } = usePlayerGameRanks(id);
  // Name comes from the profile fetch; seed it from router state (when navigating
  // from the list) so the header isn't blank before the profile loads.
  const seedName = (location.state as { name?: string } | null)?.name;
  const name = profile?.name ?? seedName ?? "…";
  const [punishmentsPage, setPunishmentsPage] = useState(1);
  const {
    punishments,
    totalElements: punishmentsTotal,
    totalPages: punishmentsTotalPages,
    loading: punishmentsLoading,
    reload: reloadPunishments,
  } = usePlayerPunishments(id, punishmentsPage);
  const [punishOpen, setPunishOpen] = useState(false);

  useEffect(() => {
    setPunishmentsPage(1);
  }, [id]);

  // Support tickets are ADMIN-only, the same as the Tickets tab. The flag gates the request as well
  // as the card, so staff below that tier never fire a call the API would refuse.
  const { me } = useMe();
  const canSeeTickets = rankAtLeast(me?.rank, "ADMIN");
  // IP addresses are ADMIN-only too; same reasoning, the flag also gates the request.
  const canSeeIps = rankAtLeast(me?.rank, "ADMIN");
  const { ipHistory, loading: ipHistoryLoading } = usePlayerIpHistory(id, canSeeIps);
  const [ticketsPage, setTicketsPage] = useState(1);
  const {
    tickets,
    totalElements: ticketsTotal,
    totalPages: ticketsTotalPages,
    loading: ticketsLoading,
  } = usePlayerTickets(id, ticketsPage, TICKETS_PAGE_SIZE, canSeeTickets);

  useEffect(() => {
    setTicketsPage(1);
  }, [id]);

  const { balance: giftCardBalance, loading: giftCardBalanceLoading } = usePlayerGiftCardBalance(id);
  // Store money is MANAGER+ (the spend card, and each purchase's amount). ADMIN sees the purchase list
  // without amounts; the API strips them, this only hides the empty column. Both flags also gate the
  // requests, so nobody fires a call the API would reject.
  const canSeeStore = rankAtLeast(me?.rank, "MANAGER");
  const canSeePurchases = rankAtLeast(me?.rank, "ADMIN");
  const { summary: storeSummary, loading: storeSummaryLoading } = usePlayerStoreSummary(id, canSeeStore);
  const [purchasesPage, setPurchasesPage] = useState(1);
  const {
    purchases,
    totalElements: purchasesTotal,
    totalPages: purchasesTotalPages,
    loading: purchasesLoading,
  } = usePlayerStorePurchases(id, purchasesPage, PURCHASES_PAGE_SIZE, canSeePurchases);
  const purchaseColumns = canSeeStore ? 4 : 3;

  const [giftCardHistoryPage, setGiftCardHistoryPage] = useState(1);
  const {
    history: giftCardHistory,
    totalElements: giftCardHistoryTotal,
    totalPages: giftCardHistoryTotalPages,
    loading: giftCardHistoryLoading,
  } = usePlayerGiftCardHistory(id, giftCardHistoryPage);

  useEffect(() => {
    setGiftCardHistoryPage(1);
    setPurchasesPage(1);
  }, [id]);

  // Recent actions + filters
  const actionIds = usePlayerActionIds(id);
  const actionSources = usePlayerActionSources(id);
  const [actionFilter, setActionFilter] = useState("all");
  const [actionSearch, setActionSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState<string[]>([]);
  const [serverFilter, setServerFilter] = useState<string[]>([]);
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [actionsPage, setActionsPage] = useState(1);
  const debouncedActionSearch = useDebounced(actionSearch, 250);

  // Only offer groups/servers this player actually has entries from, and narrow the server list to
  // the selected gamemodes so the two dropdowns can't be combined into an empty result.
  const actionGroups = useMemo(
    () => [...new Set(actionSources.map((s) => s.applicationGroup))].sort(),
    [actionSources]
  );
  const actionServers = useMemo(
    () =>
      [
        ...new Set(
          actionSources
            .filter((s) => groupFilter.length === 0 || groupFilter.includes(s.applicationGroup))
            .map((s) => s.applicationId)
        ),
      ].sort(),
    [actionSources, groupFilter]
  );

  const { actions, totalElements: actionsTotal, totalPages: actionsTotalPages, loading: actionsLoading } = usePlayerActions(id, {
    actionId: actionFilter === "all" ? undefined : actionFilter,
    search: debouncedActionSearch || undefined,
    applicationGroups: groupFilter,
    applicationIds: serverFilter,
    from: fromInput ? new Date(fromInput).getTime() : undefined,
    to: toInput ? new Date(toInput).getTime() : undefined,
    page: actionsPage,
    limit: ACTIONS_PAGE_SIZE,
  });

  // Drop server selections the gamemode filter just took off the menu — otherwise an invisible
  // filter keeps suppressing rows.
  useEffect(() => {
    setServerFilter((prev) => {
      const kept = prev.filter((s) => actionServers.includes(s));
      // Keep the same array when nothing was dropped: a fresh identity would re-run the
      // reset-to-page-1 effect below and bounce the user off their current page.
      return kept.length === prev.length ? prev : kept;
    });
  }, [actionServers]);

  useEffect(() => {
    setActionsPage(1);
  }, [actionFilter, debouncedActionSearch, groupFilter, serverFilter, fromInput, toInput]);

  // Recent conversations
  const [contextSizeInput, setContextSizeInput] = useState("5");
  const [conversationsPage, setConversationsPage] = useState(1);
  const contextSize = Math.min(Math.max(parseInt(contextSizeInput, 10) || 5, 1), 25);
  const {
    blocks: conversationBlocks,
    totalElements: conversationsTotal,
    totalPages: conversationsTotalPages,
    loading: conversationsLoading,
  } = usePlayerConversations(id, { contextSize, page: conversationsPage, limit: CONVERSATIONS_PAGE_SIZE });

  useEffect(() => {
    setConversationsPage(1);
  }, [contextSize]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" onClick={() => navigate("/players")}>
          <ArrowLeft size={15} />
        </Button>
        <PlayerAvatar initials={initials(name)} seed={0} skinTextureValue={profile?.skinTextureValue} />
        <div className="min-w-0">
          <h1 className="text-xl font-bold font-display tracking-tight text-foreground leading-none">{name}</h1>
          <p className="text-[11px] font-mono text-muted-foreground mt-1 truncate">{id}</p>
        </div>
      </div>

      {/* Left: everything else / Right: possible alts */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-6 items-start">
        <div className="space-y-6">
      {/* Quick stats. The two dates are the longest values and get the most width; the punishment
          count is a short number, so it gives up space. */}
      <div className={cn("grid grid-cols-2 gap-3", canSeeStore ? "lg:grid-cols-3 2xl:grid-cols-6" : "lg:grid-cols-[1fr_1.35fr_1.35fr_0.6fr_1.15fr]")}>
        <StatCard icon={<Clock size={16} />} label="Total Playtime" value={profile ? formatPlaytime(profile.playtime.total) : "…"} />
        <StatCard icon={<Calendar size={16} />} label="First Joined" value={profile ? <Timestamp value={profile.firstEverJoined} className="text-sm text-foreground" /> : "…"} />
        <StatCard icon={<Activity size={16} />} label="Last Seen" value={profile ? <Timestamp value={profile.lastSeen} className="text-sm text-foreground" /> : "…"} />
        <StatCard icon={<Shield size={16} />} label="Punishments" value={punishmentsLoading ? "…" : punishmentsTotal} />
        {/* Full width only as the odd 5th card on the 2-column grid; with Money Spent the count is even. */}
        <StatCard icon={<Wallet size={16} />} className={cn(!canSeeStore && "col-span-2 lg:col-span-1")} label="Giftcard Balance" value={giftCardBalanceLoading ? "…" : currency(giftCardBalance ?? 0)} />
        {canSeeStore && (
          <StatCard
            icon={<ShoppingCart size={16} />}
            label="Money Spent"
            value={storeSummaryLoading ? "…" : <MoneySpent totals={storeSummary?.totals ?? []} />}
          />
        )}
      </div>

      {loading && !profile ? (
        <Card className="px-5 py-14 text-center text-sm font-mono text-muted-foreground">Loading profile…</Card>
      ) : (
        <>
          {/* Gamemode cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Skyblock */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Gamepad2 size={14} className="text-blue-400" />
                  <CardTitle>Skyblock</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <div className="divide-y divide-border">
                  {/* Outside the profile check: a bought rank can exist before the first join. */}
                  <StatRow
                    label="Game Rank"
                    value={<GameRankValue gameRanks={gameRanks} serverGroup="SKYBLOCK" loading={gameRanksLoading} error={gameRanksError} />}
                  />
                  {profile?.skyblock ? (
                    <>
                      <StatRow label="Playtime" value={<PlaytimeValue active={profile.playtime.skyblockActive} total={profile.playtime.skyblock} />} />
                      <StatRow label="Money" value={num(profile.skyblock.money)} />
                      <StatRow label="Prestige Points" value={num(profile.skyblock.prestigePoints)} />
                      <StatRow label="Dungeon Shards" value={num(profile.skyblock.dungeonShards)} />
                      <StatRow
                        label="Island"
                        value={
                          profile.skyblock.island ? (
                            <span className="flex items-center gap-1.5">
                              <DetailLink
                                to={`/islands/${profile.skyblock.island.id}`}
                                name={profile.skyblock.island.name}
                                className="gap-1.5"
                              >
                                <Home size={12} className="text-blue-400" />
                                {profile.skyblock.island.name}
                              </DetailLink>
                              {profile.skyblock.island.owner && (
                                <Badge variant="secondary" className="text-[10px]">Owner</Badge>
                              )}
                            </span>
                          ) : (
                            "None"
                          )
                        }
                      />
                    </>
                  ) : (
                    <p className="text-xs font-mono text-muted-foreground py-2">No Skyblock data.</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Prison */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Gamepad2 size={14} className="text-amber-400" />
                  <CardTitle>Prison</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <div className="divide-y divide-border">
                  {/* Outside the profile check: a bought rank can exist before the first join. */}
                  <StatRow
                    label="Game Rank"
                    value={<GameRankValue gameRanks={gameRanks} serverGroup="PRISON" loading={gameRanksLoading} error={gameRanksError} />}
                  />
                  {profile?.prison ? (
                    <>
                      <StatRow label="Playtime" value={<PlaytimeValue active={profile.playtime.prisonActive} total={profile.playtime.prison} />} />
                      <StatRow label="Money" value={num(profile.prison.money)} />
                      <StatRow label="Tokens" value={num(profile.prison.tokens)} />
                      <StatRow label="Prestige Points" value={num(profile.prison.prestigePoints)} />
                      <StatRow label="Prestige / Rank" value={`${profile.prison.prestige} / ${mineRankLetter(profile.prison.mineRank)}`} />
                      <StatRow
                        label="Gang"
                        value={
                          profile.prison.gang ? (
                            <span className="flex items-center gap-1.5">
                              <DetailLink
                                to={`/gangs/${profile.prison.gang.id}`}
                                name={profile.prison.gang.name}
                                className="gap-1.5"
                              >
                                <UsersIcon size={12} className="text-amber-400" />
                                {profile.prison.gang.name}
                              </DetailLink>
                              {profile.prison.gang.owner && (
                                <Badge variant="secondary" className="text-[10px]">Owner</Badge>
                              )}
                            </span>
                          ) : (
                            "None"
                          )
                        }
                      />
                    </>
                  ) : (
                    <p className="text-xs font-mono text-muted-foreground py-2">No Prison data.</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Punishments */}
          <Card className="overflow-hidden">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Shield size={14} className="text-primary" />
                <CardTitle>Punishments</CardTitle>
                <Badge variant="secondary" className="text-[10px]">{punishmentsTotal}</Badge>
                <Button variant="destructive-outline" size="sm" className="ml-auto" onClick={() => setPunishOpen(true)} disabled={!profile}>
                  <Gavel size={12} /> Punish
                </Button>
              </div>
            </CardHeader>
            <Separator />
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead className="hidden lg:table-cell">Staff</TableHead>
                  <TableHead className="hidden md:table-cell">Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {punishments.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="px-5 py-10 text-center text-sm font-mono text-muted-foreground">
                      {punishmentsLoading ? "Loading punishments…" : "No punishments on record."}
                    </TableCell>
                  </TableRow>
                ) : (
                  punishments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell><PunishmentBadge type={p.type} /></TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground block max-w-[220px] whitespace-normal">{p.reason}</span>
                        </TableCell>
                        <TableCell className="hidden lg:table-cell">
                          <PunishmentIssuer id={p.issuerId} name={p.issuerName} type={p.issuerType} />
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          <Timestamp value={p.issuedAt} className="text-xs" />
                        </TableCell>
                        <TableCell><PunishmentStatusBadge punishment={p} /></TableCell>
                        <TableCell className="text-right">
                          {getPunishmentStatus(p) === "Active" && p.type !== "KICK" && (
                            <RevokePunishmentButton punishment={p} onRevoked={reloadPunishments} />
                          )}
                        </TableCell>
                      </TableRow>
                  ))
                )}
                {Array.from(
                  { length: PUNISHMENTS_PAGE_SIZE - (punishments.length === 0 ? 1 : punishments.length) },
                  (_, i) => (
                    <TableRow key={`filler-${i}`} className="hover:bg-transparent">
                      <TableCell colSpan={6}>&nbsp;</TableCell>
                    </TableRow>
                  )
                )}
              </TableBody>
            </Table>
            {punishmentsTotalPages > 1 && (
              <>
                <Separator />
                <div className="px-5 py-3.5 flex items-center justify-between">
                  <span className="text-xs font-mono text-muted-foreground">
                    Showing {(punishmentsPage - 1) * PUNISHMENTS_PAGE_SIZE + 1}
                    –{Math.min(punishmentsPage * PUNISHMENTS_PAGE_SIZE, punishmentsTotal)} of {punishmentsTotal}
                  </span>
                  <TablePager page={punishmentsPage} totalPages={punishmentsTotalPages} onPageChange={setPunishmentsPage} />
                </div>
              </>
            )}
          </Card>

          <PunishDialog
            targetId={id}
            targetName={name}
            open={punishOpen}
            onOpenChange={setPunishOpen}
            onIssued={reloadPunishments}
          />

          {/* Support tickets */}
          {canSeeTickets && (
            <Card className="overflow-hidden">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Ticket size={14} className="text-primary" />
                  <CardTitle>Support Tickets</CardTitle>
                  <Badge variant="secondary" className="text-[10px]">{ticketsTotal}</Badge>
                </div>
                <CardDescription>
                  Tickets this player opened, closed, or posted in, found through their linked Discord account
                </CardDescription>
              </CardHeader>
              <Separator />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ticket</TableHead>
                    <TableHead className="hidden md:table-cell">Opened By</TableHead>
                    <TableHead className="hidden lg:table-cell">Messages</TableHead>
                    <TableHead>Closed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tickets.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="px-5 py-10 text-center text-sm font-mono text-muted-foreground">
                        {ticketsLoading
                          ? "Loading tickets…"
                          : profile?.discord
                            ? "No tickets on record."
                            : "No linked Discord account, so no tickets can be matched."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    tickets.map((ticket, i) => (
                      <TableRow
                        key={ticket.channelSnowflake}
                        className="cursor-pointer"
                        onClick={() => navigate(`/tickets/${ticket.channelSnowflake}`)}
                      >
                        <TableCell>
                          <span className="text-xs font-mono text-foreground whitespace-nowrap">#{ticket.channelName}</span>
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          <TicketPersonLabel person={ticket.openedBy} seed={i} />
                        </TableCell>
                        <TableCell className="hidden lg:table-cell">
                          <span className="text-xs font-mono text-muted-foreground tabular-nums">{ticket.messageCount}</span>
                        </TableCell>
                        <TableCell>
                          <Timestamp value={ticket.closedAt} fallback="Still open" className="text-xs" />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                  {Array.from(
                    { length: TICKETS_PAGE_SIZE - (tickets.length === 0 ? 1 : tickets.length) },
                    (_, i) => (
                      <TableRow key={`ticket-filler-${i}`} className="hover:bg-transparent">
                        <TableCell colSpan={4}>&nbsp;</TableCell>
                      </TableRow>
                    )
                  )}
                </TableBody>
              </Table>
              {ticketsTotalPages > 1 && (
                <>
                  <Separator />
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-xs font-mono text-muted-foreground">
                      Showing {(ticketsPage - 1) * TICKETS_PAGE_SIZE + 1}
                      –{Math.min(ticketsPage * TICKETS_PAGE_SIZE, ticketsTotal)} of {ticketsTotal}
                    </span>
                    <TablePager page={ticketsPage} totalPages={ticketsTotalPages} onPageChange={setTicketsPage} />
                  </div>
                </>
              )}
            </Card>
          )}

          {/* Giftcard history */}
          <Card className="overflow-hidden">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Wallet size={14} className="text-primary" />
                <CardTitle>Giftcard History</CardTitle>
                <Badge variant="secondary" className="text-[10px]">{giftCardHistoryTotal}</Badge>
              </div>
            </CardHeader>
            <Separator />
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Detail</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead className="hidden md:table-cell">Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {giftCardHistory.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="px-5 py-10 text-center text-sm font-mono text-muted-foreground">
                      {giftCardHistoryLoading ? "Loading giftcard history…" : "No giftcard activity on record."}
                    </TableCell>
                  </TableRow>
                ) : (
                  giftCardHistory.map((entry, i) => (
                    <TableRow key={i}>
                      <TableCell><GiftCardTypeBadge type={entry.type} /></TableCell>
                      <TableCell>
                        {entry.counterpartyId ? (
                          <PlayerLink id={entry.counterpartyId} name={entry.counterpartyName ?? ""}>
                            <span className="text-xs text-muted-foreground hover:text-foreground">{entry.description}</span>
                          </PlayerLink>
                        ) : (
                          <span className="text-xs text-muted-foreground block max-w-[260px] whitespace-normal">{entry.description}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <span className={cn(
                          "text-xs font-mono font-semibold whitespace-nowrap",
                          entry.amount > 0 ? "text-emerald-400" : entry.amount < 0 ? "text-red-400" : "text-muted-foreground"
                        )}>
                          {entry.amount > 0 ? "+" : ""}{currency(entry.amount)}
                        </span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <Timestamp value={entry.timestamp} className="text-xs" />
                      </TableCell>
                    </TableRow>
                  ))
                )}
                {Array.from(
                  { length: GIFTCARD_HISTORY_PAGE_SIZE - (giftCardHistory.length === 0 ? 1 : giftCardHistory.length) },
                  (_, i) => (
                    <TableRow key={`filler-${i}`} className="hover:bg-transparent">
                      <TableCell colSpan={4}>&nbsp;</TableCell>
                    </TableRow>
                  )
                )}
              </TableBody>
            </Table>
            {giftCardHistoryTotalPages > 1 && (
              <>
                <Separator />
                <div className="px-5 py-3.5 flex items-center justify-between">
                  <span className="text-xs font-mono text-muted-foreground">
                    Showing {(giftCardHistoryPage - 1) * GIFTCARD_HISTORY_PAGE_SIZE + 1}
                    –{Math.min(giftCardHistoryPage * GIFTCARD_HISTORY_PAGE_SIZE, giftCardHistoryTotal)} of {giftCardHistoryTotal}
                  </span>
                  <TablePager page={giftCardHistoryPage} totalPages={giftCardHistoryTotalPages} onPageChange={setGiftCardHistoryPage} />
                </div>
              </>
            )}
          </Card>

          {/* Store purchases */}
          {canSeePurchases && (
            <Card className="overflow-hidden">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <ShoppingCart size={14} className="text-primary" />
                  <CardTitle>Store Purchases</CardTitle>
                  <Badge variant="secondary" className="text-[10px]">{purchasesTotal}</Badge>
                </div>
              </CardHeader>
              <Separator />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Packages</TableHead>
                    {canSeeStore && <TableHead>Amount</TableHead>}
                    <TableHead className="hidden md:table-cell">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {purchases.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={purchaseColumns} className="px-5 py-10 text-center text-sm font-mono text-muted-foreground">
                        {purchasesLoading ? "Loading purchases…" : "No store purchases on record."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    purchases.map((purchase) => (
                      <TableRow key={purchase.transactionId}>
                        <TableCell>
                          <Timestamp value={purchase.date} className="text-xs" />
                        </TableCell>
                        <TableCell>
                          {/* Tebex only names packages that are still active, so an expired one shows a dash. */}
                          <span className="text-xs">
                            {purchase.packages.length === 0
                              ? "—"
                              : purchase.packages.map((pkg) => pkg.name).join(", ")}
                          </span>
                        </TableCell>
                        {canSeeStore && (
                          <TableCell>
                            <span className="text-xs font-mono font-semibold text-foreground whitespace-nowrap">
                              {purchase.amount === null ? "—" : formatMoney(purchase.amount, purchase.symbol)}
                            </span>
                          </TableCell>
                        )}
                        <TableCell className="hidden md:table-cell">
                          <StorePaymentStatusBadge status={purchase.status} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                  {/* filler rows keep the card height constant across pages */}
                  {Array.from({ length: PURCHASES_PAGE_SIZE - (purchases.length === 0 ? 1 : purchases.length) }, (_, i) => (
                    <TableRow key={`filler-${i}`} className="hover:bg-transparent">
                      <TableCell colSpan={purchaseColumns}>&nbsp;</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {purchasesTotalPages > 1 && (
                <>
                  <Separator />
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-xs font-mono text-muted-foreground">
                      Showing {(purchasesPage - 1) * PURCHASES_PAGE_SIZE + 1}
                      –{Math.min(purchasesPage * PURCHASES_PAGE_SIZE, purchasesTotal)} of {purchasesTotal}
                    </span>
                    <TablePager page={purchasesPage} totalPages={purchasesTotalPages} onPageChange={setPurchasesPage} />
                  </div>
                </>
              )}
            </Card>
          )}

          {/* Recent actions */}
          <Card className="overflow-hidden">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Activity size={14} className="text-primary" />
                <CardTitle>Recent Actions</CardTitle>
                <Badge variant="secondary" className="text-[10px]">{actionsTotal}</Badge>
              </div>
              <CardDescription>Audit log — click a row to expand its payload</CardDescription>
            </CardHeader>
            <CardContent>
              {/* Filters */}
              <div className="flex flex-col sm:flex-row gap-3 sm:items-center mb-3">
                <SearchInput
                  className="flex-1"
                  placeholder="Search payload..."
                  value={actionSearch}
                  onChange={setActionSearch}
                  icon={<Search size={14} />}
                />
                <FilterSelect
                  value={actionFilter}
                  onValueChange={setActionFilter}
                  placeholder="Action"
                  className="sm:w-[210px] sm:shrink-0"
                  options={[
                    { value: "all", label: "All actions" },
                    ...actionIds.map((a) => ({ value: a, label: a })),
                  ]}
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-3 sm:items-center mb-4">
                <MultiSelectFilter
                  options={actionGroups}
                  selected={groupFilter}
                  onChange={setGroupFilter}
                  placeholder="All gamemodes"
                  searchPlaceholder="Search gamemodes..."
                  emptyLabel="No gamemodes found."
                  className="sm:flex-1 sm:min-w-0"
                />
                <MultiSelectFilter
                  options={actionServers}
                  selected={serverFilter}
                  onChange={setServerFilter}
                  placeholder="All servers"
                  searchPlaceholder="Search servers..."
                  emptyLabel="No servers found."
                  className="sm:flex-1 sm:min-w-0"
                />
                <div className="flex items-center gap-1.5 sm:flex-[1.3] sm:min-w-0">
                  <span className="text-[10px] font-mono text-muted-foreground shrink-0">From</span>
                  <Input
                    type="datetime-local"
                    value={fromInput}
                    onChange={(e) => setFromInput(e.target.value)}
                    className="font-mono text-xs w-[200px] sm:w-auto sm:flex-1 sm:min-w-0 [&::-webkit-calendar-picker-indicator]:invert [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                  />
                </div>
                <div className="flex items-center gap-1.5 sm:flex-[1.3] sm:min-w-0">
                  <span className="text-[10px] font-mono text-muted-foreground shrink-0">To</span>
                  <Input
                    type="datetime-local"
                    value={toInput}
                    onChange={(e) => setToInput(e.target.value)}
                    className="font-mono text-xs w-[200px] sm:w-auto sm:flex-1 sm:min-w-0 [&::-webkit-calendar-picker-indicator]:invert [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                  />
                </div>
              </div>

              {/* Action list — always renders ACTIONS_PAGE_SIZE row-slots (real or invisible filler)
                  so the card height doesn't jump between pages, filters, or the empty state. */}
              <div className="space-y-1.5">
                {actions.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border/60 px-3 py-2.5 flex items-center justify-center">
                    <span className="text-xs font-mono text-muted-foreground">
                      {actionsLoading ? "Loading actions…" : "No actions match these filters."}
                    </span>
                  </div>
                ) : (
                  actions.map((a) => (
                    <Collapsible key={a.logId} className="rounded-lg border border-border bg-card/40">
                      <CollapsibleTrigger className="group w-full flex items-center gap-3 px-3 py-2.5 text-left">
                        <ChevronDown
                          size={13}
                          className="text-muted-foreground transition-transform group-data-[state=open]:rotate-180 shrink-0"
                        />
                        <Badge variant="outline" className={cn("text-[10px] font-mono shrink-0", actionIdColor(a.actionId))}>{a.actionId}</Badge>
                        <span className="text-xs font-mono text-muted-foreground truncate flex-1">{a.applicationGroup}/{a.applicationId}</span>
                        <Timestamp value={a.timestamp} className="text-[11px]" />
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="px-3 pb-3 pt-0">
                          <pre className={cn(
                            "text-[11px] font-mono text-muted-foreground bg-muted/40 rounded-md p-3 overflow-x-auto whitespace-pre-wrap break-all"
                          )}>
                            {prettyJson(a.actionData)}
                          </pre>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  ))
                )}
                {Array.from(
                  { length: ACTIONS_PAGE_SIZE - (actions.length === 0 ? 1 : actions.length) },
                  (_, i) => (
                    <div
                      key={`filler-${i}`}
                      aria-hidden
                      className="rounded-lg border border-transparent px-3 py-2.5 invisible"
                    >
                      <div className="flex items-center gap-3">
                        <ChevronDown size={13} />
                        <Badge variant="outline" className="text-[10px] font-mono shrink-0">filler</Badge>
                        <span className="text-xs font-mono flex-1">filler</span>
                        <span className="text-[11px] font-mono whitespace-nowrap">filler</span>
                      </div>
                    </div>
                  )
                )}
              </div>

              {/* Pagination */}
              {actionsTotalPages > 1 && (
                <div className="flex items-center justify-between mt-4 pt-3 border-t border-border">
                  <span className="text-xs font-mono text-muted-foreground">
                    Showing {(actionsPage - 1) * ACTIONS_PAGE_SIZE + 1}
                    –{Math.min(actionsPage * ACTIONS_PAGE_SIZE, actionsTotal)} of {actionsTotal}
                  </span>
                  <TablePager page={actionsPage} totalPages={actionsTotalPages} onPageChange={setActionsPage} />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent conversations */}
          <Card className="overflow-hidden">
            <CardHeader>
              <div className="flex items-center gap-2">
                <MessageSquare size={14} className="text-primary" />
                <CardTitle>Recent Conversations</CardTitle>
                <Badge variant="secondary" className="text-[10px]">{conversationsTotal}</Badge>
              </div>
              <CardDescription>Chat context around messages this player sent or received</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-1.5 mb-4">
                <span className="text-[10px] font-mono text-muted-foreground">Context size</span>
                <Input
                  type="number"
                  min={1}
                  max={25}
                  value={contextSizeInput}
                  onChange={(e) => setContextSizeInput(e.target.value)}
                  className="font-mono text-xs w-[80px]"
                />
                <span className="text-[10px] font-mono text-muted-foreground">messages before/after</span>
              </div>

              <div className="space-y-4">
                {conversationBlocks.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border/60 px-3 py-2.5 flex items-center justify-center">
                    <span className="text-xs font-mono text-muted-foreground">
                      {conversationsLoading ? "Loading conversations…" : "No chat activity found."}
                    </span>
                  </div>
                ) : (
                  conversationBlocks.map((block, i) => {
                    // A block is a gamemode block (possibly with DM context folded in) if any message
                    // in it has a serverGroup; otherwise it's a standalone DM-only block.
                    const gamemodeMessage = block.messages.find((m) => m.serverGroup);
                    const lastTimestamp = block.messages[block.messages.length - 1]?.timestamp;
                    return (
                      <div key={i} className="rounded-lg border border-border overflow-hidden">
                        <div className="px-3 py-2 bg-muted/30 flex items-center justify-between">
                          <span className="text-[10px] font-mono font-semibold">
                            {gamemodeMessage?.serverGroup ? (
                              <span className={cn(SERVER_COLORS[gamemodeMessage.serverGroup.toLowerCase()] ?? "text-muted-foreground")}>
                                {gamemodeMessage.serverGroup}
                              </span>
                            ) : (
                              <span className="text-pink-400">Direct Messages</span>
                            )}
                          </span>
                          {lastTimestamp && (
                            <Timestamp value={lastTimestamp} className="text-[10px]" />
                          )}
                        </div>
                        <div className="p-2 space-y-0.5">
                          {block.messages.map((m, j) => {
                            const gapMs =
                              j > 0
                                ? new Date(m.timestamp).getTime() - new Date(block.messages[j - 1].timestamp).getTime()
                                : 0;
                            const showGap = j > 0 && gapMs >= GAP_THRESHOLD_MS;
                            return (
                              <Fragment key={m.id}>
                                {showGap && (
                                  <div className="flex items-center gap-3 py-1.5 px-1">
                                    <Separator className="flex-1" />
                                    <span className="text-[10px] font-mono text-muted-foreground/60 shrink-0">
                                      {formatGapLabel(gapMs)}
                                    </span>
                                    <Separator className="flex-1" />
                                  </div>
                                )}
                                <ChatMessageRow
                                  message={m}
                                  highlighted={block.anchorMessageIds.includes(m.id)}
                                  onClick={() => navigate("/chat", {state: {anchorMessage: m}})}
                                />
                              </Fragment>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {conversationsTotalPages > 1 && (
                <div className="flex items-center justify-between mt-4 pt-3 border-t border-border">
                  <span className="text-xs font-mono text-muted-foreground">{conversationsTotal} messages by this player</span>
                  <TablePager page={conversationsPage} totalPages={conversationsTotalPages} onPageChange={setConversationsPage} />
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
        </div>

        <div className="space-y-6">
          <DiscordStatusCard discord={profile?.discord ?? null} loading={loading && !profile} />
          {canSeeIps && <IpAddressCard ipHistory={ipHistory} loading={ipHistoryLoading} />}
          <PossibleAltsCard alts={alts} loading={altsLoading} days={altsDays} onDaysChange={setAltsDays} />
          <ChatTagsCard chatTags={chatTags} loading={chatTagsLoading} />
        </div>
      </div>
    </div>
  );
}
