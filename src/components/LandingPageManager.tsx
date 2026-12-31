import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  Link2,
  RotateCcw,
  Save,
  ShieldCheck,
  Sprout,
  Upload,
  AlertCircle,
} from 'lucide-react';
import type { LandingPageConfig } from '../types';
import {
  DEFAULT_LANDING_PAGE_CONFIG,
  resetLandingPageConfig,
  saveLandingPageConfig,
} from '../services/dataService';
import { formatDateID } from '../utils/format';
import { SegmentedTabs } from './SegmentedTabs';
import { RippleButton } from './RippleButton';
import { Modal } from './Modal';
import { notify } from './ToastHost';

interface LandingPageManagerProps {
  config: LandingPageConfig;
  isSuperAdmin: boolean;
  userUid: string;
  onUpdated?: (next: LandingPageConfig) => void;
}

type ImageSourceTab = 'upload' | 'url' | 'preset';

const PRESET_IMAGES = [
  {
    id: 'brown-oyster-studio',
    label: 'Jamur Tiram Cokelat (High-Key Studio)',
    description: 'Fotografi studio high-key jamur tiram cokelat segar dengan latar krem alami',
    url: '/src/assets/images/brown_oyster_mushroom_hero_1798470918649.jpg',
    alt: 'Budidaya Jamur Tiram Cokelat Segar FARMO HUB',
  },
  {
    id: 'kumbung-modern',
    label: 'Kumbung Modern Tiramo',
    description: 'Foto editorial rak baglog kumbung jamur tiram pencahayaan alami',
    url: '/src/assets/images/kumbung_mushroom_hero_1798464299243.jpg',
    alt: 'Interior Kumbung Jamur Tiram Modern FARMO HUB',
  },
];

async function compressImageToDataUrl(
  file: File,
  maxWidth = 1280,
  maxBytes = 320 * 1024
): Promise<{ dataUrl: string; originalKb: number; compressedKb: number }> {
  const originalKb = Math.round(file.size / 1024);

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('File gambar tidak dapat dibaca oleh browser.'));
      image.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const canvas = document.createElement('canvas');
  let targetW = img.naturalWidth;
  let targetH = img.naturalHeight;
  if (targetW > maxWidth) {
    targetH = Math.round((targetH * maxWidth) / targetW);
    targetW = maxWidth;
  }

  canvas.width = Math.max(1, targetW);
  canvas.height = Math.max(1, targetH);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Kanvas kompresi tidak tersedia di browser.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  // Try WebP first, fall back to JPEG, stepping down quality to stay Spark-friendly
  const qualities = [0.82, 0.72, 0.62, 0.5, 0.4];
  let best = '';
  for (const mime of ['image/webp', 'image/jpeg']) {
    for (const q of qualities) {
      const candidate = canvas.toDataURL(mime, q);
      best = candidate;
      if (candidate.length <= maxBytes) {
        return {
          dataUrl: candidate,
          originalKb,
          compressedKb: Math.round((candidate.length * 0.75) / 1024),
        };
      }
    }
  }

  // If still large, downscale dimensions further
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = Math.max(1, Math.round(canvas.width * 0.65));
  smallCanvas.height = Math.max(1, Math.round(canvas.height * 0.65));
  const sCtx = smallCanvas.getContext('2d');
  if (sCtx) {
    sCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
    best = smallCanvas.toDataURL('image/jpeg', 0.65);
  }

  return {
    dataUrl: best,
    originalKb,
    compressedKb: Math.round((best.length * 0.75) / 1024),
  };
}

export function LandingPageManager({
  config,
  isSuperAdmin,
  userUid,
  onUpdated,
}: LandingPageManagerProps) {
  const [sourceTab, setSourceTab] = useState<ImageSourceTab>('upload');
  const [heroImageUrl, setHeroImageUrl] = useState(config.heroImageUrl);
  const [heroImageAlt, setHeroImageAlt] = useState(config.heroImageAlt);
  const [heroTitle, setHeroTitle] = useState(config.heroTitle);
  const [heroSubtitle, setHeroSubtitle] = useState(config.heroSubtitle);
  const [heroTagline, setHeroTagline] = useState(config.heroTagline);
  const [overlayOpacity, setOverlayOpacity] = useState(config.overlayOpacity);

  const [compressing, setCompressing] = useState(false);
  const [compressionInfo, setCompressionInfo] = useState<string>('');
  const [imageLoadError, setImageLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setHeroImageUrl(config.heroImageUrl);
    setHeroImageAlt(config.heroImageAlt);
    setHeroTitle(config.heroTitle);
    setHeroSubtitle(config.heroSubtitle);
    setHeroTagline(config.heroTagline);
    setOverlayOpacity(config.overlayOpacity);
    setImageLoadError(false);
  }, [config]);

  // Strict RBAC guard: never render for non-Super-Admin
  if (!isSuperAdmin) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify.error('Mohon pilih file gambar (JPG, PNG, atau WebP).');
      return;
    }
    setCompressing(true);
    setCompressionInfo('');
    try {
      const { dataUrl, originalKb, compressedKb } = await compressImageToDataUrl(file);
      if (dataUrl.length > 440000) {
        notify.error('Foto masih terlalu besar setelah kompresi. Gunakan foto beresolusi lebih kecil atau URL HTTPS.');
        return;
      }
      setHeroImageUrl(dataUrl);
      setImageLoadError(false);
      setCompressionInfo(`Terkompres otomatis: ${originalKb} KB → ${compressedKb} KB (siap simpan di Firestore Spark)`);
      notify.success('Foto berhasil dikompres. Klik "Simpan & Terbitkan" untuk menayangkan ke publik.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal memproses foto.');
    } finally {
      setCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!heroImageUrl.trim()) {
      notify.error('URL atau file foto hero wajib diisi.');
      return;
    }
    if (!heroTitle.trim()) {
      notify.error('Judul hero tidak boleh kosong.');
      return;
    }
    if (imageLoadError) {
      notify.error('Gambar gagal dimuat. Periksa kembali URL atau unggah ulang foto.');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveLandingPageConfig(
        {
          heroImageUrl: heroImageUrl.trim(),
          heroImageAlt: heroImageAlt.trim() || DEFAULT_LANDING_PAGE_CONFIG.heroImageAlt,
          heroTitle: heroTitle.trim(),
          heroSubtitle: heroSubtitle.trim(),
          heroTagline: heroTagline.trim(),
          overlayOpacity,
        },
        userUid
      );
      onUpdated?.(saved);
      notify.success('Foto & tampilan Landing Page berhasil diperbarui secara real-time!');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi Landing Page.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      const restored = await resetLandingPageConfig(userUid);
      setCompressionInfo('');
      onUpdated?.(restored);
      notify.info('Konfigurasi Landing Page dikembalikan ke pengaturan bawaan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mereset konfigurasi.');
    } finally {
      setResetting(false);
    }
  };

  const renderHeroPreview = (tall = false) => (
    <div
      className={`relative w-full ${
        tall ? 'h-[440px] sm:h-[520px]' : 'h-[320px] lg:h-full min-h-[340px]'
      } rounded-2xl overflow-hidden bg-[#0B2E19] border border-[#E2E8E5]`}
    >
      {!imageLoadError ? (
        <img
          src={heroImageUrl}
          alt={heroImageAlt}
          referrerPolicy="no-referrer"
          onError={() => setImageLoadError(true)}
          onLoad={() => setImageLoadError(false)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-[#0B5D2A] via-[#0A3C1E] to-[#07110B] flex flex-col items-center justify-center p-6 text-center text-white/80">
          <AlertCircle className="w-8 h-8 text-[#D98A36] mb-2" />
          <div className="text-xs font-semibold">Gambar tidak dapat dimuat</div>
          <div className="text-[11px] text-white/60 mt-0.5">
            Pastikan URL publik valid atau unggah foto langsung
          </div>
        </div>
      )}

      {/* Earthy Cream Top → Deep Forest Green (#1A4D3E) Bottom Scrim */}
      <div
        className="absolute inset-0 transition-opacity duration-200"
        style={{
          background: `linear-gradient(to bottom, rgba(247, 246, 242, 0.34) 0%, rgba(247, 246, 242, 0.04) 26%, rgba(26, 77, 62, 0.08) 54%, rgba(26, 77, 62, ${Math.min(
            0.84,
            overlayOpacity + 0.24
          )}) 78%, rgba(18, 59, 47, ${Math.min(0.95, overlayOpacity + 0.44)}) 100%)`,
        }}
      />

      {/* Simulated Top Mini Navbar Strip */}
      <div className="relative z-10 p-4">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/85 backdrop-blur-md text-[11px] font-bold text-[#07110B] shadow-sm">
          <Sprout className="w-3.5 h-3.5 text-[#0B5D2A]" />
          <span>FARMO HUB</span>
        </div>
      </div>

      {/* Bottom Left Hero Typography */}
      <div className="absolute bottom-0 inset-x-0 z-10 p-6 sm:p-7 text-white">
        <div className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
          {heroTitle || 'FARMO HUB'}
        </div>
        {heroSubtitle && (
          <div className="text-xs sm:text-sm text-white/90 mt-1.5 font-medium">{heroSubtitle}</div>
        )}
        {heroTagline && (
          <div className="inline-flex items-center gap-1.5 text-xs italic text-white/80 mt-2">
            <span>{heroTagline}</span>
            <Sprout className="w-3.5 h-3.5 text-[#4ADE80]" />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* RBAC Info Banner */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B5D2A]/10 text-[#0B5D2A] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#111C15]">
              Manajemen Foto & Hero Landing Page (Super Admin)
            </h2>
            <p className="text-xs text-[#54675B] mt-0.5 leading-relaxed">
              Perubahan disimpan ke dokumen global <code className="font-mono text-[#0B5D2A]">platform_config/landing_page</code>{' '}
              di Firestore Spark (tanpa Firebase Storage) dan langsung tampil bagi seluruh pengunjung
              publik halaman Masuk & Daftar.
            </p>
            {config.updatedAt && (
              <div className="text-[11px] text-[#627569] mt-1">
                Terakhir diperbarui: {formatDateID(config.updatedAt)}
              </div>
            )}
          </div>
        </div>
        <RippleButton
          type="button"
          variant="secondary"
          onClick={() => setPreviewOpen(true)}
          className="px-4 py-2 text-xs self-start sm:self-center shrink-0"
        >
          <Eye className="w-3.5 h-3.5" />
          Pratinjau Penuh
        </RippleButton>
      </div>

      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Live Hero Preview */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          {renderHeroPreview(false)}
          <div className="flex items-center justify-between px-1 text-[11px] text-[#627569]">
            <span>Pratinjau langsung panel kiri halaman Masuk & Daftar</span>
            <span className="font-mono tabular-nums">
              Overlay {Math.round(overlayOpacity * 100)}%
            </span>
          </div>
        </div>

        {/* Right: Controls Card */}
        <div className="lg:col-span-7 bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-5">
          {/* Source Selector */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#111C15]">Sumber Foto Hero</label>
              <SegmentedTabs<ImageSourceTab>
                layoutGroupId="landing-img-source"
                value={sourceTab}
                onChange={setSourceTab}
                items={[
                  { key: 'upload', label: 'Unggah Foto', icon: <Upload className="w-3.5 h-3.5" /> },
                  { key: 'url', label: 'Tautan URL', icon: <Link2 className="w-3.5 h-3.5" /> },
                  { key: 'preset', label: 'Preset', icon: <ImageIcon className="w-3.5 h-3.5" /> },
                ]}
              />
            </div>

            {sourceTab === 'upload' && (
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={compressing}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full border-2 border-dashed border-[#D2DDD6] hover:border-[#0B5D2A] bg-[#F6F8F7] hover:bg-[#EFF5F1] rounded-2xl p-5 text-center transition-colors"
                >
                  <Upload className="w-6 h-6 text-[#0B5D2A] mx-auto mb-2" />
                  <div className="text-xs font-semibold text-[#111C15]">
                    {compressing
                      ? 'Mengompres foto untuk Firebase Spark...'
                      : 'Pilih foto dari perangkat (JPG, PNG, WebP)'}
                  </div>
                  <div className="text-[11px] text-[#627569] mt-1">
                    Otomatis diubah ukuran (maks 1280px) & dikompres &lt; 320 KB agar hemat kuota
                    Firestore tanpa Storage.
                  </div>
                </button>
                {compressionInfo && (
                  <div className="flex items-center gap-1.5 text-xs text-[#0B5D2A] font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="tabular-nums">{compressionInfo}</span>
                  </div>
                )}
              </div>
            )}

            {sourceTab === 'url' && (
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={heroImageUrl.startsWith('data:image/') ? '' : heroImageUrl}
                  onChange={(e) => {
                    setHeroImageUrl(e.target.value);
                    setImageLoadError(false);
                  }}
                  placeholder="https://contoh-cdn.com/foto-jamur-tiram.jpg"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:border-[#0B5D2A]"
                />
                <p className="text-[11px] text-[#627569]">
                  Tempel URL gambar HTTPS publik (Google Photos CDN, Cloudinary, GitHub Raw, atau
                  hosting gambar lainnya).
                </p>
              </div>
            )}

            {sourceTab === 'preset' && (
              <div className="grid grid-cols-1 gap-2.5">
                {PRESET_IMAGES.map((preset) => {
                  const selected = heroImageUrl === preset.url;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setHeroImageUrl(preset.url);
                        setHeroImageAlt(preset.alt);
                        setImageLoadError(false);
                        setCompressionInfo('');
                      }}
                      className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'border-[#0B5D2A] bg-[#0B5D2A]/5'
                          : 'border-[#E2E8E5] hover:bg-[#F6F8F7]'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.alt}
                        referrerPolicy="no-referrer"
                        className="w-16 h-12 rounded-lg object-cover border border-[#E2E8E5] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#111C15]">{preset.label}</div>
                        <div className="text-[11px] text-[#627569] truncate">
                          {preset.description}
                        </div>
                      </div>
                      {selected && <CheckCircle2 className="w-4 h-4 text-[#0B5D2A] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Text & Alt Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2E8E5]">
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Judul Utama Hero
              </label>
              <input
                type="text"
                maxLength={80}
                required
                value={heroTitle}
                onChange={(e) => setHeroTitle(e.target.value)}
                placeholder="FARMO HUB"
                className="w-full px-3.5 py-2 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Subjudul Hero
              </label>
              <input
                type="text"
                maxLength={160}
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                placeholder="Integrated Mushroom Management System"
                className="w-full px-3.5 py-2 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Tagline Hero
              </label>
              <input
                type="text"
                maxLength={160}
                value={heroTagline}
                onChange={(e) => setHeroTagline(e.target.value)}
                placeholder="Manage Smarter. Grow Better."
                className="w-full px-3.5 py-2 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Teks Alternatif Foto (Alt / SEO)
              </label>
              <input
                type="text"
                maxLength={180}
                required
                value={heroImageAlt}
                onChange={(e) => setHeroImageAlt(e.target.value)}
                placeholder="Budidaya Jamur Tiram Cokelat FARMO HUB"
                className="w-full px-3.5 py-2 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
          </div>

          {/* Overlay Opacity Slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-[#47584D]">
                Kegelapan Overlay Hijau Hutan (Kontras Teks)
              </label>
              <span className="font-mono tabular-nums font-bold text-[#0B5D2A]">
                {overlayOpacity.toFixed(2)} ({Math.round(overlayOpacity * 100)}%)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.85}
              step={0.05}
              value={overlayOpacity}
              onChange={(e) => setOverlayOpacity(Number(e.target.value))}
              className="w-full accent-[#0B5D2A] cursor-pointer"
            />
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E2E8E5]">
            <RippleButton
              type="button"
              variant="secondary"
              disabled={resetting || saving}
              onClick={handleReset}
              className="px-4 py-2.5 text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {resetting ? 'Mereset...' : 'Reset Default'}
            </RippleButton>
            <RippleButton
              type="submit"
              disabled={saving || compressing}
              className="px-5 py-2.5 text-xs"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Menerbitkan...' : 'Simpan & Terbitkan Live'}
            </RippleButton>
          </div>
        </div>
      </form>

      {/* Full Split-Screen Preview Modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Pratinjau Landing Page Publik"
        subtitle="Tampilan aktual yang dilihat pengunjung sebelum login"
        maxWidth="2xl"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 rounded-2xl overflow-hidden border border-[#E2E8E5] bg-[#F5F6F3]">
          <div className="md:col-span-6">{renderHeroPreview(true)}</div>
          <div className="md:col-span-6 p-8 flex items-center justify-center">
            <div className="w-full max-w-xs bg-white border border-[#E2E8E5] rounded-3xl p-6 space-y-4 shadow-sm">
              <div className="grid grid-cols-2 p-1 bg-[#F2F4F2] rounded-xl text-xs font-semibold text-center">
                <div className="py-1.5 rounded-lg bg-[#0B5D2A] text-white">Masuk</div>
                <div className="py-1.5 text-[#54675B]">Daftar</div>
              </div>
              <div className="py-2.5 px-4 rounded-xl border border-[#E2E8E5] text-xs font-semibold text-center text-[#111C15]">
                Lanjutkan dengan Google
              </div>
              <div className="text-[11px] text-center text-[#627569]">
                Satu akun Google terverifikasi untuk seluruh workspace kumbung Anda.
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
