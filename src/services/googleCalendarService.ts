export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  description?: string;
  primary?: boolean;
  backgroundColor?: string;
  foregroundColor?: string;
  accessRole?: 'freeBusyReader' | 'reader' | 'writer' | 'owner';
  timeZone?: string;
}

export interface GoogleCalendarEventDateTime {
  date?: string; // YYYY-MM-DD (all-day)
  dateTime?: string; // RFC3339
  timeZone?: string;
}

export interface GoogleCalendarEvent {
  id: string;
  status?: string;
  htmlLink?: string;
  summary?: string;
  description?: string;
  location?: string;
  start: GoogleCalendarEventDateTime;
  end: GoogleCalendarEventDateTime;
  creator?: { email?: string; displayName?: string };
  organizer?: { email?: string; displayName?: string };
  updated?: string;
}

export interface CalendarEventDraft {
  summary: string;
  description?: string;
  location?: string;
  allDay: boolean;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive in UI; converted to exclusive for all-day Google API)
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
  timeZone?: string;
}

export class CalendarApiError extends Error {
  status: number;
  isAuthError: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'CalendarApiError';
    this.status = status;
    this.isAuthError = status === 401 || status === 403;
  }
}

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';

function parseGoogleApiError(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string; status?: string };
    };
    const msg = parsed?.error?.message;
    if (status === 401) {
      return 'Sesi akses Google Calendar telah berakhir. Silakan hubungkan ulang akun Google Anda.';
    }
    if (status === 403) {
      return msg
        ? `Izin Google Calendar belum mencukupi: ${msg}`
        : 'Izin akses Google Calendar ditolak. Hubungkan ulang dan setujui izin kalender.';
    }
    if (msg) return msg;
  } catch {
    // Non-JSON response
  }
  if (status === 401) {
    return 'Sesi akses Google Calendar telah berakhir. Silakan hubungkan ulang akun Google Anda.';
  }
  return `Gagal berkomunikasi dengan Google Calendar API (HTTP ${status}).`;
}

async function calendarFetch<T>(
  token: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${CALENDAR_API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new CalendarApiError(parseGoogleApiError(res.status, text), res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

function addOneDayIso(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return dateStr;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1));
  return d.toISOString().slice(0, 10);
}

function buildEventRequestBody(draft: CalendarEventDraft) {
  const tz = draft.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
  if (draft.allDay) {
    const startDate = draft.startDate;
    const inclusiveEnd = draft.endDate && draft.endDate >= startDate ? draft.endDate : startDate;
    return {
      summary: draft.summary.trim(),
      description: draft.description?.trim() || undefined,
      location: draft.location?.trim() || undefined,
      start: { date: startDate },
      end: { date: addOneDayIso(inclusiveEnd) },
    };
  }

  const startTime = draft.startTime || '08:00';
  const endTime = draft.endTime || '09:00';
  const startLocal = new Date(`${draft.startDate}T${startTime}:00`);
  const endDateVal = draft.endDate && draft.endDate >= draft.startDate ? draft.endDate : draft.startDate;
  let endLocal = new Date(`${endDateVal}T${endTime}:00`);
  if (Number.isNaN(endLocal.getTime()) || endLocal <= startLocal) {
    endLocal = new Date(startLocal.getTime() + 60 * 60 * 1000);
  }

  return {
    summary: draft.summary.trim(),
    description: draft.description?.trim() || undefined,
    location: draft.location?.trim() || undefined,
    start: {
      dateTime: startLocal.toISOString(),
      timeZone: tz,
    },
    end: {
      dateTime: endLocal.toISOString(),
      timeZone: tz,
    },
  };
}

export async function listCalendars(token: string): Promise<GoogleCalendarSummary[]> {
  const data = await calendarFetch<{ items?: GoogleCalendarSummary[] }>(
    token,
    '/users/me/calendarList?minAccessRole=reader&showHidden=false'
  );
  const items = data.items || [];
  return [...items].sort((a, b) => {
    if (a.primary && !b.primary) return -1;
    if (!a.primary && b.primary) return 1;
    return (a.summary || '').localeCompare(b.summary || '');
  });
}

export async function getPrimaryTimezone(token: string): Promise<string> {
  try {
    const data = await calendarFetch<{ value?: string }>(token, '/users/me/settings/timezone');
    return data.value || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
  } catch {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
  }
}

export async function listCalendarEvents(
  token: string,
  calendarId: string,
  options: {
    timeMin: string;
    timeMax: string;
    q?: string;
    maxResults?: number;
  }
): Promise<GoogleCalendarEvent[]> {
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: options.timeMin,
    timeMax: options.timeMax,
    maxResults: String(options.maxResults ?? 200),
  });
  if (options.q && options.q.trim()) {
    params.set('q', options.q.trim());
  }

  const encodedId = encodeURIComponent(calendarId);
  const data = await calendarFetch<{ items?: GoogleCalendarEvent[] }>(
    token,
    `/calendars/${encodedId}/events?${params.toString()}`
  );
  return (data.items || []).filter((ev) => ev.status !== 'cancelled');
}

export async function createCalendarEvent(
  token: string,
  calendarId: string,
  draft: CalendarEventDraft
): Promise<GoogleCalendarEvent> {
  const encodedId = encodeURIComponent(calendarId);
  return calendarFetch<GoogleCalendarEvent>(token, `/calendars/${encodedId}/events`, {
    method: 'POST',
    body: JSON.stringify(buildEventRequestBody(draft)),
  });
}

export async function updateCalendarEvent(
  token: string,
  calendarId: string,
  eventId: string,
  draft: CalendarEventDraft
): Promise<GoogleCalendarEvent> {
  const encodedCal = encodeURIComponent(calendarId);
  const encodedEv = encodeURIComponent(eventId);
  return calendarFetch<GoogleCalendarEvent>(
    token,
    `/calendars/${encodedCal}/events/${encodedEv}`,
    {
      method: 'PATCH',
      body: JSON.stringify(buildEventRequestBody(draft)),
    }
  );
}

export async function deleteCalendarEvent(
  token: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  const encodedCal = encodeURIComponent(calendarId);
  const encodedEv = encodeURIComponent(eventId);
  await calendarFetch<void>(token, `/calendars/${encodedCal}/events/${encodedEv}`, {
    method: 'DELETE',
  });
}

export async function createSecondaryCalendar(
  token: string,
  summary: string,
  description: string,
  timeZone: string
): Promise<GoogleCalendarSummary> {
  return calendarFetch<GoogleCalendarSummary>(token, '/calendars', {
    method: 'POST',
    body: JSON.stringify({
      summary: summary.trim(),
      description: description.trim(),
      timeZone: timeZone || 'Asia/Jakarta',
    }),
  });
}
