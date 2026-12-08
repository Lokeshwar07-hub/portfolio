import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import {
  activityColors,
  getActivityColor,
  normalizeSubmissionCount,
  zeroActivityColor,
} from "@/lib/leetcode-activity.mjs";
import leetCodeStatsJson from "@/data/leetcode-stats.json";

type LeetCodeActivityDay = {
  date: string;
  count: number | string;
};

const leetCodeStats = leetCodeStatsJson as {
  username: string;
  totalSolved: number | null;
  ranking: number | null;
  avatarUrl?: string | null;
  generatedAt: string | null;
  activity?: LeetCodeActivityDay[] | null;
};

const tileBase =
  "group relative flex flex-col overflow-hidden rounded-xl border border-border/70 bg-card/40 p-4 transition-all duration-300 hover:border-primary/40 hover:bg-card/70 hover:shadow-[0_0_24px_-8px] hover:shadow-primary/30";

const updatedDate = leetCodeStats.generatedAt
  ? new Date(leetCodeStats.generatedAt)
  : null;
const formattedUpdatedDate =
  updatedDate && Number.isFinite(updatedDate.getTime())
    ? new Intl.DateTimeFormat("en", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(updatedDate)
    : null;

function makeWeeks(activity: LeetCodeActivityDay[]) {
  const leadingDays = new Date(`${activity[0].date}T00:00:00.000Z`).getUTCDay();
  const trailingDays = (7 - ((leadingDays + activity.length) % 7)) % 7;
  const paddedDays: (LeetCodeActivityDay | null)[] = [
    ...Array.from({ length: leadingDays }, () => null),
    ...activity,
    ...Array.from({ length: trailingDays }, () => null),
  ];

  const weeks = Array.from(
    { length: paddedDays.length / 7 },
    (_, weekIndex) => paddedDays.slice(weekIndex * 7, weekIndex * 7 + 7),
  );
  const monthLabels = new Map<number, string>();

  weeks.forEach((week, weekIndex) => {
    const firstDay = week.find((day): day is LeetCodeActivityDay => day !== null);
    if (!firstDay) return;

    const monthStart = week.find(
      (day): day is LeetCodeActivityDay => day !== null && day.date.endsWith("-01"),
    );
    if (monthStart || weekIndex === 0) {
      const labelDay = monthStart ?? firstDay;
      const date = new Date(`${labelDay.date}T00:00:00.000Z`);
      monthLabels.set(
        weekIndex,
        new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date),
      );
    }
  });

  return { weeks, monthLabels };
}

function ActivityHeatmap({ activity }: { activity: LeetCodeActivityDay[] }) {
  const { weeks, monthLabels } = makeWeeks(activity);
  const gridColumns = `repeat(${weeks.length}, minmax(0, 1fr))`;
  const gridMinWidth = `${weeks.length * 10 + (weeks.length - 1) * 3}px`;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium">Submission activity</p>
        <span className="text-xs text-muted-foreground">Last 365 days</span>
      </div>

      <div
        className="overflow-x-auto rounded-lg border border-border/60 bg-background/30 p-3"
        role="region"
        tabIndex={0}
        aria-label="LeetCode submissions over the last 365 days. Scroll horizontally to view the full calendar."
      >
        <div className="w-full space-y-1.5" style={{ minWidth: gridMinWidth }}>
          <div
            className="grid w-full gap-x-[3px]"
            style={{ gridTemplateColumns: gridColumns }}
            aria-hidden="true"
          >
            {weeks.map((_, weekIndex) => (
              <span
                key={weekIndex}
                className="whitespace-nowrap text-[10px] leading-3 text-muted-foreground"
              >
                {monthLabels.get(weekIndex) ?? ""}
              </span>
            ))}
          </div>

          <div
            className="grid w-full gap-x-[3px]"
            style={{ gridTemplateColumns: gridColumns }}
          >
            {weeks.map((week, weekIndex) => (
              <div
                key={weekIndex}
                className="grid justify-items-center gap-y-[3px]"
                style={{ gridTemplateRows: "repeat(7, 10px)" }}
              >
                {week.map((day, dayIndex) => {
                  if (!day) {
                    return (
                      <span
                        key={`empty-${weekIndex}-${dayIndex}`}
                        aria-hidden="true"
                        className="size-[10px] rounded-[2px] border border-transparent bg-transparent"
                        style={{ width: 10, height: 10 }}
                      />
                    );
                  }

                  const count = normalizeSubmissionCount(day.count);
                  const label = `${day.date}: ${count} ${count === 1 ? "submission" : "submissions"}`;
                  return (
                    <span
                      key={day.date}
                      role="img"
                      title={label}
                      aria-label={label}
                      className="size-[10px] rounded-[2px] border border-border/70"
                      style={{
                        width: 10,
                        height: 10,
                        backgroundColor: getActivityColor(count),
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 text-[10px] text-muted-foreground" aria-hidden="true">
        <span>Less</span>
        <span
          className="size-[10px] rounded-[2px] border border-border/70"
          style={{ backgroundColor: zeroActivityColor }}
        />
        {activityColors.map((color) => (
          <span
            key={color}
            className="size-[10px] rounded-[2px] border border-border/70"
            style={{ backgroundColor: color }}
          />
        ))}
        <span>More</span>
      </div>
    </div>
  );
}

function LeetCodeTile() {
  const activity = Array.isArray(leetCodeStats.activity)
    ? leetCodeStats.activity
    : null;

  return (
    <div className={cn(tileBase, "mx-auto w-full max-w-3xl gap-6 p-5 sm:p-7")}>
      <a
        href={`https://leetcode.com/u/${leetCodeStats.username}/`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`View ${leetCodeStats.username}'s LeetCode profile`}
        className="flex items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Avatar className="size-11 rounded-lg border border-border bg-background/50">
          <AvatarImage
            src={leetCodeStats.avatarUrl ?? undefined}
            alt={`${leetCodeStats.username} profile avatar`}
          />
          <AvatarFallback className="rounded-lg text-sm font-semibold text-primary">
            {leetCodeStats.username.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>

        <div className="min-w-0">
          <p className="text-lg font-semibold">LeetCode</p>
          <p className="text-xs text-muted-foreground">@{leetCodeStats.username}</p>
        </div>
        <span className="ml-auto text-xs text-muted-foreground">View profile ↗</span>
      </a>

      <div className="grid grid-cols-2 gap-4 border-y border-border/60 py-4">
        <div>
          <p className="text-3xl font-bold tabular-nums">
            {leetCodeStats.totalSolved ?? "—"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {leetCodeStats.totalSolved === null
              ? "Problems solved unavailable"
              : "Problems Solved"}
          </p>
        </div>

        <div>
          <p className="text-3xl font-bold tabular-nums">
            {leetCodeStats.ranking === null
              ? "—"
              : leetCodeStats.ranking.toLocaleString()}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {leetCodeStats.ranking === null ? "Global rank unavailable" : "Global Rank"}
          </p>
        </div>
      </div>

      {activity ? (
        <ActivityHeatmap activity={activity} />
      ) : (
        <p className="rounded-lg border border-border/60 bg-background/30 p-4 text-sm text-muted-foreground">
          Submission activity is temporarily unavailable.
        </p>
      )}

      <p className="mt-auto text-xs text-muted-foreground">
        Build-time snapshot
        {formattedUpdatedDate ? ` · Updated ${formattedUpdatedDate}` : " · Statistics unavailable"}
      </p>
    </div>
  );
}

export default function BentoGrid() {
  return (
    <div className="grid grid-cols-1 items-stretch gap-3">
      <LeetCodeTile />
    </div>
  );
}
