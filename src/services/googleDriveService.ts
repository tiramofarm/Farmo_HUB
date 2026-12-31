export interface GoogleDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  webViewLink?: string;
  iconLink?: string;
  thumbnailLink?: string;
  parents?: string[];
  owners?: Array<{ displayName?: string; emailAddress?: string }>;
  capabilities?: {
    canEdit?: boolean;
    canDelete?: boolean;
    canRename?: boolean;
    canTrash?: boolean;
    canDownload?: boolean;
  };
}

export interface GoogleDriveAbout {
  user?: {
    displayName?: string;
    emailAddress?: string;
  };
  storageQuota?: {
    limit?: string;
    usage?: string;
    usageInDrive?: string;
    usageInDriveTrash?: string;
  };
}

export type DriveFileCategoryFilter =
  | 'all'
  | 'folder'
  | 'pdf'
  | 'spreadsheet'
  | 'document'
  | 'image';

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export class DriveApiError extends Error {
  status: number;
  isAuthError: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.isAuthError = status === 401 || status === 403;
  }
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

function parseDriveApiError(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    const msg = parsed?.error?.message;
    if (status === 401) {
      return 'Sesi akses Google Drive telah berakhir. Silakan hubungkan ulang akun Google Anda.';
    }
    if (status === 403) {
      return msg
        ? `Izin Google Drive belum mencukupi: ${msg}`
        : 'Izin akses Google Drive ditolak. Hubungkan ulang dan setujui izin Drive.';
    }
    if (msg) return msg;
  } catch {
    // Plain response
  }
  if (status === 401) {
    return 'Sesi akses Google Drive telah berakhir. Silakan hubungkan ulang akun Google Anda.';
  }
  return `Gagal berkomunikasi dengan Google Drive API (HTTP ${status}).`;
}

async function driveFetch<T>(
  token: string,
  url: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new DriveApiError(parseDriveApiError(res.status, text), res.status);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function getDriveAbout(token: string): Promise<GoogleDriveAbout> {
  return driveFetch<GoogleDriveAbout>(
    token,
    `${DRIVE_API_BASE}/about?fields=user(displayName,emailAddress),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)`
  );
}

export async function listDriveFiles(
  token: string,
  options: {
    folderId?: string;
    searchQuery?: string;
    category?: DriveFileCategoryFilter;
    pageToken?: string;
    pageSize?: number;
  } = {}
): Promise<{ files: GoogleDriveFile[]; nextPageToken?: string }> {
  const clauses: string[] = ['trashed = false'];
  const trimmedSearch = options.searchQuery?.trim();

  if (trimmedSearch) {
    clauses.push(`name contains '${escapeDriveQueryValue(trimmedSearch)}'`);
  } else if (options.folderId) {
    clauses.push(`'${escapeDriveQueryValue(options.folderId)}' in parents`);
  }

  switch (options.category) {
    case 'folder':
      clauses.push(`mimeType = '${DRIVE_FOLDER_MIME}'`);
      break;
    case 'pdf':
      clauses.push(`mimeType = 'application/pdf'`);
      break;
    case 'spreadsheet':
      clauses.push(
        `(mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' or mimeType = 'text/csv')`
      );
      break;
    case 'document':
      clauses.push(
        `(mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' or mimeType = 'application/json' or mimeType = 'text/plain')`
      );
      break;
    case 'image':
      clauses.push(`mimeType contains 'image/'`);
      break;
    default:
      break;
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: String(options.pageSize ?? 50),
    orderBy: 'folder,modifiedTime desc',
    fields:
      'nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime,webViewLink,iconLink,thumbnailLink,parents,owners(displayName,emailAddress),capabilities(canEdit,canDelete,canRename,canTrash,canDownload))',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  if (options.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const data = await driveFetch<{ files?: GoogleDriveFile[]; nextPageToken?: string }>(
    token,
    `${DRIVE_API_BASE}/files?${params.toString()}`
  );
  return {
    files: data.files || [],
    nextPageToken: data.nextPageToken,
  };
}

export async function createDriveFolder(
  token: string,
  name: string,
  parentId?: string
): Promise<GoogleDriveFile> {
  const metadata: Record<string, unknown> = {
    name: name.trim(),
    mimeType: DRIVE_FOLDER_MIME,
  };
  if (parentId && parentId !== 'root') {
    metadata.parents = [parentId];
  }
  return driveFetch<GoogleDriveFile>(
    token,
    `${DRIVE_API_BASE}/files?fields=id,name,mimeType,modifiedTime,webViewLink,parents`,
    {
      method: 'POST',
      body: JSON.stringify(metadata),
    }
  );
}

export async function uploadFileToDrive(
  token: string,
  file: Blob,
  metadata: {
    name: string;
    mimeType?: string;
    parentId?: string;
    description?: string;
  }
): Promise<GoogleDriveFile> {
  const fileMeta: Record<string, unknown> = {
    name: metadata.name.trim(),
  };
  if (metadata.description?.trim()) {
    fileMeta.description = metadata.description.trim();
  }
  if (metadata.parentId && metadata.parentId !== 'root') {
    fileMeta.parents = [metadata.parentId];
  }

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(fileMeta)], { type: 'application/json; charset=UTF-8' })
  );
  form.append('file', file, metadata.name);

  const res = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink,parents`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }
  );

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new DriveApiError(parseDriveApiError(res.status, text), res.status);
  }
  return (await res.json()) as GoogleDriveFile;
}

export async function renameDriveFile(
  token: string,
  fileId: string,
  newName: string
): Promise<GoogleDriveFile> {
  return driveFetch<GoogleDriveFile>(
    token,
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,modifiedTime,webViewLink`,
    {
      method: 'PATCH',
      body: JSON.stringify({ name: newName.trim() }),
    }
  );
}

export async function trashDriveFile(token: string, fileId: string): Promise<void> {
  await driveFetch<GoogleDriveFile>(
    token,
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ trashed: true }),
    }
  );
}

export async function deleteDriveFilePermanently(token: string, fileId: string): Promise<void> {
  await driveFetch<void>(token, `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
}

function resolveGoogleWorkspaceExport(mimeType: string): { exportMime: string; ext: string } | null {
  switch (mimeType) {
    case 'application/vnd.google-apps.document':
      return { exportMime: 'application/pdf', ext: '.pdf' };
    case 'application/vnd.google-apps.spreadsheet':
      return {
        exportMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ext: '.xlsx',
      };
    case 'application/vnd.google-apps.presentation':
      return { exportMime: 'application/pdf', ext: '.pdf' };
    default:
      return null;
  }
}

export async function downloadDriveFile(
  token: string,
  file: GoogleDriveFile
): Promise<{ blob: Blob; filename: string }> {
  const exportTarget = resolveGoogleWorkspaceExport(file.mimeType);
  const url = exportTarget
    ? `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent(exportTarget.exportMime)}`
    : `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}?alt=media`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new DriveApiError(parseDriveApiError(res.status, text), res.status);
  }
  const blob = await res.blob();
  const filename =
    exportTarget && !file.name.toLowerCase().endsWith(exportTarget.ext)
      ? `${file.name}${exportTarget.ext}`
      : file.name;
  return { blob, filename };
}

export async function findOrCreateFarmBackupFolder(
  token: string,
  farmName: string
): Promise<GoogleDriveFile> {
  const folderName = `FamoHUB Backup - ${farmName}`.slice(0, 120);
  const params = new URLSearchParams({
    q: `name = '${escapeDriveQueryValue(folderName)}' and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`,
    pageSize: '1',
    fields: 'files(id,name,mimeType,webViewLink)',
  });
  const existing = await driveFetch<{ files?: GoogleDriveFile[] }>(
    token,
    `${DRIVE_API_BASE}/files?${params.toString()}`
  );
  if (existing.files && existing.files.length > 0) {
    return existing.files[0];
  }
  return createDriveFolder(token, folderName, 'root');
}
