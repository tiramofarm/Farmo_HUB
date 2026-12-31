import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isFounderUser } from './lib/constants';
import { isFirebaseConfigured, PRIMARY_TENANT_ID } from './lib/firebase';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { formatBillingSyncError } from './services/billingSyncService';
import {
  formatAccountingStatusError,
  updateTransactionPaymentStatusSafely,
  type AccountingPaymentStatus,
} from './services/accountingStatusService';
import {
  appendAuditLog,
  appendTransactionToConsolidatedInvoice,
  archiveCycleRecords,
  bulkImportCollection,
  type BulkImportCollectionName,
  createConsolidatedInvoice,
  DEFAULT_LANDING_CONTENT,
  DEFAULT_LANDING_PAGE_CONFIG,
  DEFAULT_SYSTEM_GLOBAL_CONFIG,
  deleteAttendanceLog,
  deleteBaglogBatch,
  deleteBaglogProduction,
  deleteClimateLog,
  deleteConsolidatedInvoice,
  deleteContaminationLog,
  deleteInventoryItem,
  deleteMasterItem,
  deletePartnerAnnouncement,
  deletePreOrder,
  deleteProcessedProduct,
  deleteProductionLog,
  deleteProfitSharingSnapshot,
  deleteReceiptAndRollbackInvoice,
  deleteSellerItem,
  deleteSopTask,
  deleteTenantMember,
  deleteTransaction,
  deleteUnitItem,
  issueReceiptAndSyncInvoice,
  loadLatestActiveSystemAnnouncement,
  loadPartnerAnnouncements,
  loadSystemGlobalConfig,
  markProfitSharingPaidWithPmd,
  pingTenantLastActive,
  type ReceiptInvoiceTxPatch,
  recordConsolidatedInvoicePayment,
  resetWorkspaceData,
  type ResetProgressState,
  type ResetWorkspaceMode,
  restoreWorkspaceJSON,
  saveAttendanceLog,
  saveBaglogBatch,
  saveBaglogProduction,
  saveClimateLog,
  saveClimateLogsBulk,
  saveContaminationLog,
  saveDocumentTemplate,
  saveInventoryItem,
  saveInvestorConfirmationOnSnapshot,
  saveInvoiceTemplate,
  saveMasterItem,
  savePartnerAnnouncement,
  savePreOrder,
  saveProcessedProduct,
  saveProductionLog,
  saveProfitSharingSnapshot,
  saveSellerItem,
  saveSopTask,
  saveTenantMember,
  saveTenantSettings,
  saveTransaction,
  saveUnitItem,
  saveWorkspacePaymentQris,
  saveNumberFormatSettings,
  loadPlatformBillingQris,
  subscribeLandingContent,
  subscribeLandingPageConfig,
  subscribeTenantDocument,
  syncParentInvoiceFromTransaction,
  archiveCycleWithSummary,
} from './services/dataService';
import type {
  ActivePage,
  AttendanceLog,
  AuditAction,
  BaglogBatch,
  BaglogProductionBatch,
  ClimateLog,
  ConsolidatedInvoice,
  ContaminationLog,
  CycleSummary,
  DocumentTemplateSettings,
  GlobalFilterState,
  InventoryItem,
  InvoiceSettlementStatus,
  InvoiceTemplateSettings,
  LandingContentConfig,
  LandingPageConfig,
  MasterItem,
  NumberFormatSettings,
  PartnerAnnouncement,
  PreOrder,
  ProcessedProductBatch,
  ProductionLog,
  ProfitSharingSnapshot,
  QrisPaymentConfig,
  Receipt,
  Role,
  SellerItem,
  SopTask,
  SystemAnnouncement,
  SystemGlobalConfig,
  TenantMember,
  TenantSettings,
  Transaction,
  UnitItem,
  WorkspaceData,
} from './types';
import { MotionConfig } from 'framer-motion';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppShell } from './components/AppShell';
import { BrandLogo } from './components/BrandLogo';
import { AppLoadingScreen, useSmoothLoadingOverlay } from './components/AppLoadingScreen';
import { DashboardSkeleton } from './components/SkeletonShimmer';
import { ToastHost, notify } from './components/ToastHost';
import { PrintPreviewModal } from './components/PrintPreviewModal';
import {
  BatchQuickActionModal,
  QrLabelPrintModal,
  QrScannerModal,
  findBatchByScannedIdentifier,
} from './components/QrBatchTools';
import type { PrintDocumentConfig } from './types/print';
import { isDateInClosedPeriod } from './utils/accounting';
import { DuplicateMasterCodeError } from './utils/masterCode';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
  resolveWorkspaceWithMasterData,
} from './utils/masterResolver';
import { normalizePaymentStatus } from './utils/paymentStatusHelper';
import {
  findMatchingOpenInvoiceForTransaction,
  getInvoiceAllSourceTransactionIds,
  rebuildConsolidatedInvoiceFromTransactions,
} from './services/invoiceService';
import { Modal } from './components/Modal';
import { RippleButton } from './components/RippleButton';
import { formatDateID, formatIDR, formatNumber } from './utils/format';
import { GitMerge } from 'lucide-react';
import { DataSyncProvider, writeMasterCache } from './context/DataSyncContext';
import { AuthGatePage } from './pages/AuthGatePage';
import { FounderWorkspaceSelectorPage } from './pages/FounderWorkspaceSelectorPage';
import { DashboardPage } from './pages/DashboardPage';
import { StatisticsPage } from './pages/StatisticsPage';
import { OperationalHubPage, type OperationalTab } from './pages/OperationalHubPage';
import { InvestorHubPage, type InvestorHubTab } from './pages/InvestorHubPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { InvestorsPage } from './pages/InvestorsPage';
import { ProfitSharingPage } from './pages/ProfitSharingPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { AccountingPage } from './pages/AccountingPage';
import { MasterDataPage } from './pages/MasterDataPage';
import { InvoiceTemplatePage } from './pages/InvoiceTemplatePage';
import { DocumentTemplatePage } from './pages/DocumentTemplatePage';
import { PaymentQrisSettingsPage } from './pages/PaymentQrisSettingsPage';
import { NumberFormatSettingsPage } from './pages/NumberFormatSettingsPage';
import { GuidePage } from './pages/GuidePage';
import { sanitizeQrisConfig } from './utils/qrisHelper';
import { FarmoAiPage } from './pages/FarmoAiPage';
import { GoogleCalendarPage } from './pages/GoogleCalendarPage';
import { GoogleDrivePage } from './pages/GoogleDrivePage';
import { SuperAdminMitraPage } from './pages/SuperAdminMitraPage';
import {
  MaintenanceModeScreen,
  TenantBlockedScreen,
} from './components/MaintenanceModeScreen';
import { evaluateTenantExpiry } from './utils/tenantGovernance';
import {
  SIDEBAR_NAVIGATION,
  filterNavTreeByRole,
  findFirstAllowedRoute,
  findNavNodeByRoute,
  getModuleKeyForRoute,
  resolveDefaultRouteForPage,
} from './config/navigation';

function readInitialRouteFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const rawHash = window.location.hash.replace(/^#/, '').trim();
  if (rawHash.startsWith('/')) return rawHash.split('?')[0];
  const path = window.location.pathname;
  if (path && path !== '/' && path.startsWith('/')) return path;
  return '';
}

function readPreviewLandingFromLocation(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('previewLanding') === '1';
}

function readScanParamFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const searchScan = new URLSearchParams(window.location.search).get('scan');
  if (searchScan && searchScan.trim()) return searchScan.trim();
  const rawHash = window.location.hash;
  if (rawHash.includes('?')) {
    const hashQuery = rawHash.split('?')[1] || '';
    const hashScan = new URLSearchParams(hashQuery).get('scan');
    if (hashScan && hashScan.trim()) return hashScan.trim();
  }
  return null;
}

function FamoHubApp() {
  const {
    authReady,
    user,
    isSuperAdmin: superAdmin,
    authLoading,
    googleLoading,
    authError,
    accessError,
    popupBlockedNotice,
    workspaceLink,
    registration,
    workspaceData,
    loadingWorkspace,
    googleAccessToken,
    connectingCalendar,
    setWorkspaceData,
    loginWithGoogle,
    loginWithGoogleRedirect,
    connectGoogleCalendar,
    connectGoogleWorkspace,
    invalidateGoogleAccessToken,
    loginWithEmail,
    registerWithEmail,
    resetPassword,
    loginWithPreview,
    switchPreviewRole,
    switchWorkspace,
    submitRegistration,
    refreshAccess,
    reloadWorkspace,
    logout,
  } = useAuth();
  const [masterSyncVersion, setMasterSyncVersion] = useState(0);
  const [printDoc, setPrintDoc] = useState<PrintDocumentConfig | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [quickBatch, setQuickBatch] = useState<BaglogBatch | null>(null);
  const [singleQrPrintBatch, setSingleQrPrintBatch] = useState<BaglogBatch | null>(null);
  const [pendingScanId, setPendingScanId] = useState<string | null>(() => readScanParamFromLocation());
  const [pendingAutoMerge, setPendingAutoMerge] = useState<{
    tx: Transaction;
    targetInvoice: ConsolidatedInvoice;
  } | null>(null);
  const [mergingToInvoice, setMergingToInvoice] = useState(false);
  const [pendingReceiptInvoiceId, setPendingReceiptInvoiceId] = useState<string>('');

  // Single Source of Truth: dynamically resolve all display names & live calculations from Master Data
  const resolvedWorkspaceData = useMemo(
    () => (workspaceData ? resolveWorkspaceWithMasterData(workspaceData) : null),
    [workspaceData]
  );
  const [landingConfig, setLandingConfig] = useState<LandingPageConfig>(
    DEFAULT_LANDING_PAGE_CONFIG
  );
  const [landingContent, setLandingContent] = useState<LandingContentConfig>(
    DEFAULT_LANDING_CONTENT
  );
  const [previewLandingMode, setPreviewLandingMode] = useState<boolean>(() =>
    readPreviewLandingFromLocation()
  );
  const [inspectPartnerTenantId, setInspectPartnerTenantId] = useState<string | null>(null);
  const [announcements, setAnnouncements] = useState<PartnerAnnouncement[]>([]);
  const [systemConfig, setSystemConfig] = useState<SystemGlobalConfig>(
    DEFAULT_SYSTEM_GLOBAL_CONFIG
  );
  const [activeSystemAnnouncement, setActiveSystemAnnouncement] =
    useState<SystemAnnouncement | null>(null);
  const [billingQris, setBillingQris] = useState<QrisPaymentConfig>(() =>
    sanitizeQrisConfig(null, 'FARMO HUB')
  );

  const refreshSystemPlatformSignals = useCallback(() => {
    void loadSystemGlobalConfig().then(setSystemConfig).catch(() => {});
    void loadLatestActiveSystemAnnouncement()
      .then(setActiveSystemAnnouncement)
      .catch(() => {});
    void loadPlatformBillingQris().then(setBillingQris).catch(() => {});
  }, []);

  // Real-time subscription to public platform_config/landing_page & systemConfig/landingContent
  useEffect(() => {
    const unsubscribeHero = subscribeLandingPageConfig((cfg) => {
      setLandingConfig(cfg);
    });
    const unsubscribeContent = subscribeLandingContent((content) => {
      setLandingContent(content);
    });
    void loadPartnerAnnouncements().then(setAnnouncements).catch(() => {});
    return () => {
      unsubscribeHero();
      unsubscribeContent();
    };
  }, []);

  // Load systemConfig/global, latest active systemAnnouncement, & platform_config/billing_qris once signed in
  useEffect(() => {
    if (!authReady || !user) return;
    refreshSystemPlatformSignals();
  }, [authReady, user?.uid, refreshSystemPlatformSignals]);

  // Lightweight 1-per-session heartbeat on tenants/{tenantId}.lastActiveAt
  useEffect(() => {
    if (!user || !workspaceLink?.tenantId) return;
    void pingTenantLastActive(workspaceLink.tenantId, user.uid);
  }, [user?.uid, workspaceLink?.tenantId]);

  const initialRawRouteRef = useRef<string>(readInitialRouteFromLocation());
  const [activeRoute, setActiveRoute] = useState<string>(
    () => initialRawRouteRef.current || '/dashboard'
  );
  const [switchingWorkspace, setSwitchingWorkspace] = useState<boolean>(false);
  const [initialSyncLoading, setInitialSyncLoading] = useState<boolean>(false);
  const lastSyncedTenantIdRef = useRef<string | null>(null);
  const prevUserUidRef = useRef<string | null>(null);
  const founderBootHandledRef = useRef<boolean>(false);
  const [globalFilter, setGlobalFilter] = useState<GlobalFilterState>({
    year: 'ALL',
    month: 'ALL',
    cycleId: 'ALL',
    startDate: '',
    endDate: '',
  });

  // Trigger brief initial DataSyncContext hydration wave whenever a newly resolved workspace tenant mounts
  useEffect(() => {
    const resolvedId = resolvedWorkspaceData?.tenant.id || null;
    if (!resolvedId) {
      lastSyncedTenantIdRef.current = null;
      setInitialSyncLoading(false);
      return;
    }
    if (lastSyncedTenantIdRef.current !== resolvedId) {
      lastSyncedTenantIdRef.current = resolvedId;
      setInitialSyncLoading(true);
      const timer = window.setTimeout(() => setInitialSyncLoading(false), 120);
      return () => window.clearTimeout(timer);
    }
  }, [resolvedWorkspaceData?.tenant.id]);

  const isRawAppLoading =
    !authReady ||
    authLoading ||
    (Boolean(user) && loadingWorkspace) ||
    switchingWorkspace ||
    initialSyncLoading;

  const showAppLoading = useSmoothLoadingOverlay(isRawAppLoading, {
    minDisplayMs: 300,
    maxTimeoutMs: 10000,
  });

  // Sync browser hash changes (back/forward or direct hash URL) + ?scan={batchId}
  useEffect(() => {
    const onHashChange = () => {
      const next = readInitialRouteFromLocation();
      setActiveRoute(next || '/dashboard');
      const scanId = readScanParamFromLocation();
      if (scanId) setPendingScanId(scanId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Resolve ?scan={batchId} deep-link once workspace data is loaded
  useEffect(() => {
    if (!pendingScanId || !resolvedWorkspaceData) return;
    const matched = findBatchByScannedIdentifier(
      resolvedWorkspaceData.baglogBatches || [],
      pendingScanId
    );
    if (matched) {
      setQuickBatch(matched);
      setActiveRoute('/operasional/batch');
      notify.success(`QR Rak ${matched.code} (${matched.rackCode}) terbaca!`);
    } else {
      notify.warning(`Kode QR batch "${pendingScanId}" tidak ditemukan di workspace ini.`);
    }
    setPendingScanId(null);
    if (typeof window !== 'undefined' && window.location.search.includes('scan=')) {
      const cleanUrl = `${window.location.origin}/#/operasional/batch`;
      window.history.replaceState(null, '', cleanUrl);
    }
  }, [pendingScanId, resolvedWorkspaceData]);

  const navigateToRoute = useCallback((route: string) => {
    const normalized = route.startsWith('/') ? route : `/${route}`;
    setActiveRoute(normalized);
    if (typeof window !== 'undefined' && window.location.hash !== `#${normalized}`) {
      window.location.hash = `#${normalized}`;
    }
  }, []);

  const navigateToPage = useCallback(
    (page: ActivePage) => {
      navigateToRoute(resolveDefaultRouteForPage(page));
    },
    [navigateToRoute]
  );

  // Founder Workspace Selection Landing Flow (/select-workspace) & strict Founder route guard
  const lastDeniedFounderRouteRef = useRef<string>('');
  const isStrictFounder = Boolean(superAdmin && isFounderUser(user));
  const effectiveRole: Role = isStrictFounder
    ? 'management'
    : workspaceLink?.role || 'pengelola';

  // Real-time tenant subscription so Founder updates (maxMembers, enabledModules, status, plan, validUntil) apply immediately
  useEffect(() => {
    const activeTenantId = workspaceLink?.tenantId;
    if (!activeTenantId || !isFirebaseConfigured) return;
    return subscribeTenantDocument(activeTenantId, (liveTenant) => {
      setWorkspaceData((prev) => {
        if (!prev || prev.tenant.id !== liveTenant.id) return prev;
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            ...liveTenant,
          },
        };
      });
    });
  }, [workspaceLink?.tenantId, setWorkspaceData]);

  useEffect(() => {
    if (!authReady) return;
    const isFounderOnlyRoute =
      activeRoute === '/founder-control-center' ||
      activeRoute === '/founder-controller' ||
      activeRoute === '/select-workspace';

    if (!user) {
      prevUserUidRef.current = null;
      founderBootHandledRef.current = false;
      if (isFounderOnlyRoute) {
        if (lastDeniedFounderRouteRef.current !== `anon:${activeRoute}`) {
          lastDeniedFounderRouteRef.current = `anon:${activeRoute}`;
          notify.error('Akses ditolak. Hanya akun Founder resmi yang diizinkan.');
        }
        navigateToRoute('/dashboard');
      }
      return;
    }

    const currentUid = user.uid;
    const prevUid = prevUserUidRef.current;
    const isFreshLogin = prevUid !== currentUid;
    prevUserUidRef.current = currentUid;

    if (isStrictFounder) {
      lastDeniedFounderRouteRef.current = '';
      if (isFreshLogin && !founderBootHandledRef.current) {
        founderBootHandledRef.current = true;
        const bootRaw = initialRawRouteRef.current;
        if (!bootRaw || bootRaw === '/' || bootRaw === '/select-workspace' || bootRaw === '/dashboard') {
          navigateToRoute('/select-workspace');
        }
      }
    } else if (isFounderOnlyRoute) {
      if (lastDeniedFounderRouteRef.current !== `${currentUid}:${activeRoute}`) {
        lastDeniedFounderRouteRef.current = `${currentUid}:${activeRoute}`;
        notify.error('Akses ditolak. Hanya akun Founder resmi yang diizinkan.');
      }
      navigateToRoute('/dashboard');
    }
  }, [authReady, user, isStrictFounder, activeRoute, navigateToRoute]);

  // Resolve activePage, subTab, subView from declarative navigation config
  const resolvedNav =
    activeRoute === '/founder-control-center' || activeRoute === '/founder-controller'
      ? { page: 'mitra' as ActivePage, subTab: undefined, subView: undefined }
      : activeRoute === '/investor/profit-sharing'
        ? { page: 'profit_sharing' as ActivePage, subTab: undefined, subView: undefined }
        : findNavNodeByRoute(SIDEBAR_NAVIGATION, activeRoute);

  const activePage: ActivePage = resolvedNav?.page || 'dashboard';
  const activeSubTab = resolvedNav?.subTab;
  const activeSubView = resolvedNav?.subView;

  // Enforce RBAC + per-tenant Feature Flags (enabledModules) route access
  useEffect(() => {
    if (!workspaceLink) return;
    const r = workspaceLink.role;
    if (activePage === 'mitra' && !isStrictFounder) {
      if (lastDeniedFounderRouteRef.current !== `${user?.uid || 'u'}:mitra`) {
        lastDeniedFounderRouteRef.current = `${user?.uid || 'u'}:mitra`;
        notify.error('Akses ditolak. Hanya akun Founder resmi yang diizinkan.');
      }
      navigateToRoute('/dashboard');
      return;
    }
    if (
      !isStrictFounder &&
      r === 'pengelola' &&
      ['akuntansi', 'profit', 'investor', 'profit_sharing', 'master', 'mitra'].includes(activePage)
    ) {
      navigateToRoute('/dashboard');
      return;
    }
    if (!isStrictFounder && r === 'investor' && ['absen', 'transaksi', 'master', 'mitra'].includes(activePage)) {
      navigateToRoute('/dashboard');
      return;
    }

    // Feature Flags enforcement for partner workspaces (Founder always has 100% full access)
    const enabledModules = resolvedWorkspaceData?.tenant.enabledModules;
    if (
      !isStrictFounder &&
      Array.isArray(enabledModules) &&
      enabledModules.length > 0 &&
      activeRoute !== '/panduan'
    ) {
      const routeModule = getModuleKeyForRoute(SIDEBAR_NAVIGATION, activeRoute);
      if (routeModule && !enabledModules.includes(routeModule)) {
        const allowedTree = filterNavTreeByRole(
          SIDEBAR_NAVIGATION,
          r,
          false,
          enabledModules
        );
        const fallbackRoute = findFirstAllowedRoute(allowedTree);
        if (fallbackRoute && fallbackRoute !== activeRoute) {
          navigateToRoute(fallbackRoute);
        }
      }
    }
  }, [
    workspaceLink,
    user?.uid,
    activePage,
    activeRoute,
    isStrictFounder,
    resolvedWorkspaceData?.tenant.enabledModules,
    navigateToRoute,
  ]);

  const handlePreviewLogin = (preset: 'superadmin' | 'pengelola' | 'investor' | 'new_partner') => {
    if (preset === 'superadmin') {
      founderBootHandledRef.current = false;
      navigateToRoute('/select-workspace');
    } else {
      navigateToRoute('/dashboard');
    }
    loginWithPreview(preset);
  };

  const handleSwitchPreviewRole = (nextRole: Role) => {
    navigateToRoute('/dashboard');
    switchPreviewRole(nextRole);
  };

  const handleSwitchWorkspace = async (nextTenantId: string, nextFarmName: string) => {
    setSwitchingWorkspace(true);
    try {
      await switchWorkspace(nextTenantId, nextFarmName);
      navigateToRoute('/dashboard');
    } finally {
      setSwitchingWorkspace(false);
    }
  };

  const handleInspectPartnerReadOnly = useCallback(
    (tenantId: string) => {
      setSwitchingWorkspace(true);
      setInspectPartnerTenantId(tenantId);
      navigateToRoute('/founder-control-center');
      window.setTimeout(() => setSwitchingWorkspace(false), 120);
    },
    [navigateToRoute]
  );

  const handleExitLandingPreview = useCallback(() => {
    setPreviewLandingMode(false);
    if (typeof window !== 'undefined' && window.location.search.includes('previewLanding=')) {
      window.history.replaceState(null, '', `${window.location.origin}/#/founder-control-center`);
    }
    navigateToRoute('/founder-control-center');
  }, [navigateToRoute]);

  const handleFounderEnterPrimaryDashboard = async () => {
    setSwitchingWorkspace(true);
    try {
      if (workspaceLink && workspaceLink.tenantId !== PRIMARY_TENANT_ID) {
        await switchWorkspace(PRIMARY_TENANT_ID, 'Tiramo Farm');
      }
      navigateToRoute('/dashboard');
    } finally {
      setSwitchingWorkspace(false);
    }
  };

  const handleFounderEnterControlCenter = useCallback(() => {
    setSwitchingWorkspace(true);
    navigateToRoute('/founder-control-center');
    window.setTimeout(() => setSwitchingWorkspace(false), 120);
  }, [navigateToRoute]);

  const handleLogout = async () => {
    founderBootHandledRef.current = false;
    await logout();
    navigateToRoute('/dashboard');
  };

  const logAudit = async (
    action: AuditAction,
    entityType: string,
    entityLabel: string,
    summary: string,
    beforeSnapshot?: string,
    afterSnapshot?: string
  ) => {
    if (!workspaceLink || !user) return;
    try {
      await appendAuditLog(workspaceLink.tenantId, {
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        actorRole: workspaceLink.role,
        action,
        entityType,
        entityLabel,
        summary,
        beforeSnapshot,
        afterSnapshot,
      });
    } catch {
      // Non-blocking audit log write
    }
  };

  // Mutation handlers
  const handleSaveTransaction = async (tx: Transaction, isNew: boolean) => {
    if (!workspaceLink) return;
    const archivedCycleIds = workspaceData?.settings.archivedCycleIds || [];
    if (archivedCycleIds.includes(tx.cycleId)) {
      notify.warning(
        `Siklus ${tx.cycleId} sudah dikunci & diarsipkan. Tidak dapat menambah atau mengubah transaksi pada siklus ini.`
      );
      return;
    }
    const closedPeriods = workspaceData?.settings.closedPeriods;
    const lockedTarget = isDateInClosedPeriod(tx.date, closedPeriods);
    if (lockedTarget) {
      notify.warning(
        `Periode ${lockedTarget.label} sudah tutup buku (terkunci). Buka kunci di menu Akuntansi → Periode Akuntansi untuk mengubah data.`
      );
      return;
    }
    const existing = !isNew && workspaceData
      ? workspaceData.transactions.find((t) => t.id === tx.id)
      : undefined;
    if (existing) {
      if (archivedCycleIds.includes(existing.cycleId)) {
        notify.warning(
          `Transaksi berasal dari siklus terarsip (${existing.cycleId}) dan tidak dapat diubah.`
        );
        return;
      }
      const lockedOriginal = isDateInClosedPeriod(existing.date, closedPeriods);
      if (lockedOriginal) {
        notify.warning(
          `Transaksi berasal dari periode terkunci (${lockedOriginal.label}) dan tidak dapat diubah.`
        );
        return;
      }
    }
    try {
      const nowIso = new Date().toISOString();
      const parentInvoiceId = tx.invoiceId || existing?.invoiceId;
      const parentInv =
        !isNew && parentInvoiceId && workspaceData
          ? (workspaceData.invoices || []).find((inv) => inv.id === parentInvoiceId)
          : undefined;

      let txToSave: Transaction = tx;
      let recalculatedParentInvoice: ConsolidatedInvoice | null = null;

      if (parentInv && workspaceData) {
        const masterIdx = buildMasterDataIndex(workspaceData.masterItems);
        const payState = classifyPaymentStatus(tx.paymentStatus, tx.paymentStatusId, masterIdx);
        const txPaidEff =
          payState === 'settled' ? tx.total : Math.min(tx.total, Math.max(0, tx.paidAmount || 0));

        const txMap = new Map(workspaceData.transactions.map((t) => [t.id, t]));
        const updatedLiveTx: Transaction = {
          ...tx,
          paidAmount: txPaidEff,
          invoiceId: parentInv.id,
          invoiceNumber: tx.invoiceNumber || parentInv.invoiceNumber,
          paidAt: payState === 'settled' ? tx.paidAt || nowIso : '',
        };
        txMap.set(tx.id, updatedLiveTx);

        const allSourceIds = Array.from(
          new Set([...getInvoiceAllSourceTransactionIds(parentInv), tx.id])
        );
        const liveSourceTxs = allSourceIds
          .map((id) => txMap.get(id))
          .filter((t): t is Transaction => Boolean(t));

        recalculatedParentInvoice = rebuildConsolidatedInvoiceFromTransactions(
          parentInv,
          liveSourceTxs,
          {
            masterItems: workspaceData.masterItems,
            units: workspaceData.units || [],
            sellers: workspaceData.sellers || [],
            fallbackCustomerId: parentInv.pelangganId,
          }
        );

        txToSave = {
          ...updatedLiveTx,
          invoiceStatus: recalculatedParentInvoice.settlementStatus,
        };
      }

      await saveTransaction(workspaceLink.tenantId, txToSave, isNew);

      if (recalculatedParentInvoice) {
        await syncParentInvoiceFromTransaction(workspaceLink.tenantId, recalculatedParentInvoice);
        setMasterSyncVersion((v) => v + 1);
      }

      await logAudit(
        isNew ? 'CREATE' : 'UPDATE',
        'Transaksi',
        `${txToSave.txCode} ${txToSave.txNumber}`,
        `${isNew ? 'Mencatat' : 'Memperbarui'} ${txToSave.description} (${txToSave.counterparty}) senilai Rp ${txToSave.total.toLocaleString('id-ID')}${
          recalculatedParentInvoice
            ? ` · Auto-sync Invoice ${recalculatedParentInvoice.invoiceNumber} (${recalculatedParentInvoice.settlementStatus})`
            : ''
        }`,
        existing ? JSON.stringify({ total: existing.total, status: existing.paymentStatus }) : undefined,
        JSON.stringify({ total: txToSave.total, status: txToSave.paymentStatus })
      );
      await reloadWorkspace();
      notify.success(
        recalculatedParentInvoice
          ? `Transaksi diperbarui & Invoice induk ${recalculatedParentInvoice.invoiceNumber} otomatis berstatus ${recalculatedParentInvoice.settlementStatus}!`
          : isNew
            ? 'Transaksi berhasil dicatat & disinkronkan ke Dashboard, Statistik, dan Jurnal Umum.'
            : 'Transaksi berhasil diperbarui.'
      );

      // Auto-Merge Check: when a new PJL transaction matches an existing open/unpaid invoice
      if (isNew && txToSave.txCode === 'PJL' && !txToSave.invoiceId && workspaceData) {
        const match = findMatchingOpenInvoiceForTransaction(
          workspaceData.invoices || [],
          txToSave
        );
        if (match) {
          setPendingAutoMerge({ tx: txToSave, targetInvoice: match });
        }
      }
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    }
  };

  const handleUpdateTransactionPaymentStatus = async (payload: {
    transaction: Transaction;
    targetStatus: AccountingPaymentStatus;
    paidAmount: number;
    paymentMethod?: string;
    paymentMethodId?: string;
    paymentStatusId?: string;
    paidAt?: string;
    notes?: string;
    attachmentUrl?: string;
    reason?: string;
  }) => {
    if (!workspaceLink || !user) return;
    const tx = payload.transaction;
    const archivedCycleIds = workspaceData?.settings.archivedCycleIds || [];
    if (archivedCycleIds.includes(tx.cycleId)) {
      notify.warning(
        `Transaksi dari siklus terarsip (${tx.cycleId}) sudah dikunci dan statusnya tidak dapat diubah.`
      );
      return;
    }
    const lockedPeriod = isDateInClosedPeriod(tx.date, workspaceData?.settings.closedPeriods);
    if (lockedPeriod) {
      notify.warning(
        `Periode ${lockedPeriod.label} sudah tutup buku (terkunci). Buka kunci di Akuntansi → Periode Akuntansi untuk mengubah status pembayaran.`
      );
      return;
    }
    try {
      const res = await updateTransactionPaymentStatusSafely({
        tenantId: workspaceLink.tenantId,
        transaction: tx,
        targetStatus: payload.targetStatus,
        paidAmount: payload.paidAmount,
        paymentMethod: payload.paymentMethod,
        paymentMethodId: payload.paymentMethodId,
        paymentStatusId: payload.paymentStatusId,
        paidAt: payload.paidAt,
        notes: payload.notes,
        attachmentUrl: payload.attachmentUrl,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        actorRole: effectiveRole,
        reason: payload.reason,
        allTransactions: workspaceData?.transactions || [],
        allInvoices: workspaceData?.invoices || [],
        masterItems: workspaceData?.masterItems || [],
        units: workspaceData?.units || [],
        sellers: workspaceData?.sellers || [],
      });

      // Local preview fallback state update when Firebase is not configured
      if (!isFirebaseConfigured) {
        const updatedTx: Transaction = {
          ...tx,
          paidAmount: res.paidAmount,
          remainingAmount: res.remainingAmount,
          paymentStatus: res.paymentStatus,
          status: res.status,
          paymentMethod: payload.paymentMethod || tx.paymentMethod,
          paymentMethodId: payload.paymentMethodId || tx.paymentMethodId,
          paidAt: res.status === 'LUNAS' ? payload.paidAt || res.syncedAt : '',
          notes: payload.notes !== undefined ? payload.notes : tx.notes,
          attachmentUrl:
            payload.attachmentUrl !== undefined ? payload.attachmentUrl : tx.attachmentUrl,
          invoiceStatus: res.syncedInvoiceStatus || tx.invoiceStatus,
          updatedBy: user.displayName || user.email,
          updatedAt: res.syncedAt,
        };
        await saveTransaction(workspaceLink.tenantId, updatedTx, false);
      }

      setMasterSyncVersion((v) => v + 1);
      await reloadWorkspace();
      notify.success(
        res.syncedInvoiceNumber
          ? `Status ${tx.txNumber} → ${res.paymentStatus} berhasil disimpan & Invoice ${res.syncedInvoiceNumber} (${res.syncedInvoiceStatus}) ikut tersinkronisasi!`
          : `Status pembayaran ${tx.txNumber} berhasil diubah menjadi ${res.paymentStatus}.`
      );
    } catch (err) {
      console.error('[App] handleUpdateTransactionPaymentStatus error:', err);
      notify.error(formatAccountingStatusError(err));
      throw err;
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!workspaceLink) return;
    const target = workspaceData?.transactions.find((t) => t.id === id);
    if (target) {
      const archivedCycleIds = workspaceData?.settings.archivedCycleIds || [];
      if (archivedCycleIds.includes(target.cycleId)) {
        notify.warning(
          `Transaksi dari siklus terarsip (${target.cycleId}) sudah dikunci dan tidak dapat dihapus.`
        );
        return;
      }
      const locked = isDateInClosedPeriod(target.date, workspaceData?.settings.closedPeriods);
      if (locked) {
        notify.warning(
          `Transaksi pada periode terkunci (${locked.label}) tidak dapat dihapus.`
        );
        return;
      }
    }
    try {
      await deleteTransaction(workspaceLink.tenantId, id);
      if (target) {
        await logAudit(
          'DELETE',
          'Transaksi',
          `${target.txCode} ${target.txNumber}`,
          `Menghapus transaksi ${target.description} senilai Rp ${target.total.toLocaleString('id-ID')}`,
          JSON.stringify({ date: target.date, total: target.total, counterparty: target.counterparty })
        );
      }
      await reloadWorkspace();
      notify.info('Transaksi telah dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus transaksi.');
    }
  };

  const handleSaveProduction = async (log: ProductionLog, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await saveProductionLog(workspaceLink.tenantId, log, isNew);
      await reloadWorkspace();
      notify.success('Catatan panen harian berhasil tersimpan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan catatan panen.');
    }
  };

  const handleDeleteProduction = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteProductionLog(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Catatan panen telah dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus catatan panen.');
    }
  };

  const handleSaveClimate = async (log: ClimateLog, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await saveClimateLog(workspaceLink.tenantId, log, isNew);
      await reloadWorkspace();
      notify.success('Pembacaan suhu & kelembapan tersimpan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan data iklim.');
    }
  };

  const handleDeleteClimate = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteClimateLog(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Catatan iklim telah dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus catatan iklim.');
    }
  };

  const handleSaveAttendance = async (log: AttendanceLog, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await saveAttendanceLog(workspaceLink.tenantId, log, isNew);
      await reloadWorkspace();
      notify.success('Absensi & upah pekerja berhasil tercatat.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mencatat absensi.');
    }
  };

  const handleDeleteAttendance = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteAttendanceLog(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Catatan absensi telah dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus absensi.');
    }
  };

  const handleSaveMaster = async (item: MasterItem, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      const { item: savedItem, syncAt } = await saveMasterItem(workspaceLink.tenantId, item, isNew);
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        const nextMasterItems = isNew
          ? [...prev.masterItems, savedItem]
          : prev.masterItems.map((m) => (m.id === savedItem.id ? savedItem : m));
        writeMasterCache(workspaceLink.tenantId, syncAt, nextMasterItems, prev.units, prev.sellers);
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          masterItems: nextMasterItems,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        isNew ? 'CREATE' : 'UPDATE',
        `Master (${savedItem.kind})`,
        savedItem.code,
        `${isNew ? 'Menambah' : 'Mengubah'} master data "${savedItem.name}"`
      );
      notify.success(
        isNew
          ? 'Master Data ditambahkan & langsung disinkronkan ke seluruh modul.'
          : 'Master Data diperbarui & seluruh modul otomatis tersinkronisasi.'
      );
    } catch (err) {
      if (err instanceof DuplicateMasterCodeError) {
        notify.error('Gagal menyimpan: kode sudah digunakan!');
      } else {
        notify.error(err instanceof Error ? err.message : 'Gagal menyimpan Master Data.');
      }
      throw err;
    }
  };

  const handleDeleteMaster = async (id: string) => {
    if (!workspaceLink) return;
    const prevItem = workspaceData?.masterItems.find((m) => m.id === id);
    try {
      const syncAt = await deleteMasterItem(workspaceLink.tenantId, id);
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        const nextMasterItems = prev.masterItems.filter((m) => m.id !== id);
        writeMasterCache(workspaceLink.tenantId, syncAt, nextMasterItems, prev.units, prev.sellers);
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          masterItems: nextMasterItems,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      if (prevItem) {
        await logAudit(
          'DELETE',
          `Master (${prevItem.kind})`,
          prevItem.code,
          `Menghapus master data "${prevItem.name}"`
        );
      }
      notify.info('Entitas Master Data dihapus & seluruh modul disinkronkan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus Master Data.');
    }
  };

  const handleSaveUnit = async (unit: UnitItem, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      const { unit: savedUnit, syncAt } = await saveUnitItem(workspaceLink.tenantId, unit, isNew);
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        const nextUnits = isNew
          ? [...(prev.units || []), savedUnit]
          : (prev.units || []).map((u) => (u.id === savedUnit.id ? savedUnit : u));
        writeMasterCache(workspaceLink.tenantId, syncAt, prev.masterItems, nextUnits, prev.sellers);
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          units: nextUnits,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        isNew ? 'CREATE' : 'UPDATE',
        'Master (Satuan)',
        savedUnit.code,
        `${isNew ? 'Menambah' : 'Mengubah'} satuan "${savedUnit.name} (${savedUnit.symbol})"`
      );
      notify.success(
        isNew
          ? `Satuan "${savedUnit.name} (${savedUnit.symbol})" ditambahkan & langsung aktif di seluruh modul.`
          : `Satuan "${savedUnit.name} (${savedUnit.symbol})" diperbarui & otomatis tersinkronisasi.`
      );
    } catch (err) {
      if (err instanceof DuplicateMasterCodeError) {
        notify.error('Gagal menyimpan: kode sudah digunakan!');
      } else {
        notify.error(err instanceof Error ? err.message : 'Gagal menyimpan data satuan.');
      }
      throw err;
    }
  };

  const handleDeleteUnit = async (id: string) => {
    if (!workspaceLink) return;
    const prevUnit = workspaceData?.units?.find((u) => u.id === id);
    try {
      const syncAt = await deleteUnitItem(workspaceLink.tenantId, id);
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        const nextUnits = (prev.units || []).filter((u) => u.id !== id);
        writeMasterCache(workspaceLink.tenantId, syncAt, prev.masterItems, nextUnits, prev.sellers);
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          units: nextUnits,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      if (prevUnit) {
        await logAudit(
          'DELETE',
          'Master (Satuan)',
          prevUnit.code,
          `Menghapus satuan "${prevUnit.name} (${prevUnit.symbol})"`
        );
      }
      notify.info('Satuan berhasil dihapus & seluruh modul disinkronkan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus satuan.');
    }
  };

  const handleSaveSeller = async (seller: SellerItem, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      const { seller: savedSeller, syncAt } = await saveSellerItem(
        workspaceLink.tenantId,
        seller,
        isNew
      );
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        const nextSellers = isNew
          ? [...(prev.sellers || []), savedSeller]
          : (prev.sellers || []).map((s) => (s.id === savedSeller.id ? savedSeller : s));
        writeMasterCache(workspaceLink.tenantId, syncAt, prev.masterItems, prev.units, nextSellers);
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          sellers: nextSellers,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        isNew ? 'CREATE' : 'UPDATE',
        'Master (Penjual)',
        savedSeller.code,
        `${isNew ? 'Menambah' : 'Mengubah'} penjual "${savedSeller.name}" (${savedSeller.roleLabel})`
      );
      notify.success(
        isNew
          ? `Penjual "${savedSeller.name}" ditambahkan & langsung aktif di Transaksi.`
          : `Penjual "${savedSeller.name}" diperbarui & otomatis tersinkronisasi.`
      );
    } catch (err) {
      if (err instanceof DuplicateMasterCodeError) {
        notify.error('Gagal menyimpan: kode penjual sudah digunakan!');
      } else {
        notify.error(err instanceof Error ? err.message : 'Gagal menyimpan data penjual.');
      }
      throw err;
    }
  };

  const handleDeleteSeller = async (id: string) => {
    if (!workspaceLink) return;
    const prevSeller = workspaceData?.sellers?.find((s) => s.id === id);
    try {
      const syncAt = await deleteSellerItem(workspaceLink.tenantId, id);
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        const nextSellers = (prev.sellers || []).filter((s) => s.id !== id);
        writeMasterCache(workspaceLink.tenantId, syncAt, prev.masterItems, prev.units, nextSellers);
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          sellers: nextSellers,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      if (prevSeller) {
        await logAudit(
          'DELETE',
          'Master (Penjual)',
          prevSeller.code,
          `Menghapus penjual "${prevSeller.name}"`
        );
      }
      notify.info('Penjual berhasil dihapus & seluruh modul disinkronkan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus penjual.');
    }
  };

  const handleCreateConsolidatedInvoice = async (invoice: ConsolidatedInvoice) => {
    if (!workspaceLink) return;
    try {
      await createConsolidatedInvoice(workspaceLink.tenantId, invoice);
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        'CREATE',
        'Invoice',
        invoice.invoiceNumber,
        `Menerbitkan Invoice ${invoice.invoiceNumber} [${invoice.settlementStatus}] untuk ${invoice.customerName} (${invoice.transactionIds.length} transaksi, total Rp ${invoice.totalAmount.toLocaleString('id-ID')})`
      );
      await reloadWorkspace();
      notify.success(
        `Invoice ${invoice.invoiceNumber} (${invoice.settlementStatus}) berhasil diterbitkan & disinkronkan!`
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menerbitkan Invoice.');
      throw err;
    }
  };

  const handleUpdateConsolidatedInvoicePayment = async (
    invoice: ConsolidatedInvoice,
    updatedTransactions: Array<{
      id: string;
      paidAmount: number;
      paymentStatus: Transaction['paymentStatus'];
      paymentStatusId?: string;
      status?: string;
      paymentMethod: Transaction['paymentMethod'];
      paymentMethodId?: string;
      invoiceStatus?: InvoiceSettlementStatus;
      paidAt?: string;
    }>
  ) => {
    if (!workspaceLink || !user) return;
    try {
      const normalizedStatus = normalizePaymentStatus({
        status: invoice.settlementStatus === 'LUNAS' ? 'LUNAS' : invoice.paymentStatus,
        totalAmount: invoice.totalAmount,
        paidAmount: invoice.paidAmount,
        remainingAmount: invoice.remainingAmount,
      });
      const auditEntry = {
        id: `aud-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        timestamp: new Date().toISOString(),
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        actorRole: workspaceLink.role,
        action: 'UPDATE' as AuditAction,
        entityType: 'Invoice',
        entityLabel: invoice.invoiceNumber,
        status: normalizedStatus,
        summary: `Ubah status Invoice ${invoice.invoiceNumber} → ${invoice.settlementStatus} (${normalizedStatus}, dibayar Rp ${invoice.paidAmount.toLocaleString('id-ID')}) pada ${updatedTransactions.length} transaksi`,
      };
      await recordConsolidatedInvoicePayment(
        workspaceLink.tenantId,
        invoice,
        updatedTransactions,
        auditEntry
      );
      setMasterSyncVersion((v) => v + 1);
      await reloadWorkspace();
      notify.success(
        `Status Invoice ${invoice.invoiceNumber} → ${invoice.settlementStatus} berhasil disinkronkan ke Transaksi, Piutang/Utang, Kas & Jurnal!`
      );
    } catch (err) {
      console.error('[App] handleUpdateConsolidatedInvoicePayment error:', err);
      notify.error(formatBillingSyncError(err, 'Gagal memperbarui status invoice.'));
      throw err;
    }
  };

  const handleConfirmAutoMergeToInvoice = async () => {
    if (!workspaceLink || !workspaceData || !pendingAutoMerge) return;
    setMergingToInvoice(true);
    try {
      const { tx, targetInvoice } = pendingAutoMerge;
      const latestInvoice =
        (workspaceData.invoices || []).find((inv) => inv.id === targetInvoice.id) || targetInvoice;
      const txMap = new Map(workspaceData.transactions.map((t) => [t.id, t]));
      txMap.set(tx.id, tx);

      const allSourceIds = Array.from(
        new Set([...getInvoiceAllSourceTransactionIds(latestInvoice), tx.id])
      );
      const sourceTxs = allSourceIds
        .map((id) => txMap.get(id))
        .filter((t): t is Transaction => Boolean(t));

      const updatedInvoice = rebuildConsolidatedInvoiceFromTransactions(latestInvoice, sourceTxs, {
        masterItems: workspaceData.masterItems,
        units: workspaceData.units || [],
        sellers: workspaceData.sellers || [],
        fallbackCustomerId: latestInvoice.pelangganId,
      });

      await appendTransactionToConsolidatedInvoice(
        workspaceLink.tenantId,
        updatedInvoice,
        tx.id
      );
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        'UPDATE',
        'Invoice',
        updatedInvoice.invoiceNumber,
        `Auto-Merge transaksi ${tx.txNumber} (${tx.productName}) ke Invoice ${updatedInvoice.invoiceNumber} · Total kini Rp ${updatedInvoice.totalAmount.toLocaleString('id-ID')}`
      );
      await reloadWorkspace();
      notify.success(
        `Transaksi ${tx.txNumber} berhasil digabungkan otomatis ke Invoice ${updatedInvoice.invoiceNumber}!`
      );
      setPendingAutoMerge(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menggabungkan transaksi ke invoice.');
    } finally {
      setMergingToInvoice(false);
    }
  };

  const handleDeleteConsolidatedInvoice = async (invoiceId: string, linkedTxIds: string[]) => {
    if (!workspaceLink) return;
    const prevInv = workspaceData?.invoices?.find((i) => i.id === invoiceId);
    const allLinkedIds = prevInv
      ? Array.from(new Set([...linkedTxIds, ...getInvoiceAllSourceTransactionIds(prevInv)]))
      : linkedTxIds;
    try {
      await deleteConsolidatedInvoice(workspaceLink.tenantId, invoiceId, allLinkedIds);
      setMasterSyncVersion((v) => v + 1);
      if (prevInv) {
        await logAudit(
          'DELETE',
          'Invoice',
          prevInv.invoiceNumber,
          `Menghapus Invoice ${prevInv.invoiceNumber}, melepas ${allLinkedIds.length} transaksi sumber, dan membebaskan nomor urut untuk daur ulang`
        );
      }
      await reloadWorkspace();
      notify.info(
        prevInv
          ? `Invoice ${prevInv.invoiceNumber} dihapus, transaksi dilepas, dan nomor siap didaur ulang!`
          : 'Invoice dihapus & seluruh transaksi sumber dilepas agar dapat ditagih ulang.'
      );
    } catch (err) {
      console.error('[App] handleDeleteConsolidatedInvoice error:', err);
      notify.error(formatBillingSyncError(err, 'Gagal menghapus Invoice.'));
    }
  };

  const handleIssueReceiptAndSyncInvoice = async (
    receipt: Receipt,
    updatedInvoice: ConsolidatedInvoice,
    updatedTransactions: ReceiptInvoiceTxPatch[]
  ) => {
    if (!workspaceLink || !user) return;
    try {
      const normalizedInvStatus = normalizePaymentStatus({
        status: updatedInvoice.settlementStatus === 'LUNAS' ? 'LUNAS' : updatedInvoice.paymentStatus,
        totalAmount: updatedInvoice.totalAmount,
        paidAmount: updatedInvoice.paidAmount,
        remainingAmount: updatedInvoice.remainingAmount,
      });
      const auditEntry = {
        id: `aud-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        timestamp: new Date().toISOString(),
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        actorRole: workspaceLink.role,
        action: 'CREATE' as AuditAction,
        entityType: 'Kwitansi',
        entityLabel: receipt.receiptNumber,
        status: normalizedInvStatus,
        summary: `Menerbitkan Kwitansi ${receipt.receiptNumber} (${receipt.paymentType}) Rp ${receipt.amountPaid.toLocaleString('id-ID')} untuk ${receipt.customerName} · Invoice ${updatedInvoice.invoiceNumber} → ${updatedInvoice.settlementStatus}`,
      };
      await issueReceiptAndSyncInvoice(
        workspaceLink.tenantId,
        receipt,
        updatedInvoice,
        updatedTransactions,
        auditEntry
      );
      setMasterSyncVersion((v) => v + 1);
      await reloadWorkspace();
      notify.success(
        `Kwitansi ${receipt.receiptNumber} terbit & Invoice ${updatedInvoice.invoiceNumber} (${updatedInvoice.settlementStatus}) otomatis tersinkron!`
      );
    } catch (err) {
      console.error('[App] handleIssueReceiptAndSyncInvoice error:', err);
      notify.error(formatBillingSyncError(err, 'Gagal menerbitkan Kwitansi.'));
      throw err;
    }
  };

  const handleDeleteReceiptAndRollbackInvoice = async (
    receipt: Receipt,
    rolledBackInvoice: ConsolidatedInvoice | null,
    rolledBackTransactions: ReceiptInvoiceTxPatch[]
  ) => {
    if (!workspaceLink || !user) return;
    try {
      const auditEntry = {
        id: `aud-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        timestamp: new Date().toISOString(),
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        actorRole: workspaceLink.role,
        action: 'DELETE' as AuditAction,
        entityType: 'Kwitansi',
        entityLabel: receipt.receiptNumber,
        summary: `Menghapus Kwitansi ${receipt.receiptNumber} (Rp ${receipt.amountPaid.toLocaleString('id-ID')}) & rollback pembayaran Invoice ${receipt.invoiceNumber}`,
      };
      await deleteReceiptAndRollbackInvoice(
        workspaceLink.tenantId,
        receipt.id,
        rolledBackInvoice,
        rolledBackTransactions,
        auditEntry
      );
      setMasterSyncVersion((v) => v + 1);
      await reloadWorkspace();
      notify.info(
        `Kwitansi ${receipt.receiptNumber} dihapus, pembayaran Invoice di-rollback & nomor siap didaur ulang.`
      );
    } catch (err) {
      console.error('[App] handleDeleteReceiptAndRollbackInvoice error:', err);
      notify.error(formatBillingSyncError(err, 'Gagal menghapus Kwitansi.'));
      throw err;
    }
  };

  const handleSaveProfitSharingSnapshot = async (
    snapshot: ProfitSharingSnapshot,
    isNew: boolean
  ) => {
    if (!workspaceLink) return;
    try {
      await saveProfitSharingSnapshot(workspaceLink.tenantId, snapshot, isNew);
      await logAudit(
        isNew ? 'CREATE' : 'UPDATE',
        'Profit Sharing',
        snapshot.investorCode,
        `${isNew ? 'Membuat' : 'Memperbarui'} Snapshot Profit Sharing ${snapshot.investorName} (${snapshot.periodLabel}) · Status ${snapshot.status} · Bersih Rp ${snapshot.netPayableToInvestor.toLocaleString('id-ID')}`
      );
      await reloadWorkspace();
      notify.success(
        snapshot.status === 'SIAP_DIBAGI'
          ? `Snapshot Profit Sharing ${snapshot.investorName} dikunci (SIAP DIBAGI).`
          : `Snapshot Profit Sharing ${snapshot.investorName} berhasil disimpan.`
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan Snapshot Profit Sharing.');
      throw err;
    }
  };

  const handleDeleteProfitSharingSnapshot = async (snapshotId: string) => {
    if (!workspaceLink) return;
    try {
      await deleteProfitSharingSnapshot(workspaceLink.tenantId, snapshotId);
      await logAudit('DELETE', 'Profit Sharing', snapshotId, 'Menghapus draft snapshot Profit Sharing');
      await reloadWorkspace();
      notify.info('Draft Snapshot Profit Sharing dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus draft Profit Sharing.');
    }
  };

  const handleMarkProfitSharingPaidWithPmd = async (
    snapshot: ProfitSharingSnapshot,
    pmdTx: Transaction
  ) => {
    if (!workspaceLink || !user) return;
    try {
      const auditEntry = {
        id: `aud-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        timestamp: new Date().toISOString(),
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        actorRole: workspaceLink.role,
        action: 'UPDATE' as AuditAction,
        entityType: 'Profit Sharing',
        entityLabel: pmdTx.txNumber,
        summary: `Membayar Bagi Hasil ${snapshot.investorName} Rp ${snapshot.netPayableToInvestor.toLocaleString('id-ID')} & otomatis mencatat transaksi kas ${pmdTx.txNumber}`,
      };
      await markProfitSharingPaidWithPmd(workspaceLink.tenantId, snapshot, pmdTx, auditEntry);
      setMasterSyncVersion((v) => v + 1);
      await reloadWorkspace();
      notify.success(
        `Bagi Hasil ${snapshot.investorName} ditandai SUDAH DIBAYAR & transaksi kas ${pmdTx.txNumber} otomatis tercatat!`
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mencatat pembayaran Profit Sharing.');
      throw err;
    }
  };

  const handleInvestorConfirmSnapshot = async (
    snapshotId: string,
    patch: { investorSignatureSvgPath: string; investorConfirmedAt: string }
  ) => {
    if (!workspaceLink) return;
    try {
      await saveInvestorConfirmationOnSnapshot(workspaceLink.tenantId, snapshotId, patch);
      await reloadWorkspace();
      notify.success('Konfirmasi & tanda tangan penerimaan investor berhasil disimpan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan konfirmasi investor.');
      throw err;
    }
  };

  const handleSaveSettings = async (next: TenantSettings) => {
    if (!workspaceLink) return;
    try {
      const syncAt = await saveTenantSettings(workspaceLink.tenantId, next);
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          settings: { ...next, updatedAt: syncAt },
        };
      });
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        'SETTINGS',
        'Parameter Sistem',
        workspaceLink.tenantId,
        'Memperbarui parameter iklim, bagi hasil, atau aktivasi modul opsional'
      );
      notify.success('Parameter sistem disimpan & otomatis berlaku di seluruh modul.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan parameter sistem.');
    }
  };

  const handleSaveInvoiceTemplate = async (template: InvoiceTemplateSettings) => {
    if (!workspaceLink) return;
    try {
      const syncAt = await saveInvoiceTemplate(
        workspaceLink.tenantId,
        template,
        user?.uid || 'system'
      );
      const savedTpl: InvoiceTemplateSettings = {
        ...template,
        updatedAt: syncAt,
        updatedBy: user?.uid || 'system',
      };
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        writeMasterCache(
          workspaceLink.tenantId,
          syncAt,
          prev.masterItems,
          prev.units,
          prev.sellers,
          savedTpl,
          prev.documentTemplate
        );
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          invoiceTemplate: savedTpl,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        'SETTINGS',
        'Template Invoice',
        workspaceLink.tenantId,
        `Memperbarui Template Invoice (${template.pdfPaperSize} ${template.pdfOrientation} · ${template.headerStyle})`
      );
      notify.success('Template Invoice disimpan & langsung berlaku di PDF, PNG, dan Pratinjau!');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan Template Invoice.');
    }
  };

  const handleSaveDocumentTemplate = async (template: DocumentTemplateSettings) => {
    if (!workspaceLink) return;
    try {
      const syncAt = await saveDocumentTemplate(
        workspaceLink.tenantId,
        template,
        user?.uid || 'system'
      );
      const savedTpl: DocumentTemplateSettings = {
        ...template,
        updatedAt: syncAt,
        updatedBy: user?.uid || 'system',
      };
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        writeMasterCache(
          workspaceLink.tenantId,
          syncAt,
          prev.masterItems,
          prev.units,
          prev.sellers,
          prev.invoiceTemplate,
          savedTpl
        );
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          documentTemplate: savedTpl,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        'SETTINGS',
        'Template Dokumen',
        workspaceLink.tenantId,
        `Memperbarui Kop Surat & Template Dokumen (${template.companyName})`
      );
      notify.success('Template Dokumen disimpan & langsung berlaku di seluruh dokumen cetak!');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan Template Dokumen.');
    }
  };

  const handleSavePaymentQris = async (config: QrisPaymentConfig) => {
    if (!workspaceLink || !workspaceData) return;
    try {
      const syncAt = await saveWorkspacePaymentQris(
        workspaceLink.tenantId,
        config,
        user?.uid || 'system'
      );
      const savedQris: QrisPaymentConfig = {
        ...config,
        updatedAt: syncAt,
        updatedBy: user?.uid || 'system',
      };
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        writeMasterCache(
          workspaceLink.tenantId,
          syncAt,
          prev.masterItems,
          prev.units,
          prev.sellers,
          prev.invoiceTemplate,
          prev.documentTemplate,
          savedQris
        );
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          paymentQris: savedQris,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        'SETTINGS',
        'Pembayaran QRIS',
        workspaceLink.tenantId,
        `Memperbarui QRIS Dinamis Kumbung (${savedQris.merchantName || 'Merchant'}, status: ${savedQris.isActive ? 'Aktif' : 'Nonaktif'})`
      );
      notify.success('Pengaturan QRIS Dinamis Kumbung berhasil disimpan!');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan QRIS.');
      throw err;
    }
  };

  const handleSaveNumberFormat = async (nextFormat: NumberFormatSettings) => {
    if (!workspaceLink || !workspaceData) return;
    try {
      const syncAt = await saveNumberFormatSettings(
        workspaceLink.tenantId,
        nextFormat,
        user?.uid || 'system'
      );
      const savedFormat: NumberFormatSettings = {
        ...nextFormat,
        updatedAt: syncAt,
        updatedBy: user?.uid || 'system',
      };
      setWorkspaceData((prev) => {
        if (!prev) return prev;
        writeMasterCache(
          workspaceLink.tenantId,
          syncAt,
          prev.masterItems,
          prev.units,
          prev.sellers,
          prev.invoiceTemplate,
          prev.documentTemplate,
          prev.paymentQris,
          savedFormat
        );
        return {
          ...prev,
          tenant: {
            ...prev.tenant,
            lastMasterSyncAt: syncAt,
            updatedAt: syncAt,
          },
          numberFormat: savedFormat,
        };
      });
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        'SETTINGS',
        'Format Angka & Desimal',
        workspaceLink.tenantId,
        `Memperbarui presisi desimal (Rp: ${savedFormat.currencyDecimals}, Qty: ${savedFormat.quantityDecimals}, %: ${savedFormat.percentDecimals}, mode: ${savedFormat.roundingMode})`
      );
      notify.success('Pengaturan Format Angka & Desimal disimpan & langsung berlaku di seluruh modul!');
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Format Angka & Desimal.'
      );
      throw err;
    }
  };

  const handleSaveMember = async (member: TenantMember, isNew: boolean) => {
    if (!workspaceLink || !workspaceData) return;
    try {
      await saveTenantMember(
        workspaceLink.tenantId,
        workspaceData.tenant.farmName,
        member,
        isNew,
        isStrictFounder
      );
      await logAudit(
        isNew ? 'CREATE' : 'UPDATE',
        'Anggota Tim',
        member.email,
        `${isNew ? 'Menambah' : 'Mengubah'} anggota ${member.displayName} (role: ${member.role})`
      );
      await reloadWorkspace();
      notify.success('Data anggota tim berhasil diperbarui.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan data anggota.');
    }
  };

  const handleDeleteMember = async (uid: string) => {
    if (!workspaceLink) return;
    try {
      await deleteTenantMember(workspaceLink.tenantId, uid);
      await logAudit('DELETE', 'Anggota Tim', uid, 'Menghapus anggota dari workspace');
      await reloadWorkspace();
      notify.info('Anggota dihapus dari workspace.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus anggota.');
    }
  };

  const handleRestoreJSON = async (payload: WorkspaceData) => {
    if (!workspaceLink) return;
    try {
      await restoreWorkspaceJSON(workspaceLink.tenantId, payload);
      await reloadWorkspace();
      notify.success('Backup JSON berhasil dipulihkan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal memulihkan backup JSON.');
    }
  };

  const handleResetWorkspace = async (
    mode: ResetWorkspaceMode,
    onProgress: (progress: ResetProgressState) => void
  ): Promise<{ deletedCount: number; reseededCount: number } | undefined> => {
    if (!workspaceLink || !user) return undefined;
    const allowed = workspaceLink.role === 'management' || superAdmin;
    if (!allowed) {
      notify.error('Akses ditolak: hanya Owner/Admin workspace atau Super Admin yang dapat mereset data.');
      return undefined;
    }
    try {
      const result = await resetWorkspaceData(
        workspaceLink.tenantId,
        mode,
        {
          uid: user.uid,
          name: user.displayName || user.email,
          role: workspaceLink.role,
        },
        onProgress
      );
      setGlobalFilter({
        year: 'ALL',
        month: 'ALL',
        cycleId: 'ALL',
        startDate: '',
        endDate: '',
      });
      await reloadWorkspace();
      if (mode === 'total') {
        notify.success(
          `Reset Total berhasil: ${result.deletedCount} dokumen dihapus & ${result.reseededCount} template Master Data dipulihkan.`
        );
      } else {
        notify.success(
          `Reset Data Operasional & Keuangan berhasil (${result.deletedCount} dokumen dibersihkan).`
        );
      }
      return result;
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mereset data workspace.');
      return undefined;
    }
  };

  // Master Prompt v2.0 Operational & Ecosystem Handlers
  const handleBulkImportClimate = async (logs: ClimateLog[]) => {
    if (!workspaceLink || logs.length === 0) return;
    try {
      await saveClimateLogsBulk(workspaceLink.tenantId, logs);
      await reloadWorkspace();
      notify.success(`${logs.length} baris log sensor iklim berhasil diimpor.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mengimpor data iklim.');
    }
  };

  const handleBulkImport = useCallback(
    async <T extends { id: string }>(
      collectionName: BulkImportCollectionName,
      items: T[],
      onProgress?: (processed: number, total: number) => void
    ): Promise<number> => {
      if (!workspaceLink) {
        throw new Error('Workspace belum aktif.');
      }
      const res = await bulkImportCollection(
        workspaceLink.tenantId,
        collectionName,
        items,
        onProgress
      );
      await reloadWorkspace();
      setMasterSyncVersion((v) => v + 1);
      await logAudit(
        'CREATE',
        `Import Excel (${collectionName})`,
        `${res.importedCount} baris`,
        `Mengimpor ${res.importedCount} baris data ke koleksi ${collectionName} melalui template Excel`
      );
      return res.importedCount;
    },
    [workspaceLink, reloadWorkspace]
  );

  const handleSaveBaglogBatch = async (batch: BaglogBatch, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await saveBaglogBatch(workspaceLink.tenantId, batch, isNew);
      await reloadWorkspace();
      notify.success(isNew ? `Batch ${batch.code} ditambahkan.` : `Batch ${batch.code} diperbarui.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan batch baglog.');
    }
  };

  const handleDeleteBaglogBatch = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteBaglogBatch(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Batch baglog dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus batch baglog.');
    }
  };

  const handleSaveContamination = async (log: ContaminationLog) => {
    if (!workspaceLink) return;
    try {
      await saveContaminationLog(workspaceLink.tenantId, log, true);
      await reloadWorkspace();
      notify.warning(`Kontaminasi ${log.count} pcs pada ${log.batchCode} dicatat.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mencatat kontaminasi.');
    }
  };

  const handleDeleteContamination = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteContaminationLog(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Catatan kontaminasi dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus catatan kontaminasi.');
    }
  };

  const handleSaveSopTask = async (task: SopTask, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await saveSopTask(workspaceLink.tenantId, task, isNew);
      await reloadWorkspace();
      if (isNew) notify.success(`Tugas SOP "${task.title}" ditambahkan.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan tugas SOP.');
    }
  };

  const handleDeleteSopTask = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteSopTask(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Tugas SOP dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus tugas SOP.');
    }
  };

  const handleSavePreOrder = async (po: PreOrder, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await savePreOrder(workspaceLink.tenantId, po, isNew);
      await reloadWorkspace();
      notify.success(isNew ? `Pre-Order ${po.customerName} dijadwalkan.` : 'Status Pre-Order diperbarui.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan Pre-Order.');
    }
  };

  const handleDeletePreOrder = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deletePreOrder(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Pre-Order dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus Pre-Order.');
    }
  };

  const handleSaveBaglogProd = async (batch: BaglogProductionBatch, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await saveBaglogProduction(workspaceLink.tenantId, batch, isNew);
      await reloadWorkspace();
      notify.success(isNew ? `Produksi baglog ${batch.batchCode} dicatat.` : `Tahap ${batch.batchCode} → ${batch.stage}.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan produksi baglog.');
    }
  };

  const handleDeleteBaglogProd = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteBaglogProduction(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Batch produksi baglog dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus produksi baglog.');
    }
  };

  const handleSaveProcessed = async (batch: ProcessedProductBatch, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await saveProcessedProduct(workspaceLink.tenantId, batch, isNew);
      await reloadWorkspace();
      notify.success(`Batch olahan ${batch.productName} tersimpan.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan batch olahan.');
    }
  };

  const handleDeleteProcessed = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteProcessedProduct(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Batch olahan dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus batch olahan.');
    }
  };

  const handleSaveInventory = async (item: InventoryItem, isNew: boolean) => {
    if (!workspaceLink) return;
    try {
      await saveInventoryItem(workspaceLink.tenantId, item, isNew);
      await reloadWorkspace();
      if (isNew) notify.success(`Item inventaris "${item.name}" ditambahkan.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan inventaris.');
    }
  };

  const handleDeleteInventory = async (id: string) => {
    if (!workspaceLink) return;
    try {
      await deleteInventoryItem(workspaceLink.tenantId, id);
      await reloadWorkspace();
      notify.info('Item inventaris dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus inventaris.');
    }
  };

  const handleArchiveCycle = async (cycleId: string) => {
    if (!workspaceLink) return;
    try {
      const res = await archiveCycleRecords(workspaceLink.tenantId, cycleId, true);
      const totalRemoved = res.archivedTx + res.archivedProd + res.archivedClimate;
      await logAudit(
        'ARCHIVE',
        'Siklus',
        cycleId,
        `Mengarsipkan & membersihkan ${totalRemoved} catatan siklus ${cycleId} (${res.archivedTx} transaksi, ${res.archivedProd} panen, ${res.archivedClimate} iklim)`
      );
      await reloadWorkspace();
      notify.success(`Siklus ${cycleId} diarsipkan (${totalRemoved} catatan dibersihkan).`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mengarsipkan siklus.');
    }
  };

  const handleArchiveCycleWithSummary = async (summary: CycleSummary, purgeRawLogs: boolean) => {
    if (!workspaceLink || !workspaceData) return;
    try {
      const cycleMasterItem = workspaceData.masterItems.find(
        (m) => m.kind === 'cycle' && (m.code === summary.cycleId || m.id === summary.cycleId)
      );
      const res = await archiveCycleWithSummary(workspaceLink.tenantId, summary, {
        purgeRawLogs,
        currentSettings: workspaceData.settings,
        cycleMasterItem,
      });
      await logAudit(
        'ARCHIVE',
        'Arsip Siklus',
        summary.cycleId,
        `Mengunci & mengarsipkan siklus ${summary.cycleId} (Panen ${summary.totalHarvestKg} Kg, Omzet Rp ${summary.totalRevenue.toLocaleString('id-ID')})${
          purgeRawLogs ? ` · ${res.purgedCount} log mentah dibersihkan` : ' · log mentah dipertahankan'
        }`
      );
      await reloadWorkspace();
      notify.success(
        purgeRawLogs
          ? `Siklus ${summary.cycleId} terkunci & ringkasan permanen disimpan (${res.purgedCount} log mentah dibersihkan).`
          : `Siklus ${summary.cycleId} berhasil dikunci & ringkasan permanen tersimpan.`
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mengunci & mengarsipkan siklus.');
      throw err;
    }
  };

  const handleSaveAnnouncement = async (ann: PartnerAnnouncement) => {
    try {
      await savePartnerAnnouncement(ann);
      const next = await loadPartnerAnnouncements();
      setAnnouncements(next);
      notify.success('Pengumuman mitra berhasil diterbitkan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menerbitkan pengumuman.');
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await deletePartnerAnnouncement(id);
      const next = await loadPartnerAnnouncements();
      setAnnouncements(next);
      notify.info('Pengumuman dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus pengumuman.');
    }
  };

  const renderActiveScreen = () => {
    // 1. Initial Auth Boot before Firebase resolves
    if (!authReady) {
      return null;
    }

    // 2. Post-auth Workspace Hydration Skeleton (visible beneath overlay & as fallback on slow connections)
    if (user && loadingWorkspace && !workspaceData && !registration) {
      return (
        <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#07110B] text-[#111C15] dark:text-[#E8F3EC] p-4 sm:p-6">
          <div className="max-w-[1440px] mx-auto space-y-5">
            <div className="bg-white dark:bg-[#0F1F17] border border-[#E6ECE8] dark:border-[#1E3328] rounded-2xl px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <BrandLogo size="sm" framed pulse />
                <div>
                  <div className="text-sm font-bold text-[#0B3D2C] dark:text-white">
                    FARMO <span className="text-[#D98A36]">HUB</span>
                  </div>
                  <div className="text-xs text-[#5E7466] dark:text-[#96B09F]">
                    Menyelaraskan workspace kumbung Anda...
                  </div>
                </div>
              </div>
            </div>
            <DashboardSkeleton />
          </div>
        </div>
      );
    }

    // 3. Auth / Onboarding / Pending / Rejected / Access-Error Gate (or Founder Live Preview of Landing Page)
    if (previewLandingMode || !user || !workspaceLink || !resolvedWorkspaceData) {
      return (
        <AuthGatePage
          user={user}
          registration={registration}
          landingConfig={landingConfig}
          landingContent={landingContent}
          billingQris={billingQris}
          isPreviewMode={previewLandingMode && Boolean(user)}
          onExitPreview={handleExitLandingPreview}
          authLoading={authLoading}
          googleLoading={googleLoading}
          authError={authError}
          accessError={accessError}
          popupBlockedNotice={popupBlockedNotice}
          onGoogleLogin={loginWithGoogle}
          onGoogleRedirectLogin={loginWithGoogleRedirect}
          onEmailLogin={loginWithEmail}
          onEmailRegister={registerWithEmail}
          onPasswordReset={resetPassword}
          onPreviewLogin={handlePreviewLogin}
          onSubmitRegistration={submitRegistration}
          onRefreshStatus={refreshAccess}
          onLogout={handleLogout}
        />
      );
    }

    // 3B. Global Maintenance Mode Gate (Partners see Maintenance Screen; Founder bypasses)
    if (!isStrictFounder && systemConfig.maintenanceMode) {
      return (
        <MaintenanceModeScreen
          config={systemConfig}
          onRefresh={refreshSystemPlatformSignals}
          onLogout={handleLogout}
        />
      );
    }

    // 3C. Partner Workspace Suspended / Expired Gate (Founder bypasses)
    const tenantExpiryEval = evaluateTenantExpiry(resolvedWorkspaceData.tenant);
    if (
      !isStrictFounder &&
      (tenantExpiryEval.lifecycle === 'suspended' || tenantExpiryEval.lifecycle === 'expired')
    ) {
      return (
        <TenantBlockedScreen
          farmName={resolvedWorkspaceData.tenant.farmName}
          tenantId={resolvedWorkspaceData.tenant.id}
          reason={tenantExpiryEval.lifecycle}
          validUntil={resolvedWorkspaceData.tenant.validUntil}
          landingContent={landingContent}
          billingQris={billingQris}
          onRefresh={() => {
            void reloadWorkspace();
          }}
          onLogout={handleLogout}
        />
      );
    }

    // 4. Founder Workspace Selection Landing Page (/select-workspace)
    if (isStrictFounder && activeRoute === '/select-workspace') {
      return (
        <FounderWorkspaceSelectorPage
          user={user}
          currentTenantId={resolvedWorkspaceData.tenant.id}
          currentFarmName={resolvedWorkspaceData.tenant.farmName}
          onEnterPrimaryDashboard={handleFounderEnterPrimaryDashboard}
          onEnterFounderController={handleFounderEnterControlCenter}
          onInspectPartnerReadOnly={handleInspectPartnerReadOnly}
          onLogout={handleLogout}
        />
      );
    }

    // 4B. Founder Control Center (/founder-control-center & /founder-controller) — Full-Width Clean Layout WITHOUT Side Navbar
    if (
      isStrictFounder &&
      (activeRoute === '/founder-control-center' ||
        activeRoute === '/founder-controller' ||
        activePage === 'mitra')
    ) {
      return (
        <SuperAdminMitraPage
          isSuperAdmin={isStrictFounder}
          user={user}
          userUid={user.uid}
          authorName={user.displayName || user.email}
          landingConfig={landingConfig}
          onLandingConfigUpdated={setLandingConfig}
          landingContent={landingContent}
          onLandingContentUpdated={setLandingContent}
          billingQris={billingQris}
          onBillingQrisUpdated={setBillingQris}
          initialInspectTenantId={inspectPartnerTenantId}
          onConsumeInspectTenantId={() => setInspectPartnerTenantId(null)}
          onEnterPrimaryDashboard={handleFounderEnterPrimaryDashboard}
          onLogout={handleLogout}
          announcements={announcements}
          onSaveAnnouncement={handleSaveAnnouncement}
          onDeleteAnnouncement={handleDeleteAnnouncement}
          systemConfig={systemConfig}
          onSystemConfigUpdated={setSystemConfig}
          onSystemAnnouncementUpdated={refreshSystemPlatformSignals}
        />
      );
    }

    return (
      <DataSyncProvider
      tenantId={resolvedWorkspaceData.tenant.id}
      tenantName={resolvedWorkspaceData.tenant.farmName}
      tenantCity={resolvedWorkspaceData.tenant.city || ''}
      userName={user.displayName || user.email}
      userRole={effectiveRole}
      userUid={user.uid}
      masterItems={resolvedWorkspaceData.masterItems}
      units={resolvedWorkspaceData.units}
      sellers={resolvedWorkspaceData.sellers || []}
      receipts={resolvedWorkspaceData.receipts || []}
      profitSharingSnapshots={resolvedWorkspaceData.profitSharingSnapshots || []}
      settings={resolvedWorkspaceData.settings}
      invoiceTemplate={resolvedWorkspaceData.invoiceTemplate}
      documentTemplate={resolvedWorkspaceData.documentTemplate}
      paymentQris={resolvedWorkspaceData.paymentQris}
      numberFormat={resolvedWorkspaceData.numberFormat}
      lastMasterSyncAt={
        resolvedWorkspaceData.tenant.lastMasterSyncAt || resolvedWorkspaceData.tenant.updatedAt
      }
      syncVersion={masterSyncVersion}
      onOpenPrintPreview={setPrintDoc}
      onBulkImport={handleBulkImport}
    >
      <AppShell
        activeRoute={activeRoute}
        onNavigateRoute={navigateToRoute}
        onNavigatePage={navigateToPage}
        role={effectiveRole}
        isSuperAdmin={isStrictFounder}
        farmName={resolvedWorkspaceData.tenant.farmName}
        tenantId={resolvedWorkspaceData.tenant.id}
        currentInvestorId={workspaceLink.investorId}
        workspaceData={resolvedWorkspaceData}
        user={user}
        onSwitchWorkspace={isStrictFounder ? handleSwitchWorkspace : undefined}
        onInspectPartnerReadOnly={isStrictFounder ? handleInspectPartnerReadOnly : undefined}
        onOpenFounderWorkspaceSelector={
          isStrictFounder ? () => navigateToRoute('/select-workspace') : undefined
        }
        onSwitchPreviewRole={!isFirebaseConfigured ? handleSwitchPreviewRole : undefined}
        onOpenQrScanner={() => setQrScannerOpen(true)}
        maintenanceBannerActive={isStrictFounder && systemConfig.maintenanceMode}
        onLogout={handleLogout}
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            filter={globalFilter}
            globalAnnouncement={activeSystemAnnouncement}
            onFilterChange={setGlobalFilter}
            onNavigate={navigateToPage}
            onNavigateRoute={navigateToRoute}
          />
        )}

        {activePage === 'statistik' && (
          <StatisticsPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            filter={globalFilter}
            onFilterChange={setGlobalFilter}
            initialTab={activeSubTab}
            onNavigateRoute={navigateToRoute}
          />
        )}

        {(activePage === 'operasional' ||
          activePage === 'produksi' ||
          activePage === 'iklim' ||
          activePage === 'absen') && (
          <OperationalHubPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            userUid={user.uid}
            initialTab={
              (activeSubTab as OperationalTab) ||
              (activePage === 'iklim'
                ? 'iklim'
                : activePage === 'absen'
                  ? 'absen'
                  : 'panen')
            }
            onNavigateRoute={navigateToRoute}
            onOpenQrScanner={() => setQrScannerOpen(true)}
            onOpenQuickBatch={(b) => setQuickBatch(b)}
            onSaveProduction={handleSaveProduction}
            onDeleteProduction={handleDeleteProduction}
            onSaveClimate={handleSaveClimate}
            onBulkImportClimate={handleBulkImportClimate}
            onDeleteClimate={handleDeleteClimate}
            onSaveAttendance={handleSaveAttendance}
            onDeleteAttendance={handleDeleteAttendance}
            onPayWageTransaction={(tx) => handleSaveTransaction(tx, true)}
            onSaveBaglogBatch={handleSaveBaglogBatch}
            onDeleteBaglogBatch={handleDeleteBaglogBatch}
            onSaveContamination={handleSaveContamination}
            onDeleteContamination={handleDeleteContamination}
            onSaveSopTask={handleSaveSopTask}
            onDeleteSopTask={handleDeleteSopTask}
            onSavePreOrder={handleSavePreOrder}
            onDeletePreOrder={handleDeletePreOrder}
            onSaveBaglogProd={handleSaveBaglogProd}
            onDeleteBaglogProd={handleDeleteBaglogProd}
            onSaveProcessed={handleSaveProcessed}
            onDeleteProcessed={handleDeleteProcessed}
            onSaveInventory={handleSaveInventory}
            onDeleteInventory={handleDeleteInventory}
          />
        )}

        {activePage === 'transaksi' && (isStrictFounder || effectiveRole !== 'investor') && (
          <TransactionsPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            userUid={user.uid}
            onSave={handleSaveTransaction}
            onUpdateStatus={handleUpdateTransactionPaymentStatus}
            onDelete={handleDeleteTransaction}
          />
        )}

        {activePage === 'akuntansi' && (isStrictFounder || effectiveRole !== 'pengelola') && (
          <AccountingPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            filter={globalFilter}
            onFilterChange={setGlobalFilter}
            userUid={user.uid}
            initialTab={activeSubTab}
            initialSubView={activeSubView}
            onNavigateRoute={navigateToRoute}
            onSaveTransaction={handleSaveTransaction}
            onUpdateTransactionStatus={handleUpdateTransactionPaymentStatus}
            onDeleteTransaction={handleDeleteTransaction}
            onSaveMasterItem={handleSaveMaster}
            onDeleteMasterItem={handleDeleteMaster}
            onSaveSettings={handleSaveSettings}
            onArchiveCycleWithSummary={handleArchiveCycleWithSummary}
          />
        )}

        {(activePage === 'pemodal' || activePage === 'profit' || activePage === 'penjualan') && (
          <InvestorHubPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            userUid={user.uid}
            currentInvestorId={workspaceLink.investorId}
            initialTab={
              (activeSubTab as InvestorHubTab) ||
              (activePage === 'penjualan' ? 'invoice' : 'profit')
            }
            onNavigateRoute={navigateToRoute}
            onCreateConsolidatedInvoice={handleCreateConsolidatedInvoice}
            onUpdateConsolidatedInvoicePayment={handleUpdateConsolidatedInvoicePayment}
            onDeleteConsolidatedInvoice={
              effectiveRole === 'management' ? handleDeleteConsolidatedInvoice : undefined
            }
            onIssueReceiptAndSyncInvoice={handleIssueReceiptAndSyncInvoice}
            onOpenReceiptForInvoice={(invId) => {
              setPendingReceiptInvoiceId(invId);
              navigateToRoute('/penjualan/kwitansi');
            }}
          />
        )}

        {activePage === 'kwitansi' && (
          <ReceiptsPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            userUid={user.uid}
            initialInvoiceId={pendingReceiptInvoiceId}
            onClearInitialInvoiceId={() => setPendingReceiptInvoiceId('')}
            onIssueReceiptAndSyncInvoice={handleIssueReceiptAndSyncInvoice}
            onDeleteReceiptAndRollbackInvoice={
              effectiveRole === 'management'
                ? handleDeleteReceiptAndRollbackInvoice
                : undefined
            }
          />
        )}

        {activePage === 'investor' && (isStrictFounder || effectiveRole !== 'pengelola') && (
          <InvestorsPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            currentInvestorId={workspaceLink.investorId}
            onSaveMasterItem={effectiveRole === 'management' ? handleSaveMaster : undefined}
            onNavigateRoute={navigateToRoute}
          />
        )}

        {activePage === 'profit_sharing' && (isStrictFounder || effectiveRole !== 'pengelola') && (
          <ProfitSharingPage
            data={resolvedWorkspaceData}
            role={effectiveRole}
            userUid={user.uid}
            currentInvestorId={workspaceLink.investorId}
            onSaveProfitSharingSnapshot={
              effectiveRole === 'management' ? handleSaveProfitSharingSnapshot : undefined
            }
            onDeleteProfitSharingSnapshot={
              effectiveRole === 'management' ? handleDeleteProfitSharingSnapshot : undefined
            }
            onMarkProfitSharingPaidWithPmd={
              effectiveRole === 'management' ? handleMarkProfitSharingPaidWithPmd : undefined
            }
            onInvestorConfirmSnapshot={handleInvestorConfirmSnapshot}
          />
        )}

        {activePage === 'farmo_ai' && (
          <FarmoAiPage
            data={resolvedWorkspaceData}
            role={workspaceLink.role}
            onNavigateRoute={navigateToRoute}
          />
        )}

        {activePage === 'kalender' && (
          <GoogleCalendarPage
            data={resolvedWorkspaceData}
            role={workspaceLink.role}
            accessToken={googleAccessToken}
            connecting={connectingCalendar}
            onConnectGoogle={connectGoogleCalendar}
            onInvalidateToken={invalidateGoogleAccessToken}
          />
        )}

        {activePage === 'drive' && (
          <GoogleDrivePage
            data={resolvedWorkspaceData}
            role={workspaceLink.role}
            accessToken={googleAccessToken}
            connecting={connectingCalendar}
            onConnectGoogle={() => connectGoogleWorkspace('Google Drive')}
            onInvalidateToken={invalidateGoogleAccessToken}
          />
        )}

        {activePage === 'master' && (workspaceLink.role === 'management' || superAdmin) && (
          <MasterDataPage
            data={resolvedWorkspaceData}
            initialTab={activeSubTab}
            isSuperAdmin={superAdmin}
            canResetData={workspaceLink.role === 'management' || superAdmin}
            onSaveMasterItem={handleSaveMaster}
            onDeleteMasterItem={handleDeleteMaster}
            onSaveUnit={handleSaveUnit}
            onDeleteUnit={handleDeleteUnit}
            onSaveSeller={handleSaveSeller}
            onDeleteSeller={handleDeleteSeller}
            onSaveSettings={handleSaveSettings}
            onSaveMember={handleSaveMember}
            onDeleteMember={handleDeleteMember}
            onRestoreJSON={handleRestoreJSON}
            onResetWorkspace={handleResetWorkspace}
            onArchiveCycle={handleArchiveCycle}
            onArchiveCycleWithSummary={handleArchiveCycleWithSummary}
            userUid={user.uid}
          />
        )}

        {activePage === 'template_invoice' && (workspaceLink.role === 'management' || superAdmin) && (
          <InvoiceTemplatePage
            data={resolvedWorkspaceData}
            onSaveTemplate={handleSaveInvoiceTemplate}
          />
        )}

        {activePage === 'template_dokumen' && (workspaceLink.role === 'management' || superAdmin) && (
          <DocumentTemplatePage
            data={resolvedWorkspaceData}
            onSaveTemplate={handleSaveDocumentTemplate}
          />
        )}

        {activePage === 'pembayaran_qris' && (workspaceLink.role === 'management' || superAdmin) && (
          <PaymentQrisSettingsPage
            data={resolvedWorkspaceData}
            role={workspaceLink.role}
            onSavePaymentQris={handleSavePaymentQris}
          />
        )}

        {activePage === 'format_angka' && (workspaceLink.role === 'management' || superAdmin) && (
          <NumberFormatSettingsPage
            data={resolvedWorkspaceData}
            role={workspaceLink.role}
            onSaveNumberFormat={handleSaveNumberFormat}
          />
        )}

        {activePage === 'panduan' && (
          <GuidePage
            currentRole={workspaceLink.role}
            announcements={announcements}
            farmName={resolvedWorkspaceData.tenant.farmName}
            tenantId={resolvedWorkspaceData.tenant.id}
            landingContent={landingContent}
            billingQris={billingQris}
          />
        )}
      </AppShell>
      <PrintPreviewModal doc={printDoc} onClose={() => setPrintDoc(null)} />
      <QrScannerModal
        open={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        batches={resolvedWorkspaceData.baglogBatches || []}
        onBatchDetected={(b) => {
          setQuickBatch(b);
          notify.success(`Batch ${b.code} (${b.rackCode}) siap dicatat.`);
        }}
      />
      <BatchQuickActionModal
        batch={quickBatch}
        onClose={() => setQuickBatch(null)}
        role={workspaceLink.role}
        userUid={user.uid}
        driveFolderUrl={resolvedWorkspaceData.settings.driveFolderUrl}
        contaminationLogs={resolvedWorkspaceData.contaminationLogs || []}
        onSaveProduction={handleSaveProduction}
        onSaveContamination={handleSaveContamination}
        onSaveBaglogBatch={handleSaveBaglogBatch}
        onPrintSingleQr={(b) => setSingleQrPrintBatch(b)}
      />
      <QrLabelPrintModal
        open={Boolean(singleQrPrintBatch)}
        onClose={() => setSingleQrPrintBatch(null)}
        batches={resolvedWorkspaceData.baglogBatches || []}
        initialSelectedIds={singleQrPrintBatch ? [singleQrPrintBatch.id] : undefined}
        farmName={resolvedWorkspaceData.tenant.farmName}
      />
      <Modal
        open={Boolean(pendingAutoMerge)}
        onClose={() => {
          if (!mergingToInvoice) setPendingAutoMerge(null);
        }}
        title="Gabungkan Otomatis ke Invoice Aktif?"
        subtitle={
          pendingAutoMerge
            ? `Ditemukan Invoice belum lunas ${pendingAutoMerge.targetInvoice.invoiceNumber}`
            : ''
        }
        maxWidth="md"
      >
        {pendingAutoMerge && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-50/80 dark:bg-[#0B5D2A]/20 border border-emerald-200 dark:border-emerald-800/50 text-xs text-[#111C15] dark:text-[#D1E3D8]">
              <GitMerge className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div>
                  Transaksi baru <strong className="font-mono">{pendingAutoMerge.tx.txNumber}</strong>{' '}
                  ({pendingAutoMerge.tx.productName} ·{' '}
                  <span className="font-mono tabular-nums">
                    {formatNumber(pendingAutoMerge.tx.quantity, 1)} {pendingAutoMerge.tx.unit}
                  </span>{' '}
                  ·{' '}
                  <strong className="font-mono tabular-nums">
                    {formatIDR(pendingAutoMerge.tx.total)}
                  </strong>
                  ) memiliki pelanggan, tanggal ({formatDateID(pendingAutoMerge.tx.date)}), dan penjual yang sama dengan Invoice aktif{' '}
                  <strong className="font-mono text-[#0B5D2A] dark:text-[#86EFAC]">
                    {pendingAutoMerge.targetInvoice.invoiceNumber}
                  </strong>
                  .
                </div>
                <div className="text-[11px] text-[#54675B] dark:text-[#96B09F]">
                  Jika digabungkan, item sejenis otomatis dijumlahkan (Auto-Merge Qty &amp; Subtotal) dalam 1 Invoice tanpa membuat invoice ganda.
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={mergingToInvoice}
                onClick={() => setPendingAutoMerge(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] dark:text-[#96B09F] hover:bg-[#F2F6F4] dark:hover:bg-[#162B20]"
              >
                Biarkan Terpisah
              </button>
              <RippleButton
                type="button"
                disabled={mergingToInvoice}
                onClick={handleConfirmAutoMergeToInvoice}
                className="px-4 py-2 text-xs"
              >
                <GitMerge className="w-3.5 h-3.5" />
                {mergingToInvoice
                  ? 'Menggabungkan...'
                  : `Gabungkan ke ${pendingAutoMerge.targetInvoice.invoiceNumber}`}
              </RippleButton>
            </div>
          </div>
        )}
      </Modal>
    </DataSyncProvider>
    );
  };

  return (
    <>
      {renderActiveScreen()}
      <AppLoadingScreen visible={showAppLoading} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            <FamoHubApp />
          </AuthProvider>
          <ToastHost />
        </MotionConfig>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
