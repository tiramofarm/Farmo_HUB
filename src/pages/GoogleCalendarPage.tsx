import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FolderPlus,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Role, WorkspaceData } from '../types';
import {
  CalendarApiError,
  createCalendarEvent,
  createSecondaryCalendar,
  deleteCalendarEvent,
  getPrimaryTimezone,
  listCalendarEvents,
  listCalendars,
  updateCalendarEvent,
  type CalendarEventDraft,
  type GoogleCalendarEvent,
  type GoogleCalendarSummary,
} from '../services/googleCalendarService';
import { Modal } from '../components/Modal';
import { CardListSkeleton } from '../components/SkeletonShimmer';
import { notify } from '../components/ToastHost';

interface GoogleCalendarPageProps {
  data: WorkspaceData;
  role: Role;
  accessToken: string | null;
  connecting: boolean;
  onConnectGoogle: () => Promise<string | null>;
  onInvalidateToken: () => void;
}

interface FarmSyncCandidate {
  id: string;
  source: 'Pre-Order' | 'Afkir Baglog' | 'Servis Inventaris' | 'SOP Harian';
  title: string;
  date: string;
  allDay: boolean;
  startTime?: string;
  endTime?: string;
  description: string;
  location: string;
}

type PendingConfirmation =
  | {
      kind: 'create_event';
      calendarName: string;
      draft: CalendarEventDraft;
    }
  | {
      kind: 'update_event';
      calendarName: string;
      eventId: string;
      originalTitle: string;
      draft: CalendarEventDraft;
    }
  | {
      kind: 'delete_event';
      calendarName: string;
      event: GoogleCalendarEvent;
    }
  | {
      kind: 'create_calendar';
      summary: string;
      description: string;
      timeZone: string;
    }
  | {
      kind: 'bulk_sync';
      calendarName: string;
      items: FarmSyncCandidate[];
    };

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const WEEKDAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function toLocalIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getEventDateKey(ev: GoogleCalendarEvent): string {
  if (ev.start?.date) return ev.start.date.slice(0, 10);
  if (ev.start?.dateTime) {
    const dt = new Date(ev.start.dateTime);
    if (!Number.isNaN(dt.getTime())) return toLocalIsoDate(dt);
    return ev.start.dateTime.slice(0, 10);
  }
  return '';
}

function formatEventTimeLabel(ev: GoogleCalendarEvent): string {
  if (ev.start?.date && !ev.start?.dateTime) {
    return 'Seharian';
  }
  const startDt = ev.start?.dateTime ? new Date(ev.start.dateTime) : null;
  const endDt = ev.end?.dateTime ? new Date(ev.end.dateTime) : null;
  if (!startDt || Number.isNaN(startDt.getTime())) return 'Waktu belum diatur';
  const fmt = (d: Date) =>
    d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (endDt && !Number.isNaN(endDt.getTime())) {
    return `${fmt(startDt)} – ${fmt(endDt)} WIB`;
  }
  return `${fmt(startDt)} WIB`;
}

function formatDateReadableID(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return `${d} ${MONTH_NAMES_ID[m - 1] || ''} ${y}`;
}

function extractTimeHHmm(dateTime?: string): string {
  if (!dateTime) return '08:00';
  const dt = new Date(dateTime);
  if (Number.isNaN(dt.getTime())) return '08:00';
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

function subtractOneDayIso(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return dateStr;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1));
  return d.toISOString().slice(0, 10);
}

function parseSopTime(scheduleTime: string): { start: string; end: string } {
  const match = scheduleTime.match(/(\d{1,2})[:.](\d{2})/);
  if (!match) return { start: '07:00', end: '08:00' };
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  const endH = Math.min(23, h + 1);
  return {
    start: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    end: `${String(endH).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
  };
}

function GoogleLogoSvg() {
  return (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function GoogleCalendarPage({
  data,
  role,
  accessToken,
  connecting,
  onConnectGoogle,
  onInvalidateToken,
}: GoogleCalendarPageProps) {
  const today = useMemo(() => new Date(), []);
  const todayIso = useMemo(() => toLocalIsoDate(today), [today]);

  const [calendars, setCalendars] = useState<GoogleCalendarSummary[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState<string>('primary');
  const [userTimeZone, setUserTimeZone] = useState<string>(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta'
  );
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([]);
  const [loadingCalendars, setLoadingCalendars] = useState(false);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [apiError, setApiError] = useState<{ message: string; needsReauth: boolean } | null>(null);

  const [viewMode, setViewMode] = useState<'agenda' | 'month'>('agenda');
  const [cursorYear, setCursorYear] = useState(today.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(today.getMonth()); // 0..11
  const [selectedDayIso, setSelectedDayIso] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Event editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<GoogleCalendarEvent | null>(null);
  const [draft, setDraft] = useState<CalendarEventDraft>({
    summary: '',
    description: '',
    location: data.tenant.farmName || '',
    allDay: false,
    startDate: todayIso,
    endDate: todayIso,
    startTime: '08:00',
    endTime: '09:00',
    timeZone: userTimeZone,
  });

  // Secondary calendar creation modal
  const [newCalOpen, setNewCalOpen] = useState(false);
  const [newCalName, setNewCalName] = useState(`FamoHUB — ${data.tenant.farmName}`);
  const [newCalDesc, setNewCalDesc] = useState(
    `Jadwal operasional budidaya, pengiriman pre-order, dan perawatan kumbung ${data.tenant.farmName}.`
  );

  // Selected farm sync items
  const [selectedSyncIds, setSelectedSyncIds] = useState<Record<string, boolean>>({});

  // Mandatory explicit confirmation state before any write/delete to Google Calendar
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [executingMutation, setExecutingMutation] = useState(false);

  const canWriteSelectedCalendar = useMemo(() => {
    const active = calendars.find((c) => c.id === selectedCalendarId);
    if (!active) return role !== 'investor';
    return active.accessRole === 'owner' || active.accessRole === 'writer';
  }, [calendars, selectedCalendarId, role]);

  const activeCalendarName = useMemo(() => {
    const active = calendars.find((c) => c.id === selectedCalendarId);
    if (!active) return 'Kalender Utama';
    return active.primary ? `${active.summary} (Utama)` : active.summary;
  }, [calendars, selectedCalendarId]);

  // Build real FamoHUB schedule candidates from workspace data (zero fake data)
  const farmSyncCandidates = useMemo<FarmSyncCandidate[]>(() => {
    const farmLoc = data.settings.farmAddress
      ? `${data.tenant.farmName} — ${data.settings.farmAddress}`
      : data.tenant.farmName;
    const list: FarmSyncCandidate[] = [];

    data.preOrders
      .filter((po) => po.status === 'terjadwal' && po.deliveryDate)
      .forEach((po) => {
        list.push({
          id: `po-${po.id}`,
          source: 'Pre-Order',
          title: `[Kirim Jamur] ${po.customerName} (${po.qtyKg} kg ${po.grade})`,
          date: po.deliveryDate,
          allDay: true,
          description: `Jadwal pengiriman Pre-Order FamoHUB.\nPelanggan: ${po.customerName}\nGrade: ${po.grade}\nVolume: ${po.qtyKg} kg\nCatatan: ${po.notes || '-'}`,
          location: farmLoc,
        });
      });

    data.baglogBatches
      .filter((b) => b.status !== 'afkir' && b.estimatedAfkirDate)
      .forEach((b) => {
        list.push({
          id: `baglog-${b.id}`,
          source: 'Afkir Baglog',
          title: `[Estimasi Afkir] Batch ${b.code} (Rak ${b.rackCode})`,
          date: b.estimatedAfkirDate,
          allDay: true,
          description: `Estimasi tanggal afkir batch baglog FamoHUB.\nKode Batch: ${b.code}\nRak: ${b.rackCode}\nJumlah: ${b.baglogCount} baglog\nSiklus: ${b.cycleId}\nCatatan: ${b.notes || '-'}`,
          location: farmLoc,
        });
      });

    data.inventoryItems
      .filter((inv) => inv.nextServiceDate)
      .forEach((inv) => {
        list.push({
          id: `inv-${inv.id}`,
          source: 'Servis Inventaris',
          title: `[Servis Alat] ${inv.name} (${inv.code})`,
          date: inv.nextServiceDate,
          allDay: true,
          description: `Jadwal perawatan/servis inventaris FamoHUB.\nItem: ${inv.name}\nKategori: ${inv.category}\nCatatan: ${inv.notes || '-'}`,
          location: farmLoc,
        });
      });

    data.sopTasks
      .filter((sop) => sop.active)
      .forEach((sop) => {
        const times = parseSopTime(sop.scheduleTime || '07:00');
        list.push({
          id: `sop-${sop.id}`,
          source: 'SOP Harian',
          title: `[SOP ${sop.category}] ${sop.title}`,
          date: todayIso,
          allDay: false,
          startTime: times.start,
          endTime: times.end,
          description: `Tugas SOP Kumbung FamoHUB.\nKategori: ${sop.category}\nPIC: ${sop.assignedTo || '-'}\nJadwal: ${sop.scheduleTime}\nCatatan: ${sop.notes || '-'}`,
          location: farmLoc,
        });
      });

    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [data, todayIso]);

  const handleApiError = useCallback(
    (err: unknown, fallbackMessage: string) => {
      if (err instanceof CalendarApiError && err.isAuthError) {
        setApiError({ message: err.message, needsReauth: true });
        if (err.status === 401) {
          onInvalidateToken();
        }
        notify.error(err.message);
        return;
      }
      const msg = err instanceof Error ? err.message : fallbackMessage;
      setApiError({ message: msg, needsReauth: false });
      notify.error(msg);
    },
    [onInvalidateToken]
  );

  // Load user's real Google Calendar list & timezone on token availability
  const loadCalendarMetadata = useCallback(
    async (token: string) => {
      setLoadingCalendars(true);
      setApiError(null);
      try {
        const [calList, tz] = await Promise.all([
          listCalendars(token),
          getPrimaryTimezone(token),
        ]);
        setCalendars(calList);
        setUserTimeZone(tz);
        if (calList.length > 0) {
          const exists = calList.some((c) => c.id === selectedCalendarId);
          if (!exists) {
            const primary = calList.find((c) => c.primary) || calList[0];
            setSelectedCalendarId(primary.id);
          }
        }
      } catch (err) {
        handleApiError(err, 'Gagal memuat daftar Google Calendar.');
      } finally {
        setLoadingCalendars(false);
      }
    },
    [handleApiError, selectedCalendarId]
  );

  // Load real events for the active month window
  const loadMonthEvents = useCallback(
    async (token: string, calendarId: string, year: number, month: number) => {
      setLoadingEvents(true);
      setApiError(null);
      try {
        const startOfMonth = new Date(year, month, 1, 0, 0, 0);
        const endOfMonth = new Date(year, month + 1, 0, 23, 59, 59);
        const list = await listCalendarEvents(token, calendarId, {
          timeMin: startOfMonth.toISOString(),
          timeMax: endOfMonth.toISOString(),
          maxResults: 250,
        });
        setEvents(list);
      } catch (err) {
        handleApiError(err, 'Gagal memuat agenda dari Google Calendar.');
      } finally {
        setLoadingEvents(false);
      }
    },
    [handleApiError]
  );

  useEffect(() => {
    if (!accessToken) {
      setCalendars([]);
      setEvents([]);
      return;
    }
    void loadCalendarMetadata(accessToken);
  }, [accessToken, loadCalendarMetadata]);

  useEffect(() => {
    if (!accessToken || !selectedCalendarId) return;
    void loadMonthEvents(accessToken, selectedCalendarId, cursorYear, cursorMonth);
  }, [accessToken, selectedCalendarId, cursorYear, cursorMonth, loadMonthEvents]);

  const handlePrevMonth = () => {
    setSelectedDayIso('');
    if (cursorMonth === 0) {
      setCursorMonth(11);
      setCursorYear((y) => y - 1);
    } else {
      setCursorMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    setSelectedDayIso('');
    if (cursorMonth === 11) {
      setCursorMonth(0);
      setCursorYear((y) => y + 1);
    } else {
      setCursorMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    const now = new Date();
    setCursorYear(now.getFullYear());
    setCursorMonth(now.getMonth());
    setSelectedDayIso('');
  };

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (selectedDayIso && getEventDateKey(ev) !== selectedDayIso) return false;
      if (!q) return true;
      const hay = `${ev.summary || ''} ${ev.description || ''} ${ev.location || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [events, searchQuery, selectedDayIso]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, GoogleCalendarEvent[]>();
    events.forEach((ev) => {
      const key = getEventDateKey(ev);
      if (!key) return;
      const arr = map.get(key) || [];
      arr.push(ev);
      map.set(key, arr);
    });
    return map;
  }, [events]);

  const monthGridCells = useMemo(() => {
    const firstDay = new Date(cursorYear, cursorMonth, 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
    const cells: Array<{ iso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ iso: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${cursorYear}-${String(cursorMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ iso: null, dayNum: null });
    }
    return cells;
  }, [cursorYear, cursorMonth]);

  const openCreateModal = (defaultDate?: string) => {
    const targetDate = defaultDate || selectedDayIso || todayIso;
    setEditingEvent(null);
    setDraft({
      summary: '',
      description: '',
      location: data.tenant.farmName || '',
      allDay: false,
      startDate: targetDate,
      endDate: targetDate,
      startTime: '08:00',
      endTime: '09:00',
      timeZone: userTimeZone,
    });
    setEditorOpen(true);
  };

  const openEditModal = (ev: GoogleCalendarEvent) => {
    const isAllDay = Boolean(ev.start?.date && !ev.start?.dateTime);
    const startDate = getEventDateKey(ev) || todayIso;
    let endDate = startDate;
    if (isAllDay && ev.end?.date) {
      const inclusive = subtractOneDayIso(ev.end.date.slice(0, 10));
      endDate = inclusive >= startDate ? inclusive : startDate;
    } else if (ev.end?.dateTime) {
      const dt = new Date(ev.end.dateTime);
      if (!Number.isNaN(dt.getTime())) endDate = toLocalIsoDate(dt);
    }

    setEditingEvent(ev);
    setDraft({
      summary: ev.summary || '',
      description: ev.description || '',
      location: ev.location || '',
      allDay: isAllDay,
      startDate,
      endDate,
      startTime: extractTimeHHmm(ev.start?.dateTime),
      endTime: extractTimeHHmm(ev.end?.dateTime),
      timeZone: ev.start?.timeZone || userTimeZone,
    });
    setEditorOpen(true);
  };

  const handleRequestSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.summary.trim()) {
      notify.warning('Judul agenda wajib diisi.');
      return;
    }
    if (!draft.startDate) {
      notify.warning('Tanggal mulai wajib diisi.');
      return;
    }
    setEditorOpen(false);
    if (editingEvent) {
      setPendingConfirm({
        kind: 'update_event',
        calendarName: activeCalendarName,
        eventId: editingEvent.id,
        originalTitle: editingEvent.summary || '(Tanpa Judul)',
        draft: { ...draft, timeZone: userTimeZone },
      });
    } else {
      setPendingConfirm({
        kind: 'create_event',
        calendarName: activeCalendarName,
        draft: { ...draft, timeZone: userTimeZone },
      });
    }
  };

  const handleRequestCreateCalendar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCalName.trim()) {
      notify.warning('Nama kalender wajib diisi.');
      return;
    }
    setNewCalOpen(false);
    setPendingConfirm({
      kind: 'create_calendar',
      summary: newCalName.trim(),
      description: newCalDesc.trim(),
      timeZone: userTimeZone,
    });
  };

  const selectedSyncItems = useMemo(
    () => farmSyncCandidates.filter((item) => selectedSyncIds[item.id]),
    [farmSyncCandidates, selectedSyncIds]
  );

  const handleRequestBulkSync = () => {
    if (selectedSyncItems.length === 0) {
      notify.warning('Pilih minimal satu jadwal farm terlebih dahulu.');
      return;
    }
    setPendingConfirm({
      kind: 'bulk_sync',
      calendarName: activeCalendarName,
      items: selectedSyncItems,
    });
  };

  const executeConfirmedMutation = async () => {
    if (!pendingConfirm || !accessToken) return;
    setExecutingMutation(true);
    try {
      if (pendingConfirm.kind === 'create_event') {
        await createCalendarEvent(accessToken, selectedCalendarId, pendingConfirm.draft);
        notify.success(`Agenda "${pendingConfirm.draft.summary}" berhasil ditambahkan ke Google Calendar.`);
        await loadMonthEvents(accessToken, selectedCalendarId, cursorYear, cursorMonth);
      } else if (pendingConfirm.kind === 'update_event') {
        await updateCalendarEvent(
          accessToken,
          selectedCalendarId,
          pendingConfirm.eventId,
          pendingConfirm.draft
        );
        notify.success(`Agenda "${pendingConfirm.draft.summary}" berhasil diperbarui.`);
        await loadMonthEvents(accessToken, selectedCalendarId, cursorYear, cursorMonth);
      } else if (pendingConfirm.kind === 'delete_event') {
        await deleteCalendarEvent(accessToken, selectedCalendarId, pendingConfirm.event.id);
        notify.info(`Agenda "${pendingConfirm.event.summary || '(Tanpa Judul)'}" dihapus dari Google Calendar.`);
        await loadMonthEvents(accessToken, selectedCalendarId, cursorYear, cursorMonth);
      } else if (pendingConfirm.kind === 'create_calendar') {
        const created = await createSecondaryCalendar(
          accessToken,
          pendingConfirm.summary,
          pendingConfirm.description,
          pendingConfirm.timeZone
        );
        notify.success(`Kalender baru "${created.summary}" berhasil dibuat di Google Calendar.`);
        await loadCalendarMetadata(accessToken);
        setSelectedCalendarId(created.id);
      } else if (pendingConfirm.kind === 'bulk_sync') {
        let okCount = 0;
        for (const item of pendingConfirm.items) {
          await createCalendarEvent(accessToken, selectedCalendarId, {
            summary: item.title,
            description: item.description,
            location: item.location,
            allDay: item.allDay,
            startDate: item.date,
            endDate: item.date,
            startTime: item.startTime,
            endTime: item.endTime,
            timeZone: userTimeZone,
          });
          okCount += 1;
        }
        setSelectedSyncIds({});
        notify.success(`${okCount} jadwal farm berhasil disinkronkan ke ${pendingConfirm.calendarName}.`);
        await loadMonthEvents(accessToken, selectedCalendarId, cursorYear, cursorMonth);
      }
      setPendingConfirm(null);
    } catch (err) {
      handleApiError(err, 'Gagal menjalankan perubahan pada Google Calendar.');
    } finally {
      setExecutingMutation(false);
    }
  };

  // Signed-out / token-not-yet-granted connect screen (no mocked/fake data)
  if (!accessToken) {
    return (
      <div className="max-w-3xl mx-auto py-8">
        <div className="bg-white rounded-2xl border border-[#E3EAE5] shadow-sm overflow-hidden">
          <div className="bg-gradient-to-br from-[#0B3D2C] via-[#13533D] to-[#1A654B] px-6 py-8 text-white">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-medium mb-4">
              <CalendarDays className="w-3.5 h-3.5" />
              Integrasi Google Calendar
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Sinkronkan Jadwal Kumbung ke Google Calendar
            </h1>
            <p className="text-sm text-emerald-100/90 mt-2 max-w-xl leading-relaxed">
              Hubungkan akun Google Anda untuk melihat, membuat, memperbarui, dan menghapus agenda
              kalender secara langsung, serta mengirim jadwal pengiriman Pre-Order, estimasi afkir
              Baglog, servis alat, dan SOP harian dengan persetujuan Anda.
            </p>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {apiError && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{apiError.message}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <CalendarIcon className="w-5 h-5 text-[#0B3D2C] mb-2" />
                <div className="text-sm font-semibold text-slate-900">Agenda Real-Time</div>
                <p className="text-xs text-slate-600 mt-1">
                  Tampilkan seluruh kalender & agenda Google Calendar Anda dalam tampilan agenda atau bulanan.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <CalendarPlus className="w-5 h-5 text-[#0B3D2C] mb-2" />
                <div className="text-sm font-semibold text-slate-900">Sinkronisasi Jadwal Farm</div>
                <p className="text-xs text-slate-600 mt-1">
                  Dorong jadwal Pre-Order, estimasi afkir Baglog, servis inventaris, dan SOP ke kalender pilihan.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <FolderPlus className="w-5 h-5 text-[#0B3D2C] mb-2" />
                <div className="text-sm font-semibold text-slate-900">Kalender Khusus Farm</div>
                <p className="text-xs text-slate-600 mt-1">
                  Buat kalender sekunder khusus untuk {data.tenant.farmName} agar jadwal operasional tetap rapi.
                </p>
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                Token akses disimpan hanya di memori sesi aktif dan dibersihkan otomatis saat keluar.
              </p>
              <button
                type="button"
                disabled={connecting}
                onClick={() => void onConnectGoogle()}
                className="inline-flex items-center justify-center gap-3 px-5 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 hover:border-slate-400 text-slate-800 text-sm font-semibold shadow-sm transition-colors disabled:opacity-60 cursor-pointer shrink-0"
              >
                {connecting ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#0B3D2C]" />
                ) : (
                  <GoogleLogoSvg />
                )}
                <span>{connecting ? 'Menghubungkan...' : 'Sign in with Google'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl border border-[#E3EAE5] p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EDF3EF] text-[#0B3D2C] flex items-center justify-center">
                <CalendarDays className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900">Google Calendar Operasional</h1>
                <p className="text-xs text-slate-500">
                  Kelola jadwal kumbung & sinkronkan operasional {data.tenant.farmName} ({userTimeZone})
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Calendar picker */}
            <select
              aria-label="Pilih Google Calendar"
              value={selectedCalendarId}
              onChange={(e) => setSelectedCalendarId(e.target.value)}
              disabled={loadingCalendars}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B3D2C]/20"
            >
              {calendars.length === 0 ? (
                <option value="primary">Kalender Utama</option>
              ) : (
                calendars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.primary ? `${c.summary} (Utama)` : c.summary}
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              onClick={() => {
                if (accessToken) {
                  void loadCalendarMetadata(accessToken);
                  void loadMonthEvents(accessToken, selectedCalendarId, cursorYear, cursorMonth);
                }
              }}
              disabled={loadingEvents || loadingCalendars}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingEvents || loadingCalendars ? 'animate-spin' : ''}`}
              />
              Muat Ulang
            </button>

            <button
              type="button"
              onClick={() => setNewCalOpen(true)}
              className="h-9 px-3 rounded-xl border border-[#0B3D2C]/20 bg-[#EDF3EF] hover:bg-[#DFECE4] text-[#0B3D2C] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Buat Kalender Farm
            </button>

            {canWriteSelectedCalendar && (
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="h-9 px-3.5 rounded-xl bg-[#0B3D2C] hover:bg-[#092E21] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Agenda
              </button>
            )}
          </div>
        </div>

        {/* Month Navigation + View Switcher + Search */}
        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Bulan sebelumnya"
              className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-[140px] text-center text-sm font-semibold text-slate-900">
              {MONTH_NAMES_ID[cursorMonth]} {cursorYear}
            </div>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Bulan berikutnya"
              className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleJumpToday}
              className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Hari Ini
            </button>
            {selectedDayIso && (
              <button
                type="button"
                onClick={() => setSelectedDayIso('')}
                className="h-8 px-2.5 rounded-lg bg-[#EDF3EF] text-[#0B3D2C] text-xs font-medium cursor-pointer"
              >
                Filter: {formatDateReadableID(selectedDayIso)} ×
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari agenda..."
                className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B3D2C]/20"
              />
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setViewMode('agenda')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === 'agenda'
                    ? 'bg-white text-[#0B3D2C] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Agenda
              </button>
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === 'month'
                    ? 'bg-white text-[#0B3D2C] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bulanan
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Inline error / re-auth prompt */}
      {apiError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{apiError.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                accessToken &&
                void loadMonthEvents(accessToken, selectedCalendarId, cursorYear, cursorMonth)
              }
              className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              Coba Lagi
            </button>
            {apiError.needsReauth && (
              <button
                type="button"
                onClick={() => void onConnectGoogle()}
                className="px-3 py-1.5 rounded-lg bg-[#0B3D2C] text-white text-xs font-semibold hover:bg-[#092E21] cursor-pointer"
              >
                Hubungkan Ulang Google
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Live Google Calendar Events */}
        <div className="lg:col-span-8 space-y-4">
          {viewMode === 'month' && (
            <div className="bg-white rounded-2xl border border-[#E3EAE5] p-4 shadow-sm">
              <div className="grid grid-cols-7 gap-1 mb-2">
                {WEEKDAYS_ID.map((w) => (
                  <div
                    key={w}
                    className="text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500 py-1"
                  >
                    {w}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {monthGridCells.map((cell, idx) => {
                  if (!cell.iso || cell.dayNum === null) {
                    return <div key={`empty-${idx}`} className="h-20 rounded-xl bg-slate-50/50" />;
                  }
                  const dayEvents = eventsByDay.get(cell.iso) || [];
                  const isToday = cell.iso === todayIso;
                  const isSelected = cell.iso === selectedDayIso;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() =>
                        setSelectedDayIso((prev) => (prev === cell.iso ? '' : cell.iso!))
                      }
                      className={`h-20 rounded-xl border p-1.5 text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#0B3D2C] bg-[#EDF3EF]'
                          : isToday
                            ? 'border-emerald-300 bg-emerald-50/60'
                            : 'border-slate-100 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <span
                        className={`text-xs font-semibold ${
                          isToday ? 'text-[#0B3D2C]' : 'text-slate-700'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {dayEvents.length > 0 && (
                        <div className="space-y-0.5 overflow-hidden">
                          {dayEvents.slice(0, 2).map((ev) => (
                            <div
                              key={ev.id}
                              className="truncate text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#0B3D2C]/10 text-[#0B3D2C]"
                            >
                              {ev.summary || '(Tanpa Judul)'}
                            </div>
                          ))}
                          {dayEvents.length > 2 && (
                            <div className="text-[10px] font-medium text-slate-500 pl-1">
                              +{dayEvents.length - 2} lagi
                            </div>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Event List Card */}
          <div className="bg-white rounded-2xl border border-[#E3EAE5] shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="text-sm font-semibold text-slate-900">
                Daftar Agenda — {activeCalendarName}
              </div>
              <span className="text-xs font-medium text-slate-500">
                {loadingEvents ? 'Memuat...' : `${filteredEvents.length} agenda`}
              </span>
            </div>

            {loadingEvents ? (
              <div className="p-5">
                <CardListSkeleton count={3} />
              </div>
            ) : filteredEvents.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                  <CalendarIcon className="w-6 h-6" />
                </div>
                <div className="text-sm font-semibold text-slate-800">
                  Belum ada agenda pada periode ini
                </div>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  {selectedDayIso
                    ? `Tidak ada agenda pada ${formatDateReadableID(selectedDayIso)}.`
                    : `Belum ditemukan acara di ${activeCalendarName} untuk ${MONTH_NAMES_ID[cursorMonth]} ${cursorYear}.`}
                </p>
                {canWriteSelectedCalendar && (
                  <button
                    type="button"
                    onClick={() => openCreateModal(selectedDayIso || undefined)}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B3D2C] text-white text-xs font-semibold hover:bg-[#092E21] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Buat Agenda Pertama
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredEvents.map((ev) => {
                  const dateKey = getEventDateKey(ev);
                  return (
                    <div
                      key={ev.id}
                      className="px-5 py-4 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="w-12 shrink-0 rounded-xl bg-[#EDF3EF] border border-[#D4E3DA] py-1.5 text-center">
                          <div className="text-[10px] font-semibold uppercase text-[#0B3D2C]">
                            {dateKey ? MONTH_NAMES_ID[Number(dateKey.slice(5, 7)) - 1]?.slice(0, 3) : '—'}
                          </div>
                          <div className="text-base font-bold text-[#0B3D2C] leading-tight">
                            {dateKey ? Number(dateKey.slice(8, 10)) : '—'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 break-words">
                            {ev.summary || '(Tanpa Judul)'}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              {formatEventTimeLabel(ev)}
                            </span>
                            {ev.location && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                <span className="truncate max-w-[220px]">{ev.location}</span>
                              </span>
                            )}
                          </div>
                          {ev.description && (
                            <p className="mt-1.5 text-xs text-slate-600 line-clamp-2 whitespace-pre-line">
                              {ev.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
                        {ev.htmlLink && (
                          <a
                            href={ev.htmlLink}
                            target="_blank"
                            rel="noreferrer"
                            title="Buka di Google Calendar"
                            className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-[#0B3D2C] hover:border-[#0B3D2C]/30 transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {canWriteSelectedCalendar && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              title="Edit agenda"
                              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-[#0B3D2C] hover:border-[#0B3D2C]/30 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingConfirm({
                                  kind: 'delete_event',
                                  calendarName: activeCalendarName,
                                  event: ev,
                                })
                              }
                              title="Hapus agenda"
                              className="p-2 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Sync Real FamoHUB Farm Schedules to Google Calendar */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E3EAE5] shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sparkles className="w-4 h-4 text-[#0B3D2C]" />
              Sinkronisasi Jadwal Farm
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Pilih jadwal nyata dari workspace FamoHUB untuk dikirim ke Google Calendar.
            </p>
          </div>

          <div className="p-4 max-h-[460px] overflow-y-auto overscroll-contain space-y-2">
            {farmSyncCandidates.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Belum ada jadwal Pre-Order terjadwal, estimasi afkir Baglog, servis alat, atau SOP aktif di workspace ini.
              </div>
            ) : (
              farmSyncCandidates.map((item) => {
                const checked = Boolean(selectedSyncIds[item.id]);
                return (
                  <label
                    key={item.id}
                    className={`flex items-start gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                      checked
                        ? 'border-[#0B3D2C] bg-[#EDF3EF]/70'
                        : 'border-slate-200/80 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedSyncIds((prev) => ({
                          ...prev,
                          [item.id]: e.target.checked,
                        }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-[#0B3D2C] focus:ring-[#0B3D2C]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#0B3D2C]">
                          {item.source}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {formatDateReadableID(item.date)}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-slate-800 mt-0.5 break-words">
                        {item.title}
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>

          {farmSyncCandidates.length > 0 && canWriteSelectedCalendar && (
            <div className="px-4 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const allSelected = selectedSyncItems.length === farmSyncCandidates.length;
                  if (allSelected) {
                    setSelectedSyncIds({});
                  } else {
                    const next: Record<string, boolean> = {};
                    farmSyncCandidates.forEach((c) => {
                      next[c.id] = true;
                    });
                    setSelectedSyncIds(next);
                  }
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                {selectedSyncItems.length === farmSyncCandidates.length
                  ? 'Batal Pilih Semua'
                  : 'Pilih Semua'}
              </button>
              <button
                type="button"
                disabled={selectedSyncItems.length === 0}
                onClick={handleRequestBulkSync}
                className="px-3.5 py-2 rounded-xl bg-[#0B3D2C] hover:bg-[#092E21] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                Kirim ({selectedSyncItems.length})
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Event Form Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingEvent ? 'Edit Agenda Google Calendar' : 'Tambah Agenda Google Calendar'}
        subtitle={`Target kalender: ${activeCalendarName}`}
      >
        <form onSubmit={handleRequestSaveEvent} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Judul Agenda *
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={draft.summary}
              onChange={(e) => setDraft((d) => ({ ...d, summary: e.target.value }))}
              placeholder="Contoh: Panen Raya Kumbung 1 / Pengiriman Bandar"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B3D2C]/20"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.allDay}
              onChange={(e) => setDraft((d) => ({ ...d, allDay: e.target.checked }))}
              className="rounded border-slate-300 text-[#0B3D2C]"
            />
            Acara seharian (All-day event)
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Mulai *
              </label>
              <input
                type="date"
                required
                value={draft.startDate}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    startDate: e.target.value,
                    endDate: d.endDate < e.target.value ? e.target.value : d.endDate,
                  }))
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Selesai *
              </label>
              <input
                type="date"
                required
                min={draft.startDate}
                value={draft.endDate}
                onChange={(e) => setDraft((d) => ({ ...d, endDate: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          {!draft.allDay && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jam Mulai
                </label>
                <input
                  type="time"
                  value={draft.startTime || '08:00'}
                  onChange={(e) => setDraft((d) => ({ ...d, startTime: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jam Selesai
                </label>
                <input
                  type="time"
                  value={draft.endTime || '09:00'}
                  onChange={(e) => setDraft((d) => ({ ...d, endTime: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Lokasi</label>
            <input
              type="text"
              maxLength={200}
              value={draft.location || ''}
              onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))}
              placeholder="Alamat kumbung atau titik kirim"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi</label>
            <textarea
              rows={3}
              maxLength={1000}
              value={draft.description || ''}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
              placeholder="Catatan tambahan, PIC lapangan, atau detail pengiriman..."
              className="w-full p-3 rounded-xl border border-slate-200 text-sm resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#0B3D2C] hover:bg-[#092E21] text-white text-xs font-semibold cursor-pointer"
            >
              Lanjut ke Konfirmasi
            </button>
          </div>
        </form>
      </Modal>

      {/* Create Secondary Calendar Modal */}
      <Modal
        open={newCalOpen}
        onClose={() => setNewCalOpen(false)}
        title="Buat Kalender Farm Khusus"
        subtitle="Membuat kalender sekunder baru di akun Google Calendar Anda"
      >
        <form onSubmit={handleRequestCreateCalendar} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Kalender *
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={newCalName}
              onChange={(e) => setNewCalName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi</label>
            <textarea
              rows={3}
              maxLength={400}
              value={newCalDesc}
              onChange={(e) => setNewCalDesc(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-200 text-sm resize-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setNewCalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#0B3D2C] hover:bg-[#092E21] text-white text-xs font-semibold cursor-pointer"
            >
              Lanjut ke Konfirmasi
            </button>
          </div>
        </form>
      </Modal>

      {/* MANDATORY Explicit Confirmation Dialog before ANY Google Calendar mutation/deletion */}
      <Modal
        open={Boolean(pendingConfirm)}
        onClose={() => !executingMutation && setPendingConfirm(null)}
        title={
          pendingConfirm?.kind === 'delete_event'
            ? 'Konfirmasi Hapus Agenda Google Calendar'
            : pendingConfirm?.kind === 'update_event'
              ? 'Konfirmasi Ubah Agenda Google Calendar'
              : pendingConfirm?.kind === 'create_calendar'
                ? 'Konfirmasi Buat Kalender Baru'
                : pendingConfirm?.kind === 'bulk_sync'
                  ? `Konfirmasi Kirim ${pendingConfirm.items.length} Jadwal ke Google Calendar`
                  : 'Konfirmasi Tambah Agenda Google Calendar'
        }
      >
        {pendingConfirm && (
          <div className="space-y-4">
            {pendingConfirm.kind === 'delete_event' && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 space-y-1.5">
                <div className="font-semibold">
                  Hapus agenda &ldquo;{pendingConfirm.event.summary || '(Tanpa Judul)'}&rdquo;?
                </div>
                <p className="text-xs text-red-800">
                  Agenda pada tanggal {formatDateReadableID(getEventDateKey(pendingConfirm.event))} di
                  kalender <strong>{pendingConfirm.calendarName}</strong> akan dihapus permanen dari
                  Google Calendar Anda. Tindakan ini tidak dapat dibatalkan.
                </p>
              </div>
            )}

            {pendingConfirm.kind === 'create_event' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1.5">
                <div className="text-sm font-semibold text-slate-900">
                  {pendingConfirm.draft.summary}
                </div>
                <div>
                  Kalender tujuan: <strong>{pendingConfirm.calendarName}</strong>
                </div>
                <div>
                  Jadwal: <strong>{formatDateReadableID(pendingConfirm.draft.startDate)}</strong>
                  {pendingConfirm.draft.allDay
                    ? ' (Seharian)'
                    : ` • ${pendingConfirm.draft.startTime} – ${pendingConfirm.draft.endTime}`}
                </div>
                {pendingConfirm.draft.location && <div>Lokasi: {pendingConfirm.draft.location}</div>}
              </div>
            )}

            {pendingConfirm.kind === 'update_event' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1.5">
                <div className="text-sm font-semibold">
                  Perbarui agenda &ldquo;{pendingConfirm.originalTitle}&rdquo;?
                </div>
                <div>
                  Judul baru: <strong>{pendingConfirm.draft.summary}</strong>
                </div>
                <div>
                  Jadwal baru: <strong>{formatDateReadableID(pendingConfirm.draft.startDate)}</strong>
                  {pendingConfirm.draft.allDay
                    ? ' (Seharian)'
                    : ` • ${pendingConfirm.draft.startTime} – ${pendingConfirm.draft.endTime}`}
                </div>
                <div>
                  Kalender: <strong>{pendingConfirm.calendarName}</strong>
                </div>
              </div>
            )}

            {pendingConfirm.kind === 'create_calendar' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1.5">
                <div className="text-sm font-semibold text-slate-900">
                  Buat kalender &ldquo;{pendingConfirm.summary}&rdquo;?
                </div>
                <div>Zona waktu: {pendingConfirm.timeZone}</div>
                {pendingConfirm.description && <div>Deskripsi: {pendingConfirm.description}</div>}
              </div>
            )}

            {pendingConfirm.kind === 'bulk_sync' && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600">
                  Sebanyak <strong>{pendingConfirm.items.length} acara</strong> berikut akan
                  ditambahkan ke kalender <strong>{pendingConfirm.calendarName}</strong>:
                </p>
                <div className="max-h-52 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {pendingConfirm.items.map((it) => (
                    <div key={it.id} className="px-3 py-2 text-xs flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800 truncate">{it.title}</span>
                      <span className="text-slate-500 shrink-0">{formatDateReadableID(it.date)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => void executeConfirmedMutation()}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  pendingConfirm.kind === 'delete_event'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#0B3D2C] hover:bg-[#092E21]'
                }`}
              >
                {executingMutation ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {pendingConfirm.kind === 'delete_event' ? 'Hapus Permanen' : 'Konfirmasi & Simpan'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
