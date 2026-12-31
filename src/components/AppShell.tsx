import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookText,
  Building2,
  CheckCircle2,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  QrCode,
  Search,
  Sprout,
  Thermometer,
  X,
} from 'lucide-react';
import type { ActivePage, AuthUserProfile, Registration, Role, WorkspaceData } from '../types';
import {
  SIDEBAR_NAVIGATION,
  filterNavTreeByRole,
  findNavNodeByRoute,
  type NavNode,
} from '../config/navigation';
import { listRegistrations } from '../services/dataService';
import { isFirebaseConfigured, PRIMARY_TENANT_ID } from '../lib/firebase';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';
import { BrandLogo } from './BrandLogo';
import { ThemeSwitcher } from './ThemeSwitcher';
import { CardListSkeleton } from './SkeletonShimmer';
import { RippleButton } from './RippleButton';
import { GlobalSearchModal } from './GlobalSearchModal';
import { NotificationPopover } from './NotificationPopover';
import { SidebarNav } from './SidebarNav';
import { Modal } from './Modal';
import { PwaStatusControls } from './PwaStatusControls';

const ROLE_LABELS: Record<Role, string> = {
  management: 'Management',
  pengelola: 'Pengelola',
  investor: 'Investor',
};

interface AppShellProps {
  activeRoute: string;
  onNavigateRoute: (route: string) => void;
  onNavigatePage: (page: ActivePage) => void;
  role: Role;
  isSuperAdmin: boolean;
  currentInvestorId: string;
  workspaceData: WorkspaceData;
  farmName: string;
  tenantId: string;
  user: AuthUserProfile;
  onSwitchWorkspace?: (tenantId: string, farmName: string) => Promise<void>;
  onInspectPartnerReadOnly?: (tenantId: string) => void;
  onOpenFounderWorkspaceSelector?: () => void;
  onSwitchPreviewRole?: (role: Role) => void;
  onOpenQrScanner?: () => void;
  maintenanceBannerActive?: boolean;
  onLogout: () => Promise<void>;
  children: ReactNode;
}

export function AppShell({
  activeRoute,
  onNavigateRoute,
  onNavigatePage,
  role,
  isSuperAdmin,
  currentInvestorId,
  workspaceData,
  farmName,
  tenantId,
  user,
  onSwitchWorkspace,
  onInspectPartnerReadOnly,
  onOpenFounderWorkspaceSelector,
  onSwitchPreviewRole,
  onOpenQrScanner,
  maintenanceBannerActive = false,
  onLogout,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [partnerWorkspaces, setPartnerWorkspaces] = useState<Registration[]>([]);
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(false);

  useBodyScrollLock(mobileOpen);

  // Global Cmd/Ctrl + K keyboard shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Load active partner tenants when Super Admin opens Ganti Workspace modal
  useEffect(() => {
    if (!workspaceModalOpen || !isSuperAdmin) return;
    setLoadingWorkspaces(true);
    void listRegistrations()
      .then((list) => setPartnerWorkspaces(list.filter((r) => r.status === 'active' && r.tenantId)))
      .catch(() => {})
      .finally(() => setLoadingWorkspaces(false));
  }, [workspaceModalOpen, isSuperAdmin]);

  const navTree = useMemo(
    () =>
      filterNavTreeByRole(
        SIDEBAR_NAVIGATION,
        role,
        isSuperAdmin,
        workspaceData.tenant.enabledModules
      ),
    [role, isSuperAdmin, workspaceData.tenant.enabledModules]
  );

  const currentNode = useMemo(() => {
    if (activeRoute === '/founder-control-center') {
      return { label: 'Founder Control Center' };
    }
    return findNavNodeByRoute(navTree, activeRoute);
  }, [navTree, activeRoute]);

  const handleSelectNode = (node: NavNode) => {
    if (node.route) {
      onNavigateRoute(node.route);
    }
    setMobileOpen(false);
    setFabOpen(false);
  };

  const handleOpenFounderCenter = () => {
    onNavigateRoute('/founder-control-center');
    setMobileOpen(false);
  };

  const handleWorkspaceSwitcherClick = () => {
    setMobileOpen(false);
    if (isSuperAdmin && onOpenFounderWorkspaceSelector) {
      onOpenFounderWorkspaceSelector();
      return;
    }
    setWorkspaceModalOpen(true);
  };

  return (
    <div className="h-screen overflow-hidden bg-[#F6F8F7] dark:bg-[#07110B] text-[#111C15] dark:text-[#E8F3EC] flex transition-colors duration-200">
      {/* Desktop Clean Floating White Glass Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 84 : 284 }}
        transition={{ duration: 0.25, ease: EASE_IOS }}
        className="hidden lg:flex lg:flex-col shrink-0 h-[calc(100vh-24px)] ml-3 my-3 bg-white/95 dark:bg-[#0F1F17]/95 backdrop-blur-xl border border-[#E6ECE8] dark:border-[#1E3328] shadow-[0_8px_32px_rgba(7,17,11,0.05)] rounded-3xl overflow-hidden z-20"
      >
        {/* Brand Header */}
        <div className="px-4 py-4 border-b border-[#E6ECE8] dark:border-[#1E3328] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size="sm" framed />
            <AnimatePresence initial={false}>
              {!collapsed && (
                <motion.div
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.2, ease: EASE_IOS }}
                  className="min-w-0"
                >
                  <div className="font-bold text-[15px] tracking-tight text-[#0B3D2C] dark:text-white truncate">
                    FARMO <span className="text-[#D98A36]">HUB</span>
                  </div>
                  <div className="text-[11px] text-[#627569] dark:text-[#96B09F] truncate">
                    {farmName} · {ROLE_LABELS[role]}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            className="p-1.5 rounded-xl text-[#627569] dark:text-[#96B09F] hover:text-[#0B3D2C] dark:hover:text-white hover:bg-[#F3F6F4] dark:hover:bg-[#162B20] transition-colors shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </motion.button>
        </div>

        {/* 3-Level Nested Accordion Menu + Sticky Footer */}
        <SidebarNav
          navTree={navTree}
          activeRoute={activeRoute}
          collapsed={collapsed}
          isSuperAdmin={isSuperAdmin}
          onSelectNode={handleSelectNode}
          onOpenFounderCenter={handleOpenFounderCenter}
          onOpenWorkspaceSwitcher={handleWorkspaceSwitcherClick}
          onLogout={() => {
            void onLogout();
          }}
        />
      </motion.aside>

      {/* Main Content Area (Header fixed, only <main> scrolls) */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Floating Glass Capsule Top Bar */}
        <header className="shrink-0 z-30 px-4 sm:px-6 pt-3 pb-2 bg-[#F6F8F7]/85 dark:bg-[#07110B]/85 backdrop-blur-md">
          <div className="bg-white/90 dark:bg-[#0F1F17]/90 backdrop-blur-xl border border-[#E6ECE8] dark:border-[#1E3328] shadow-[0_4px_20px_rgba(7,17,11,0.04)] rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={() => setMobileOpen(true)}
                aria-label="Buka navigasi"
                className="lg:hidden p-2 -ml-1 rounded-xl text-[#365246] dark:text-[#B8CEC0] hover:bg-[#F3F6F4] dark:hover:bg-[#162B20]"
              >
                <Menu className="w-5 h-5" />
              </motion.button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-semibold text-[#627569] dark:text-[#96B09F] hidden sm:inline truncate">
                  {farmName}
                </span>
                <span className="text-[#B8C4BC] dark:text-[#2D4A3B] hidden sm:inline">/</span>
                <span className="font-bold text-[#0B3D2C] dark:text-white truncate">
                  {currentNode?.label || 'Dashboard'}
                </span>
                {maintenanceBannerActive && isSuperAdmin && (
                  <button
                    type="button"
                    onClick={handleOpenFounderCenter}
                    className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FEF6EC] dark:bg-[#23190B] border border-[#F0C88F] dark:border-[#5E3E14] text-[11px] font-bold text-[#A86217] dark:text-[#F5B971] whitespace-nowrap shrink-0"
                  >
                    Maintenance Mode AKTIF
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* PWA Offline Indicator & Install Button */}
              <PwaStatusControls />

              {/* Scan QR Rak / Batch Baglog */}
              {onOpenQrScanner && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={onOpenQrScanner}
                  title="Scan QR Label Rak / Batch Baglog"
                  aria-label="Scan QR Label Rak"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1B3527] border border-[#CBE0D3] dark:border-[#244533] text-xs font-semibold text-[#0B5D2A] dark:text-[#6EE7B7] transition-colors whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">Scan QR</span>
                </motion.button>
              )}

              {/* Global Fuzzy Search Trigger (Cmd/Ctrl + K) */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] hover:bg-[#EDF3EF] dark:hover:bg-[#162B20] border border-[#E2E8E5] dark:border-[#1E3328] text-xs text-[#365246] dark:text-[#B8CEC0] transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B3D2C]/30"
              >
                <Search className="w-3.5 h-3.5 text-[#0B3D2C] dark:text-[#86EFAC]" />
                <span className="hidden md:inline">Cari cepat...</span>
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-[#627569] dark:text-[#96B09F] bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-md">
                  ⌘K
                </kbd>
              </motion.button>

              {/* Icon-Only Theme Switcher (Light / Dark / System) */}
              <ThemeSwitcher layoutId="topbar-theme-pill" />

              {/* Origin-Aware Notifications Popover */}
              <NotificationPopover
                data={workspaceData}
                role={role}
                onNavigate={onNavigatePage}
              />

              {role !== 'investor' && (
                <RippleButton
                  type="button"
                  onClick={() => onNavigateRoute('/akuntansi/input-transaksi')}
                  className="hidden sm:inline-flex px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                >
                  <BookText className="w-3.5 h-3.5" />
                  Catat Transaksi
                </RippleButton>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Viewport Canvas */}
        <main className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 pb-24 sm:pb-10">
          <div className="max-w-[1440px] w-full mx-auto">{children}</div>
        </main>
      </div>

      {/* Origin-Aware Mobile Quick Action FAB */}
      {role !== 'investor' && (
        <div className="sm:hidden fixed bottom-5 right-5 z-40 flex flex-col items-end">
          <AnimatePresence>
            {fabOpen && (
              <motion.div
                initial={{ opacity: 0, scale: 0.85, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.88, y: 8 }}
                transition={{ duration: 0.25, ease: EASE_IOS }}
                className="origin-bottom-right mb-3 w-52 bg-white/95 backdrop-blur-xl border border-[#E6ECE8] rounded-2xl shadow-[0_14px_36px_rgba(7,17,11,0.16)] p-1.5 space-y-1"
              >
                {onOpenQrScanner && (
                  <button
                    type="button"
                    onClick={() => {
                      setFabOpen(false);
                      onOpenQrScanner();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#0B5D2A] bg-[#EDF3EF]/70 hover:bg-[#EDF3EF]"
                  >
                    <QrCode className="w-4 h-4 text-[#0B5D2A]" />
                    Scan QR Rak Baglog
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onNavigateRoute('/operasional/panen');
                    setFabOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#111C15] hover:bg-[#F3F6F4]"
                >
                  <Sprout className="w-4 h-4 text-[#0B3D2C]" />
                  Input Panen Harian
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNavigateRoute('/operasional/iklim');
                    setFabOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#111C15] hover:bg-[#F3F6F4]"
                >
                  <Thermometer className="w-4 h-4 text-[#B77928]" />
                  Input Suhu & RH
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNavigateRoute('/akuntansi/input-transaksi');
                    setFabOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#111C15] hover:bg-[#F3F6F4]"
                >
                  <BookText className="w-4 h-4 text-[#0B3D2C]" />
                  Catat Transaksi
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <RippleButton
            type="button"
            onClick={() => setFabOpen((o) => !o)}
            aria-label="Aksi cepat lapangan"
            className="w-13 h-13 rounded-2xl shadow-[0_10px_28px_rgba(11,61,44,0.35)]"
          >
            <motion.span
              animate={{ rotate: fabOpen ? 45 : 0 }}
              transition={SPRING_TACTILE}
              className="flex items-center justify-center"
            >
              <Plus className="w-5 h-5" />
            </motion.span>
          </RippleButton>
        </div>
      )}

      {/* Mobile Slide-In Drawer with Dark Backdrop Blur */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            key="mobile-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: EASE_IOS }}
            className="fixed inset-0 z-50 lg:hidden bg-[#07110B]/55 backdrop-blur-sm flex p-2.5 overscroll-contain"
            onClick={() => setMobileOpen(false)}
          >
            <motion.div
              key="mobile-drawer-panel"
              initial={{ x: -320, opacity: 0.85 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -320, opacity: 0.85 }}
              transition={{ duration: 0.25, ease: EASE_IOS }}
              className="w-[292px] max-w-[86vw] bg-white border border-[#E6ECE8] rounded-3xl h-full flex flex-col shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-4 border-b border-[#E6ECE8] dark:border-[#1E3328] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandLogo size="sm" framed />
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#0B3D2C] dark:text-white truncate">
                      FARMO <span className="text-[#D98A36]">HUB</span>
                    </div>
                    <div className="text-[11px] text-[#627569] dark:text-[#96B09F] truncate">
                      {farmName} · {ROLE_LABELS[role]}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Tutup navigasi"
                  className="p-2 rounded-xl text-[#54675B] dark:text-[#96B09F] hover:bg-[#F3F6F4] dark:hover:bg-[#162B20]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <SidebarNav
                navTree={navTree}
                activeRoute={activeRoute}
                collapsed={false}
                isSuperAdmin={isSuperAdmin}
                onSelectNode={handleSelectNode}
                onOpenFounderCenter={handleOpenFounderCenter}
                onOpenWorkspaceSwitcher={handleWorkspaceSwitcherClick}
                onLogout={() => {
                  setMobileOpen(false);
                  void onLogout();
                }}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Multi-Tenant Workspace Switcher Modal ("Ganti Workspace") */}
      <Modal
        open={workspaceModalOpen}
        onClose={() => setWorkspaceModalOpen(false)}
        title="Ganti Workspace Multi-Tenant"
        subtitle={`Akun aktif: ${user.displayName} (${user.email})`}
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-[#EDF3EF] border border-[#CBE0D3] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#0B3D2C] text-white flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#0B3D2C] truncate">{farmName}</div>
                <div className="text-xs text-[#365246] font-mono truncate">
                  {tenantId} · Peran: {ROLE_LABELS[role]}
                </div>
              </div>
            </div>
            <CheckCircle2 className="w-5 h-5 text-[#0B3D2C] shrink-0" />
          </div>

          {!isFirebaseConfigured && onSwitchPreviewRole && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#54675B]">
                Simulasi Peran RBAC (Mode Pratinjau Lokal)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['management', 'pengelola', 'investor'] as Role[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onSwitchPreviewRole(r);
                      setWorkspaceModalOpen(false);
                    }}
                    className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                      role === r
                        ? 'bg-[#0B3D2C] text-white border-[#0B3D2C]'
                        : 'bg-white text-[#365246] border-[#E6ECE8] hover:bg-[#F3F6F4]'
                    }`}
                  >
                    {ROLE_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {isSuperAdmin && onSwitchWorkspace && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#54675B]">
                Daftar Workspace Farm Aktif (Akses Super Admin)
              </div>
              {loadingWorkspaces ? (
                <CardListSkeleton count={2} />
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto sidebar-scroll">
                  <button
                    type="button"
                    onClick={async () => {
                      await onSwitchWorkspace(PRIMARY_TENANT_ID, 'Tiramo Farm');
                      setWorkspaceModalOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                      tenantId === PRIMARY_TENANT_ID
                        ? 'border-[#0B3D2C] bg-[#EDF3EF]'
                        : 'border-[#E6ECE8] hover:bg-[#F3F6F4]'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-[#111C15]">Tiramo Farm</div>
                      <div className="text-[11px] font-mono text-[#627569]">{PRIMARY_TENANT_ID}</div>
                    </div>
                    {tenantId === PRIMARY_TENANT_ID && (
                      <span className="text-[11px] font-semibold text-[#0B3D2C]">Aktif</span>
                    )}
                  </button>

                  {partnerWorkspaces
                    .filter((p) => p.tenantId !== PRIMARY_TENANT_ID)
                    .map((p) => (
                      <button
                        key={p.uid}
                        type="button"
                        onClick={() => {
                          setWorkspaceModalOpen(false);
                          if (onInspectPartnerReadOnly) {
                            onInspectPartnerReadOnly(p.tenantId);
                          } else {
                            onNavigateRoute('/founder-control-center');
                          }
                        }}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-[#E6ECE8] hover:bg-[#F3F6F4] text-left transition-colors"
                      >
                        <div>
                          <div className="text-xs font-bold text-[#111C15]">{p.farmName}</div>
                          <div className="text-[11px] font-mono text-[#627569]">
                            {p.tenantId} · {p.city}
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-[#0B5D2A]">
                          Overview (Read-Only)
                        </span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {!isSuperAdmin && isFirebaseConfigured && (
            <p className="text-xs text-[#627569] leading-relaxed">
              Akun Anda terhubung ke workspace <strong>{farmName}</strong>. Hubungi Owner Farm atau
              Admin FARMO HUB apabila Anda ingin ditambahkan ke workspace farm lainnya.
            </p>
          )}
        </div>
      </Modal>

      {/* Global Fuzzy Search Modal (Cmd/Ctrl + K) */}
      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        data={workspaceData}
        role={role}
        isSuperAdmin={isSuperAdmin}
        currentInvestorId={currentInvestorId}
        onNavigate={onNavigatePage}
        onNavigateRoute={onNavigateRoute}
      />
    </div>
  );
}
