import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  CloudUpload,
  DatabaseBackup,
  Download,
  ExternalLink,
  File,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Role, WorkspaceData } from '../types';
import {
  createDriveFolder,
  deleteDriveFilePermanently,
  downloadDriveFile,
  DRIVE_FOLDER_MIME,
  DriveApiError,
  findOrCreateFarmBackupFolder,
  getDriveAbout,
  listDriveFiles,
  renameDriveFile,
  trashDriveFile,
  uploadFileToDrive,
  type DriveFileCategoryFilter,
  type GoogleDriveAbout,
  type GoogleDriveFile,
} from '../services/googleDriveService';
import { Modal } from '../components/Modal';
import { CardListSkeleton } from '../components/SkeletonShimmer';
import { notify } from '../components/ToastHost';

interface GoogleDrivePageProps {
  data: WorkspaceData;
  role: Role;
  accessToken: string | null;
  connecting: boolean;
  onConnectGoogle: () => Promise<string | null>;
  onInvalidateToken: () => void;
}

interface FolderCrumb {
  id: string;
  name: string;
}

type PendingDriveMutation =
  | {
      kind: 'create_folder';
      folderName: string;
      parentId: string;
      parentLabel: string;
    }
  | {
      kind: 'upload_files';
      files: File[];
      parentId: string;
      parentLabel: string;
    }
  | {
      kind: 'backup_workspace';
      filename: string;
      folderName: string;
      estimatedBytes: number;
    }
  | {
      kind: 'rename';
      file: GoogleDriveFile;
      newName: string;
    }
  | {
      kind: 'trash_files';
      files: GoogleDriveFile[];
    }
  | {
      kind: 'delete_permanent';
      file: GoogleDriveFile;
    };

const CATEGORY_TABS: Array<{ key: DriveFileCategoryFilter; label: string }> = [
  { key: 'all', label: 'Semua' },
  { key: 'folder', label: 'Folder' },
  { key: 'pdf', label: 'PDF' },
  { key: 'spreadsheet', label: 'Spreadsheet' },
  { key: 'document', label: 'Dokumen' },
  { key: 'image', label: 'Gambar' },
];

function formatBytes(raw?: string | number): string {
  const bytes = typeof raw === 'string' ? Number(raw) : raw;
  if (!bytes || Number.isNaN(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatDateTimeID(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getFileTypeMeta(mimeType: string) {
  if (mimeType === DRIVE_FOLDER_MIME) {
    return { label: 'Folder', Icon: Folder, color: 'text-amber-600 bg-amber-50' };
  }
  if (mimeType.includes('spreadsheet') || mimeType === 'text/csv') {
    return { label: 'Spreadsheet', Icon: FileSpreadsheet, color: 'text-emerald-700 bg-emerald-50' };
  }
  if (mimeType.startsWith('image/')) {
    return { label: 'Gambar', Icon: FileImage, color: 'text-sky-700 bg-sky-50' };
  }
  if (mimeType === 'application/json') {
    return { label: 'Backup JSON', Icon: FileJson, color: 'text-indigo-700 bg-indigo-50' };
  }
  if (mimeType === 'application/pdf' || mimeType.includes('document') || mimeType === 'text/plain') {
    return {
      label: mimeType === 'application/pdf' ? 'PDF' : 'Dokumen',
      Icon: FileText,
      color: 'text-rose-700 bg-rose-50',
    };
  }
  return { label: 'File', Icon: File, color: 'text-slate-600 bg-slate-100' };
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

export function GoogleDrivePage({
  data,
  role,
  accessToken,
  connecting,
  onConnectGoogle,
  onInvalidateToken,
}: GoogleDrivePageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [about, setAbout] = useState<GoogleDriveAbout | null>(null);
  const [files, setFiles] = useState<GoogleDriveFile[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>(undefined);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [apiError, setApiError] = useState<{ message: string; needsReauth: boolean } | null>(null);

  const [breadcrumbs, setBreadcrumbs] = useState<FolderCrumb[]>([
    { id: 'root', name: 'Drive Saya' },
  ]);
  const [category, setCategory] = useState<DriveFileCategoryFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  // Multi-select state for bulk trash with confirmation
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  // Create folder modal
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // Rename modal
  const [renameTarget, setRenameTarget] = useState<GoogleDriveFile | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Mandatory explicit confirmation dialog before any write/modify/delete to Google Drive
  const [pendingMutation, setPendingMutation] = useState<PendingDriveMutation | null>(null);
  const [executingMutation, setExecutingMutation] = useState(false);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] || { id: 'root', name: 'Drive Saya' };
  const canMutateDrive = role !== 'investor';

  const handleDriveError = useCallback(
    (err: unknown, fallbackMessage: string) => {
      if (err instanceof DriveApiError && err.isAuthError) {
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

  const fetchAbout = useCallback(
    async (token: string) => {
      try {
        const info = await getDriveAbout(token);
        setAbout(info);
      } catch (err) {
        handleDriveError(err, 'Gagal memuat informasi penyimpanan Google Drive.');
      }
    },
    [handleDriveError]
  );

  const fetchFiles = useCallback(
    async (
      token: string,
      opts: {
        folderId: string;
        searchQuery: string;
        cat: DriveFileCategoryFilter;
        pageToken?: string;
        append?: boolean;
      }
    ) => {
      if (opts.append) {
        setLoadingMore(true);
      } else {
        setLoadingFiles(true);
        setSelectedIds({});
      }
      setApiError(null);
      try {
        const res = await listDriveFiles(token, {
          folderId: opts.folderId,
          searchQuery: opts.searchQuery,
          category: opts.cat,
          pageToken: opts.pageToken,
          pageSize: 50,
        });
        setFiles((prev) => (opts.append ? [...prev, ...res.files] : res.files));
        setNextPageToken(res.nextPageToken);
      } catch (err) {
        handleDriveError(err, 'Gagal memuat daftar file dari Google Drive.');
      } finally {
        setLoadingFiles(false);
        setLoadingMore(false);
      }
    },
    [handleDriveError]
  );

  useEffect(() => {
    if (!accessToken) {
      setAbout(null);
      setFiles([]);
      setNextPageToken(undefined);
      return;
    }
    void fetchAbout(accessToken);
  }, [accessToken, fetchAbout]);

  useEffect(() => {
    if (!accessToken) return;
    void fetchFiles(accessToken, {
      folderId: currentFolder.id,
      searchQuery: appliedSearch,
      cat: category,
    });
  }, [accessToken, currentFolder.id, appliedSearch, category, fetchFiles]);

  const handleOpenFolder = (folder: GoogleDriveFile) => {
    setAppliedSearch('');
    setSearchInput('');
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleClickCrumb = (index: number) => {
    setAppliedSearch('');
    setSearchInput('');
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const handleDownload = async (file: GoogleDriveFile) => {
    if (!accessToken || file.mimeType === DRIVE_FOLDER_MIME) return;
    setDownloadingId(file.id);
    try {
      const { blob, filename } = await downloadDriveFile(accessToken, file);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify.success(`Berhasil mengunduh "${filename}".`);
    } catch (err) {
      handleDriveError(err, `Gagal mengunduh "${file.name}".`);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) return;
    setPendingMutation({
      kind: 'upload_files',
      files: picked,
      parentId: currentFolder.id,
      parentLabel: currentFolder.name,
    });
  };

  const handleRequestCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) {
      notify.warning('Nama folder wajib diisi.');
      return;
    }
    setFolderModalOpen(false);
    setPendingMutation({
      kind: 'create_folder',
      folderName: clean,
      parentId: currentFolder.id,
      parentLabel: currentFolder.name,
    });
  };

  const handleRequestRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    const clean = renameValue.trim();
    if (!clean || clean === renameTarget.name) {
      setRenameTarget(null);
      return;
    }
    const target = renameTarget;
    setRenameTarget(null);
    setPendingMutation({
      kind: 'rename',
      file: target,
      newName: clean,
    });
  };

  const handleRequestWorkspaceBackup = () => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const slug = (data.tenant.farmName || 'farmohub')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const filename = `famohub-backup-${slug}-${stamp}.json`;
    const serialized = JSON.stringify(data, null, 2);
    setPendingMutation({
      kind: 'backup_workspace',
      filename,
      folderName: `FamoHUB Backup - ${data.tenant.farmName}`,
      estimatedBytes: new Blob([serialized]).size,
    });
  };

  const selectedFiles = useMemo(
    () => files.filter((f) => selectedIds[f.id]),
    [files, selectedIds]
  );

  const executeConfirmedMutation = async () => {
    if (!pendingMutation || !accessToken) return;
    setExecutingMutation(true);
    try {
      if (pendingMutation.kind === 'create_folder') {
        await createDriveFolder(accessToken, pendingMutation.folderName, pendingMutation.parentId);
        notify.success(`Folder "${pendingMutation.folderName}" berhasil dibuat di Google Drive.`);
      } else if (pendingMutation.kind === 'upload_files') {
        for (const f of pendingMutation.files) {
          await uploadFileToDrive(accessToken, f, {
            name: f.name,
            mimeType: f.type || 'application/octet-stream',
            parentId: pendingMutation.parentId,
          });
        }
        notify.success(`${pendingMutation.files.length} file berhasil diunggah ke Google Drive.`);
      } else if (pendingMutation.kind === 'backup_workspace') {
        const backupFolder = await findOrCreateFarmBackupFolder(accessToken, data.tenant.farmName);
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        await uploadFileToDrive(accessToken, blob, {
          name: pendingMutation.filename,
          mimeType: 'application/json',
          parentId: backupFolder.id,
          description: `Backup otomatis workspace FamoHUB (${data.tenant.farmName})`,
        });
        notify.success(
          `Backup "${pendingMutation.filename}" berhasil disimpan ke folder "${backupFolder.name}".`
        );
      } else if (pendingMutation.kind === 'rename') {
        await renameDriveFile(accessToken, pendingMutation.file.id, pendingMutation.newName);
        notify.success(`Nama diubah menjadi "${pendingMutation.newName}".`);
      } else if (pendingMutation.kind === 'trash_files') {
        for (const f of pendingMutation.files) {
          await trashDriveFile(accessToken, f.id);
        }
        setSelectedIds({});
        notify.info(`${pendingMutation.files.length} item dipindahkan ke Sampah Google Drive.`);
      } else if (pendingMutation.kind === 'delete_permanent') {
        await deleteDriveFilePermanently(accessToken, pendingMutation.file.id);
        notify.info(`"${pendingMutation.file.name}" dihapus permanen dari Google Drive.`);
      }

      setPendingMutation(null);
      await fetchFiles(accessToken, {
        folderId: currentFolder.id,
        searchQuery: appliedSearch,
        cat: category,
      });
      void fetchAbout(accessToken);
    } catch (err) {
      handleDriveError(err, 'Gagal menjalankan perubahan pada Google Drive.');
    } finally {
      setExecutingMutation(false);
    }
  };

  const quotaStats = useMemo(() => {
    const usage = Number(about?.storageQuota?.usage || 0);
    const limit = Number(about?.storageQuota?.limit || 0);
    const pct = limit > 0 ? Math.min(100, Math.round((usage / limit) * 100)) : 0;
    return { usage, limit, pct };
  }, [about]);

  // Signed-out / token-not-yet-granted connect screen (no mocked/fake data)
  if (!accessToken) {
    return (
      <div className="max-w-3xl mx-auto py-8">
        <div className="bg-white rounded-2xl border border-[#E3EAE5] shadow-sm overflow-hidden">
          <div className="bg-gradient-to-br from-[#0B3D2C] via-[#13533D] to-[#1A654B] px-6 py-8 text-white">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-medium mb-4">
              <HardDrive className="w-3.5 h-3.5" />
              Integrasi Google Drive
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Arsip Dokumen & Backup Cloud di Google Drive
            </h1>
            <p className="text-sm text-emerald-100/90 mt-2 max-w-xl leading-relaxed">
              Hubungkan akun Google Anda untuk menjelajah folder Drive, mengunggah bukti transaksi,
              nota supplier, dokumen SOP kumbung, serta menyimpan backup lengkap workspace FamoHUB
              langsung ke Google Drive Anda dengan persetujuan eksplisit.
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
                <FolderOpen className="w-5 h-5 text-[#0B3D2C] mb-2" />
                <div className="text-sm font-semibold text-slate-900">Jelajah & Kelola Arsip</div>
                <p className="text-xs text-slate-600 mt-1">
                  Buka folder, cari dokumen farm, ubah nama, unduh, atau ekspor Google Docs & Sheets.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <CloudUpload className="w-5 h-5 text-[#0B3D2C] mb-2" />
                <div className="text-sm font-semibold text-slate-900">Unggah Dokumen Lapangan</div>
                <p className="text-xs text-slate-600 mt-1">
                  Simpan foto kumbung, invoice PDF, dan nota pembelian langsung ke folder Drive pilihan.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <DatabaseBackup className="w-5 h-5 text-[#0B3D2C] mb-2" />
                <div className="text-sm font-semibold text-slate-900">Backup Workspace 1-Klik</div>
                <p className="text-xs text-slate-600 mt-1">
                  Kirim snapshot JSON workspace {data.tenant.farmName} ke folder khusus di Google Drive.
                </p>
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                Token akses disimpan hanya di memori sesi aktif dan otomatis dibersihkan saat keluar.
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
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-[#E3EAE5] p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EDF3EF] text-[#0B3D2C] flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Google Drive & Arsip Farm</h1>
              <p className="text-xs text-slate-500">
                {about?.user?.emailAddress
                  ? `Terhubung sebagai ${about.user.emailAddress}`
                  : `Kelola arsip dokumen & backup cloud ${data.tenant.farmName}`}
                {quotaStats.limit > 0 &&
                  ` • Penyimpanan ${formatBytes(quotaStats.usage)} / ${formatBytes(quotaStats.limit)} (${quotaStats.pct}%)`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void fetchFiles(accessToken, {
                  folderId: currentFolder.id,
                  searchQuery: appliedSearch,
                  cat: category,
                })
              }
              disabled={loadingFiles}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>

            {canMutateDrive && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setNewFolderName('');
                    setFolderModalOpen(true);
                  }}
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-[#0B3D2C]" />
                  Folder Baru
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3 rounded-xl border border-[#0B3D2C]/20 bg-[#EDF3EF] hover:bg-[#DFECE4] text-[#0B3D2C] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Unggah File
                </button>

                <button
                  type="button"
                  onClick={handleRequestWorkspaceBackup}
                  className="h-9 px-3.5 rounded-xl bg-[#0B3D2C] hover:bg-[#092E21] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <DatabaseBackup className="w-3.5 h-3.5" />
                  Backup FamoHUB
                </button>
              </>
            )}
          </div>
        </div>

        {/* Breadcrumbs + Search + Category Filters */}
        <div className="pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Breadcrumbs */}
          <nav aria-label="Breadcrumb folder" className="flex flex-wrap items-center gap-1 text-xs">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <div key={`${crumb.id}-${idx}`} className="inline-flex items-center gap-1">
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                  <button
                    type="button"
                    onClick={() => handleClickCrumb(idx)}
                    className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                      isLast && !appliedSearch
                        ? 'bg-[#EDF3EF] text-[#0B3D2C] font-semibold'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </div>
              );
            })}
            {appliedSearch && (
              <span className="inline-flex items-center gap-1.5 ml-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-medium">
                Hasil cari: &ldquo;{appliedSearch}&rdquo;
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedSearch('');
                  }}
                  className="hover:underline cursor-pointer"
                >
                  ×
                </button>
              </span>
            )}
          </nav>

          {/* Search Form */}
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari file di seluruh Drive..."
                className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B3D2C]/20"
              />
            </div>
            <button
              type="submit"
              className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Cari
            </button>
          </form>
        </div>

        {/* Category Filter Tabs & Bulk Selection Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setCategory(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  category === tab.key
                    ? 'bg-[#0B3D2C] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {canMutateDrive && selectedFiles.length > 0 && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-1.5">
              <span className="text-xs font-semibold text-red-900">
                {selectedFiles.length} item dipilih
              </span>
              <button
                type="button"
                onClick={() =>
                  setPendingMutation({
                    kind: 'trash_files',
                    files: selectedFiles,
                  })
                }
                className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Pindahkan ke Sampah
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Inline API Error / Re-auth Banner */}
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
                void fetchFiles(accessToken, {
                  folderId: currentFolder.id,
                  searchQuery: appliedSearch,
                  cat: category,
                })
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

      {/* File List Card */}
      <div className="bg-white rounded-2xl border border-[#E3EAE5] shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900">
            {appliedSearch ? `Hasil Pencarian` : currentFolder.name}
          </span>
          <span className="text-xs font-medium text-slate-500">
            {loadingFiles ? 'Memuat...' : `${files.length} item`}
          </span>
        </div>

        {loadingFiles ? (
          <div className="p-5">
            <CardListSkeleton count={5} />
          </div>
        ) : files.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <FolderOpen className="w-6 h-6" />
            </div>
            <div className="text-sm font-semibold text-slate-800">
              {appliedSearch ? 'Tidak ada file yang cocok' : 'Folder ini masih kosong'}
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              {appliedSearch
                ? `Tidak ditemukan file atau folder dengan kata kunci "${appliedSearch}".`
                : 'Unggah dokumen farm, buat folder baru, atau simpan backup workspace FamoHUB ke Google Drive.'}
            </p>
            {canMutateDrive && !appliedSearch && (
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-[#0B3D2C] text-white text-xs font-semibold hover:bg-[#092E21] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Unggah File
                </button>
                <button
                  type="button"
                  onClick={handleRequestWorkspaceBackup}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <DatabaseBackup className="w-3.5 h-3.5" />
                  Backup FamoHUB
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {files.map((file) => {
              const isFolder = file.mimeType === DRIVE_FOLDER_MIME;
              const meta = getFileTypeMeta(file.mimeType);
              const IconComp = meta.Icon;
              const isChecked = Boolean(selectedIds[file.id]);
              return (
                <div
                  key={file.id}
                  className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isChecked ? 'bg-[#EDF3EF]/60' : 'hover:bg-slate-50/80'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {canMutateDrive && (
                      <input
                        type="checkbox"
                        aria-label={`Pilih ${file.name}`}
                        checked={isChecked}
                        onChange={(e) =>
                          setSelectedIds((prev) => ({
                            ...prev,
                            [file.id]: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300 text-[#0B3D2C] focus:ring-[#0B3D2C]"
                      />
                    )}
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${meta.color}`}
                    >
                      <IconComp className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      {isFolder ? (
                        <button
                          type="button"
                          onClick={() => handleOpenFolder(file)}
                          className="text-sm font-semibold text-slate-900 hover:text-[#0B3D2C] truncate block text-left max-w-full cursor-pointer"
                        >
                          {file.name}
                        </button>
                      ) : (
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {file.name}
                        </div>
                      )}
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                        <span>{meta.label}</span>
                        <span>•</span>
                        <span>{isFolder ? 'Folder' : formatBytes(file.size)}</span>
                        <span>•</span>
                        <span>Diubah {formatDateTimeID(file.modifiedTime)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    {file.webViewLink && (
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        title="Buka di Google Drive"
                        className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-[#0B3D2C] hover:border-[#0B3D2C]/30 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {!isFolder && (
                      <button
                        type="button"
                        disabled={downloadingId === file.id}
                        onClick={() => void handleDownload(file)}
                        title="Unduh file"
                        className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-[#0B3D2C] hover:border-[#0B3D2C]/30 transition-colors cursor-pointer"
                      >
                        {downloadingId === file.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    {canMutateDrive && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setRenameTarget(file);
                            setRenameValue(file.name);
                          }}
                          title="Ubah nama"
                          className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-[#0B3D2C] hover:border-[#0B3D2C]/30 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingMutation({
                              kind: 'trash_files',
                              files: [file],
                            })
                          }
                          title="Pindahkan ke Sampah"
                          className="p-2 rounded-lg border border-slate-200 text-amber-700 hover:bg-amber-50 hover:border-amber-200 transition-colors cursor-pointer"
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

        {nextPageToken && !loadingFiles && (
          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/50 text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() =>
                void fetchFiles(accessToken, {
                  folderId: currentFolder.id,
                  searchQuery: appliedSearch,
                  cat: category,
                  pageToken: nextPageToken,
                  append: true,
                })
              }
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Muat Lebih Banyak
            </button>
          </div>
        )}
      </div>

      {/* Create Folder Modal */}
      <Modal
        open={folderModalOpen}
        onClose={() => setFolderModalOpen(false)}
        title="Buat Folder Baru di Google Drive"
        subtitle={`Lokasi: ${currentFolder.name}`}
      >
        <form onSubmit={handleRequestCreateFolder} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Folder *
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Contoh: Nota Pembelian 2026 / Foto Kumbung"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B3D2C]/20"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFolderModalOpen(false)}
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

      {/* Rename File/Folder Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Ubah Nama Item Google Drive"
        subtitle={renameTarget ? `Nama saat ini: ${renameTarget.name}` : undefined}
      >
        <form onSubmit={handleRequestRename} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Baru *</label>
            <input
              type="text"
              required
              maxLength={200}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B3D2C]/20"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setRenameTarget(null)}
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

      {/* MANDATORY Explicit Confirmation Dialog before ANY Google Drive mutation/deletion */}
      <Modal
        open={Boolean(pendingMutation)}
        onClose={() => !executingMutation && setPendingMutation(null)}
        title={
          pendingMutation?.kind === 'trash_files'
            ? `Konfirmasi Pindahkan ${pendingMutation.files.length} Item ke Sampah`
            : pendingMutation?.kind === 'delete_permanent'
              ? 'Konfirmasi Hapus Permanen dari Google Drive'
              : pendingMutation?.kind === 'rename'
                ? 'Konfirmasi Ubah Nama di Google Drive'
                : pendingMutation?.kind === 'upload_files'
                  ? `Konfirmasi Unggah ${pendingMutation.files.length} File ke Google Drive`
                  : pendingMutation?.kind === 'backup_workspace'
                    ? 'Konfirmasi Backup Workspace ke Google Drive'
                    : 'Konfirmasi Buat Folder di Google Drive'
        }
      >
        {pendingMutation && (
          <div className="space-y-4">
            {pendingMutation.kind === 'create_folder' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1">
                <div className="text-sm font-semibold text-slate-900">
                  Buat folder &ldquo;{pendingMutation.folderName}&rdquo;?
                </div>
                <div>
                  Lokasi tujuan: <strong>{pendingMutation.parentLabel}</strong>
                </div>
              </div>
            )}

            {pendingMutation.kind === 'upload_files' && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600">
                  Sebanyak <strong>{pendingMutation.files.length} file</strong> berikut akan
                  diunggah ke folder <strong>{pendingMutation.parentLabel}</strong> di Google Drive
                  Anda:
                </p>
                <div className="max-h-48 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {pendingMutation.files.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className="px-3 py-2 text-xs flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-slate-800 truncate">{f.name}</span>
                      <span className="text-slate-500 shrink-0">{formatBytes(f.size)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {pendingMutation.kind === 'backup_workspace' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1.5">
                <div className="text-sm font-semibold text-slate-900">
                  Simpan backup JSON ke Google Drive?
                </div>
                <div>
                  File: <strong>{pendingMutation.filename}</strong> (
                  {formatBytes(pendingMutation.estimatedBytes)})
                </div>
                <div>
                  Folder Drive: <strong>{pendingMutation.folderName}</strong>
                </div>
                <div>
                  Isi backup: {data.transactions.length} transaksi, {data.productionLogs.length} log
                  panen, {data.masterItems.length} master data, dan seluruh modul operasional.
                </div>
              </div>
            )}

            {pendingMutation.kind === 'rename' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1">
                <div className="text-sm font-semibold">Ubah nama item di Google Drive?</div>
                <div>
                  Dari: <strong>{pendingMutation.file.name}</strong>
                </div>
                <div>
                  Menjadi: <strong>{pendingMutation.newName}</strong>
                </div>
              </div>
            )}

            {pendingMutation.kind === 'trash_files' && (
              <div className="space-y-3">
                <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
                  Item berikut akan dipindahkan ke <strong>Sampah Google Drive</strong> (
                  {pendingMutation.files.length} item):
                </div>
                <div className="max-h-48 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {pendingMutation.files.map((f) => (
                    <div key={f.id} className="px-3 py-2 text-xs font-medium text-slate-800 truncate">
                      {f.name}
                    </div>
                  ))}
                </div>
                {pendingMutation.files.length === 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPendingMutation({
                        kind: 'delete_permanent',
                        file: pendingMutation.files[0],
                      })
                    }
                    className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
                  >
                    Atau hapus permanen item ini tanpa masuk Sampah...
                  </button>
                )}
              </div>
            )}

            {pendingMutation.kind === 'delete_permanent' && (
              <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-xs text-red-900 space-y-1.5">
                <div className="text-sm font-semibold">
                  Hapus permanen &ldquo;{pendingMutation.file.name}&rdquo;?
                </div>
                <p>
                  File atau folder ini akan dihapus permanen dari Google Drive dan tidak dapat
                  dipulihkan kembali.
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => setPendingMutation(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => void executeConfirmedMutation()}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  pendingMutation.kind === 'trash_files' ||
                  pendingMutation.kind === 'delete_permanent'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#0B3D2C] hover:bg-[#092E21]'
                }`}
              >
                {executingMutation ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {pendingMutation.kind === 'delete_permanent'
                  ? 'Hapus Permanen'
                  : pendingMutation.kind === 'trash_files'
                    ? 'Pindahkan ke Sampah'
                    : 'Konfirmasi & Lanjutkan'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
