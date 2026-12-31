import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeftRight, ChevronDown, LogOut, Shield } from 'lucide-react';
import type { NavNode } from '../config/navigation';
import { findAncestorIdsByRoute } from '../config/navigation';

const EASE_ACCORDION: [number, number, number, number] = [0.32, 0.72, 0, 1];

interface SidebarNavProps {
  navTree: NavNode[];
  activeRoute: string;
  collapsed?: boolean;
  isSuperAdmin: boolean;
  onSelectNode: (node: NavNode) => void;
  onOpenFounderCenter: () => void;
  onOpenWorkspaceSwitcher: () => void;
  onLogout: () => void;
}

export function SidebarNav({
  navTree,
  activeRoute,
  collapsed = false,
  isSuperAdmin,
  onSelectNode,
  onOpenFounderCenter,
  onOpenWorkspaceSwitcher,
  onLogout,
}: SidebarNavProps) {
  const [expandedIds, setExpandedIds] = useState<string[]>(() =>
    findAncestorIdsByRoute(navTree, activeRoute)
  );

  // Auto-expand ancestor groups whenever activeRoute changes (including page reload/refresh)
  useEffect(() => {
    const ancestors = findAncestorIdsByRoute(navTree, activeRoute);
    if (ancestors.length > 0) {
      setExpandedIds((prev) => Array.from(new Set([...prev, ...ancestors])));
    }
  }, [navTree, activeRoute]);

  const toggleGroup = (id: string) => {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const renderLevel3 = (items: NavNode[]) => (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.25, ease: EASE_ACCORDION }}
      className="overflow-hidden"
    >
      <div className="ml-4 pl-3 border-l border-[#D7E2DC] mt-1 mb-1 space-y-0.5">
        {items.map((leaf, idx) => {
          const isActive = leaf.route === activeRoute;
          return (
            <motion.button
              key={leaf.id}
              type="button"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.2, delay: idx * 0.05, ease: EASE_ACCORDION }}
              whileTap={{ scale: 0.96 }}
              onClick={() => onSelectNode(leaf)}
              title={leaf.label}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B3D2C]/30 ${
                isActive
                  ? 'bg-[#0B3D2C] text-white font-semibold'
                  : 'text-[#365246] font-medium hover:bg-[#F3F6F4]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
                  isActive ? 'bg-white' : 'bg-[#9AA8A1]'
                }`}
              />
              <span className="truncate">{leaf.label}</span>
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );

  const renderLevel2 = (items: NavNode[]) => (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.25, ease: EASE_ACCORDION }}
      className="overflow-hidden"
    >
      <div className="ml-5 pl-3 border-l border-[#D7E2DC] mt-1 mb-1.5 space-y-0.5">
        {items.map((child, idx) => {
          const Icon = child.icon;
          const hasNested = Boolean(child.children && child.children.length > 0);
          const isExpanded = expandedIds.includes(child.id);
          const isActive = child.route === activeRoute;

          if (hasNested && child.children) {
            return (
              <motion.div
                key={child.id}
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.05, ease: EASE_ACCORDION }}
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => toggleGroup(child.id)}
                  title={child.label}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B3D2C]/30 ${
                    isExpanded
                      ? 'bg-[#EDF3EF] text-[#0B3D2C] font-semibold'
                      : 'text-[#365246] font-medium hover:bg-[#F3F6F4]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {Icon && (
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${
                          isExpanded ? 'text-[#0B3D2C]' : 'text-[#526E61]'
                        }`}
                        strokeWidth={1.75}
                      />
                    )}
                    <span className="truncate">{child.label}</span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                      isExpanded ? 'rotate-180 text-[#0B3D2C]' : 'text-[#6A8277]'
                    }`}
                    strokeWidth={1.75}
                  />
                </motion.button>

                <AnimatePresence initial={false}>
                  {isExpanded && renderLevel3(child.children)}
                </AnimatePresence>
              </motion.div>
            );
          }

          return (
            <motion.button
              key={child.id}
              type="button"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.2, delay: idx * 0.05, ease: EASE_ACCORDION }}
              whileTap={{ scale: 0.96 }}
              onClick={() => onSelectNode(child)}
              title={child.label}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B3D2C]/30 ${
                isActive
                  ? 'bg-[#0B3D2C] text-white font-semibold'
                  : 'text-[#365246] font-medium hover:bg-[#F3F6F4]'
              }`}
            >
              {Icon && (
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    isActive ? 'text-white' : 'text-[#526E61]'
                  }`}
                  strokeWidth={1.75}
                />
              )}
              <span className="truncate">{child.label}</span>
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );

  const isFounderActive = activeRoute === '/founder-control-center';

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Main Scrollable Navigation Tree */}
      <nav
        aria-label="Navigasi Utama FamoHUB"
        className="flex-1 overflow-y-auto overscroll-contain sidebar-scroll px-3 py-2 space-y-0.5"
      >
        {navTree.map((node, index) => {
          const Icon = node.icon;
          const hasChildren = Boolean(node.children && node.children.length > 0);
          const isExpanded = expandedIds.includes(node.id);
          const isActive = node.route === activeRoute;
          const prevSection = index > 0 ? navTree[index - 1].section : undefined;
          const showSectionHeader = Boolean(node.section && node.section !== prevSection);

          const sectionDivider = showSectionHeader ? (
            !collapsed ? (
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-3 pt-3 pb-1 select-none">
                {node.section}
              </div>
            ) : (
              <div className="my-1.5 mx-2 h-px bg-slate-200/70" aria-hidden="true" />
            )
          ) : null;

          if (hasChildren && node.children) {
            const firstLeaf = (n: NavNode): NavNode =>
              n.children && n.children.length > 0 ? firstLeaf(n.children[0]) : n;

            return (
              <div key={node.id}>
                {sectionDivider}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    if (collapsed) {
                      onSelectNode(firstLeaf(node));
                    } else {
                      toggleGroup(node.id);
                    }
                  }}
                  title={node.label}
                  className={`w-full flex items-center ${
                    collapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } py-2 rounded-xl text-[13.5px] transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B3D2C]/30 ${
                    isExpanded && !collapsed
                      ? 'bg-[#EDF3EF] text-[#0B3D2C] font-semibold'
                      : 'text-[#365246] font-medium hover:bg-[#F3F6F4]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {Icon && (
                      <Icon
                        className={`w-[17px] h-[17px] shrink-0 ${
                          isExpanded && !collapsed ? 'text-[#0B3D2C]' : 'text-[#4B665A]'
                        }`}
                        strokeWidth={1.75}
                      />
                    )}
                    {!collapsed && <span className="truncate">{node.label}</span>}
                  </span>
                  {!collapsed && (
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                        isExpanded ? 'rotate-180 text-[#0B3D2C]' : 'text-[#6A8277]'
                      }`}
                      strokeWidth={1.75}
                    />
                  )}
                </motion.button>

                {!collapsed && (
                  <AnimatePresence initial={false}>
                    {isExpanded && renderLevel2(node.children)}
                  </AnimatePresence>
                )}
              </div>
            );
          }

          return (
            <div key={node.id}>
              {sectionDivider}
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => onSelectNode(node)}
                title={node.label}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                } py-2 rounded-xl text-[13.5px] transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B3D2C]/30 ${
                  isActive
                    ? 'bg-[#0B3D2C] text-white font-semibold'
                    : 'text-[#365246] font-medium hover:bg-[#F3F6F4]'
                }`}
              >
                {Icon && (
                  <Icon
                    className={`w-[17px] h-[17px] shrink-0 ${
                      isActive ? 'text-white' : 'text-[#4B665A]'
                    }`}
                    strokeWidth={1.75}
                  />
                )}
                {!collapsed && <span className="truncate">{node.label}</span>}
              </motion.button>
            </div>
          );
        })}
      </nav>

      {/* Compact Utility Dock Footer (Sticky Bottom) */}
      <div
        className={`shrink-0 border-t border-slate-200/70 bg-white/95 ${
          collapsed
            ? 'px-2 py-2.5 flex flex-col items-center gap-2'
            : 'px-3 py-2.5 flex items-center justify-between gap-1.5'
        }`}
      >
        {isSuperAdmin && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onOpenFounderCenter}
            title="Founder Control Center"
            aria-label="Founder Control Center"
            className={`inline-flex items-center justify-center rounded-full text-xs font-medium transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/50 ${
              collapsed ? 'w-9 h-9 p-0' : 'flex-1 gap-1 px-2.5 py-1.5 whitespace-nowrap'
            } ${
              isFounderActive
                ? 'bg-amber-100 text-amber-700 ring-1 ring-amber-300/80'
                : 'bg-amber-50 hover:bg-amber-100 text-amber-700'
            }`}
          >
            <Shield className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
            {!collapsed && <span>Founder</span>}
          </motion.button>
        )}

        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={onOpenWorkspaceSwitcher}
          title="Ganti Workspace"
          aria-label="Ganti Workspace"
          className={`inline-flex items-center justify-center rounded-full text-xs font-medium bg-emerald-900/5 hover:bg-emerald-900/10 text-[#1A4D3E] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1A4D3E]/30 ${
            collapsed ? 'w-9 h-9 p-0' : 'flex-1 gap-1 px-2.5 py-1.5 whitespace-nowrap'
          }`}
        >
          <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
          {!collapsed && <span>Switch</span>}
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={onLogout}
          title="Keluar dari akun"
          aria-label="Keluar dari akun"
          className={`inline-flex items-center justify-center rounded-full text-xs font-medium bg-red-50 hover:bg-red-100 text-red-600 transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40 ${
            collapsed ? 'w-9 h-9 p-0' : 'flex-1 gap-1 px-2.5 py-1.5 whitespace-nowrap'
          }`}
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
          {!collapsed && <span>Keluar</span>}
        </motion.button>
      </div>
    </div>
  );
}
