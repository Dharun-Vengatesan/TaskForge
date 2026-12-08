export interface ParsedCronField {
  values: Set<number>;
}

export interface ParsedCron {
  minute: Set<number>;
  hour: Set<number>;
  dayOfMonth: Set<number>;
  month: Set<number>;
  dayOfWeek: Set<number>;
}

function parseField(token: string, min: number, max: number, label: string): Set<number> {
  const result = new Set<number>();
  const parts = token.split(",");

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) {
      throw new Error(`Empty cron segment in ${label}`);
    }

    const [rangePart, stepPart, ...extra] = trimmed.split("/");
    if (extra.length > 0 || !rangePart) {
      throw new Error(`Invalid cron segment "${trimmed}" in ${label}`);
    }

    let step = 1;
    if (stepPart !== undefined) {
      step = Number(stepPart);
      if (!Number.isInteger(step) || step < 1) {
        throw new Error(`Invalid cron step "${stepPart}" in ${label}`);
      }
    }

    let start = min;
    let end = max;

    if (rangePart !== "*") {
      if (rangePart.includes("-")) {
        const [rawStart, rawEnd, ...rest] = rangePart.split("-");
        if (rest.length > 0 || !rawStart || !rawEnd) {
          throw new Error(`Invalid cron range "${rangePart}" in ${label}`);
        }
        start = Number(rawStart);
        end = Number(rawEnd);
      } else {
        start = Number(rangePart);
        end = stepPart !== undefined ? max : start;
      }

      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < min ||
        end > max ||
        start > end
      ) {
        throw new Error(`Cron value "${rangePart}" out of range [${min}..${max}] in ${label}`);
      }
    }

    for (let v = start; v <= end; v += step) {
      result.add(v);
    }
  }

  if (result.size === 0) {
    throw new Error(`Cron field ${label} produced no matching values`);
  }
  return result;
}

/**
 * Validate whether an IANA timezone string is supported by Intl.DateTimeFormat.
 */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Parse a standard 5-field cron expression: `minute hour dayOfMonth month dayOfWeek`.
 */
export function parseCronExpression(expression: string): ParsedCron {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(
      `Cron expression must have exactly 5 fields (minute hour dayOfMonth month dayOfWeek), got ${fields.length}`,
    );
  }

  const [m, h, dom, mon, dow] = fields as [string, string, string, string, string];
  const dayOfWeekRaw = parseField(dow, 0, 7, "dayOfWeek");
  if (dayOfWeekRaw.has(7)) {
    dayOfWeekRaw.delete(7);
    dayOfWeekRaw.add(0);
  }

  return {
    minute: parseField(m, 0, 59, "minute"),
    hour: parseField(h, 0, 23, "hour"),
    dayOfMonth: parseField(dom, 1, 31, "dayOfMonth"),
    month: parseField(mon, 1, 12, "month"),
    dayOfWeek: dayOfWeekRaw,
  };
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getZonedParts(date: Date, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(date);
  let minute = 0;
  let hour = 0;
  let day = 1;
  let month = 1;
  let weekday = 0;

  for (const part of parts) {
    if (part.type === "minute") minute = Number(part.value);
    else if (part.type === "hour") hour = Number(part.value) % 24;
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "weekday") weekday = WEEKDAY_MAP[part.value] ?? 0;
  }

  return { minute, hour, day, month, weekday };
}

/**
 * Compute the next UTC Date matching `expression` in `timeZone` strictly after `fromDate`.
 */
export function computeNextCronDate(
  expression: string,
  fromDate: Date = new Date(),
  timeZone = "UTC",
): Date {
  if (!isValidTimeZone(timeZone)) {
    throw new Error(`Invalid IANA timezone: ${timeZone}`);
  }

  const parsed = parseCronExpression(expression);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    weekday: "short",
  });

  // Start checking from the next whole minute
  const startMs = Math.floor(fromDate.getTime() / 60_000) * 60_000 + 60_000;
  const maxIterations = 366 * 24 * 60; // 1 year cap

  for (let i = 0; i < maxIterations; i += 1) {
    const candidate = new Date(startMs + i * 60_000);
    const z = getZonedParts(candidate, formatter);
    if (
      parsed.minute.has(z.minute) &&
      parsed.hour.has(z.hour) &&
      parsed.dayOfMonth.has(z.day) &&
      parsed.month.has(z.month) &&
      parsed.dayOfWeek.has(z.weekday)
    ) {
      return candidate;
    }
  }

  throw new Error(`No matching run time found within 366 days for cron "${expression}"`);
}
