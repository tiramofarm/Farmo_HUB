import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import {
  auth,
  getGoogleAccessToken,
  googleProvider,
  setGoogleAccessToken,
} from '../lib/firebase';

export function isValidAttachmentUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return true; // optional field
  if (trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return true;
  } catch {
    return false;
  }
}

export function isGoogleDriveUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.hostname.includes('drive.google.com') ||
      parsed.hostname.includes('docs.google.com') ||
      parsed.hostname.includes('googleusercontent.com')
    );
  } catch {
    return false;
  }
}

export function extractDriveFolderId(folderUrlOrId?: string): string {
  const raw = (folderUrlOrId || '').trim();
  if (!raw) return '';
  // Match https://drive.google.com/drive/folders/FOLDER_ID or /u/0/folders/FOLDER_ID
  const folderMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];
  // Match ?id=FOLDER_ID
  const idParamMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParamMatch) return idParamMatch[1];
  // Plain folder ID
  if (/^[a-zA-Z0-9_-]{10,128}$/.test(raw)) return raw;
  return '';
}

async function ensureGoogleDriveAccessToken(): Promise<string> {
  const existing = getGoogleAccessToken();
  if (existing) return existing;
  if (!auth) {
    throw new Error('Firebase Auth belum aktif. Tempel URL Google Drive secara manual.');
  }
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Izin Google Drive tidak diperoleh. Silakan coba lagi atau tempel URL manual.');
  }
  setGoogleAccessToken(credential.accessToken);
  return credential.accessToken;
}

/**
 * Uploads a receipt/photo file directly from the browser to the user's Google Drive
 * (optionally inside their configured tenant Drive folder) and returns the webViewLink.
 * Zero bytes are stored in Firestore.
 */
export async function uploadFileToTenantGoogleDrive(
  file: File,
  folderUrlOrId?: string
): Promise<{ fileId: string; webViewLink: string; name: string }> {
  const token = await ensureGoogleDriveAccessToken();
  const folderId = extractDriveFolderId(folderUrlOrId);

  const metadata: Record<string, unknown> = {
    name: `FamoHUB_${new Date().toISOString().slice(0, 10)}_${file.name}`,
    mimeType: file.type || 'application/octet-stream',
  };
  if (folderId) {
    metadata.parents = [folderId];
  }

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', file);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }
  );

  if (res.status === 401) {
    setGoogleAccessToken(null);
    throw new Error('Sesi Google Drive kedaluwarsa. Klik Upload sekali lagi untuk menyambung ulang.');
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Gagal mengunggah ke Google Drive (${res.status}). ${errText.slice(0, 120)}`
    );
  }

  const json = (await res.json()) as { id?: string; name?: string; webViewLink?: string };
  if (!json.id) {
    throw new Error('Google Drive tidak mengembalikan ID file.');
  }
  const webViewLink = json.webViewLink || `https://drive.google.com/file/d/${json.id}/view`;
  return {
    fileId: json.id,
    webViewLink,
    name: json.name || file.name,
  };
}
