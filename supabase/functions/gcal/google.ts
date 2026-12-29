// Turns the planner's calendar calls into Google Calendar API requests. Pure, so it can be tested alone.
const API = "https://www.googleapis.com/calendar/v3";
type In = Record<string, unknown>;
export type Req = { method: string; url: string; body?: unknown };

const s = (v: unknown) => (typeof v === "string" ? v : "");
const cal = (i: In) => `${API}/calendars/${encodeURIComponent(s(i.calendarId) || "primary")}/events`;

// "2027-01-15T14:00:00" in a time zone, or a whole day
function when(t: unknown, allDay: boolean, timeZone: string) {
  const v = s(t);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) throw new Error("bad_time");
  return allDay ? { date: v.slice(0, 10), dateTime: null, timeZone: null } : { dateTime: v, timeZone, date: null };
}

// The offset of a zone at a local time, so that the ends of a range mean her midnight and not UTC's
export function toInstant(local: string, zone: string): string {
  const utc = Date.parse(local.slice(0, 19) + "Z");
  const p: Record<string, number> = {};
  for (const { type, value } of new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(utc))) p[type] = +value;
  return new Date(utc - (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utc)).toISOString();
}

export function build(tool: string, i: In): Req {
  const zone = s(i.timeZone) || "Europe/Madrid";
  const id = () => { if (!s(i.eventId)) throw new Error("bad_id"); return encodeURIComponent(s(i.eventId)); };
  switch (tool) {
    case "list_calendars":
      return { method: "GET", url: `${API}/users/me/calendarList?maxResults=100` };
    case "list_events": {
      const q = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: String(Math.min(250, Number(i.pageSize) || 100)), timeZone: zone, timeMin: toInstant(s(i.startTime), zone), timeMax: toInstant(s(i.endTime), zone) });
      if (i.pageToken) q.set("pageToken", s(i.pageToken));
      return { method: "GET", url: `${cal(i)}?${q}` };
    }
    case "create_event":
    case "update_event": {
      const all = i.allDay === true, body: In = {};
      if (typeof i.summary === "string") body.summary = i.summary.slice(0, 500);
      if (i.startTime) { body.start = when(i.startTime, all, zone); body.end = when(i.endTime, all, zone); }
      return tool === "create_event" ? { method: "POST", url: cal(i), body } : { method: "PATCH", url: `${cal(i)}/${id()}`, body };
    }
    case "delete_event":
      return { method: "DELETE", url: `${cal(i)}/${id()}` };
  }
  throw new Error("bad_tool");
}

// Only what the planner shows goes back to the browser
// deno-lint-ignore no-explicit-any
const slim = (e: any) => ({ id: e.id, status: e.status, summary: e.summary, start: e.start, end: e.end, organizer: { self: e.organizer?.self === true, email: e.organizer?.email }, attendees: e.attendees?.length ? [{}] : undefined });
// deno-lint-ignore no-explicit-any
export function shape(tool: string, d: any) {
  if (tool === "list_calendars") return { calendars: (d.items || []).filter((c: any) => c.selected !== false || c.primary).map((c: any) => ({ id: c.id, summary: c.summary })) };
  if (tool === "list_events") return { events: (d.items || []).filter((e: any) => !["workingLocation", "birthday"].includes(e.eventType)).map(slim), nextPageToken: d.nextPageToken };
  if (tool === "delete_event") return {};
  return slim(d);
}
