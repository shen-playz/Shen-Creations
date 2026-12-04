export type AdminSectionId = 'all' | 'copy' | 'works' | 'reels' | 'backup';

export interface AdminSectionDef {
  id: AdminSectionId;
  label: string;
  shortLabel: string;
  tabId: string;
  panelId: string;
}

export const ADMIN_SECTIONS: readonly AdminSectionDef[] = [
  {
    id: 'all',
    label: 'All Sections',
    shortLabel: 'All',
    tabId: 'admin-tab-all',
    panelId: 'admin-panel-all',
  },
  {
    id: 'copy',
    label: 'Website Copy',
    shortLabel: 'Copy',
    tabId: 'admin-tab-copy',
    panelId: 'admin-panel-copy',
  },
  {
    id: 'works',
    label: 'Works',
    shortLabel: 'Works',
    tabId: 'admin-tab-works',
    panelId: 'admin-panel-works',
  },
  {
    id: 'reels',
    label: 'Reels',
    shortLabel: 'Reels',
    tabId: 'admin-tab-reels',
    panelId: 'admin-panel-reels',
  },
  {
    id: 'backup',
    label: 'Meta & Backup',
    shortLabel: 'Backup',
    tabId: 'admin-tab-backup',
    panelId: 'admin-panel-backup',
  },
];

export interface AdminKeyContext {
  inTabList?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  isEditableTarget?: boolean;
}

export function isEditableTargetElement(
  el: {tagName?: string; isContentEditable?: boolean} | null | undefined,
): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = (el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function resolveNextAdminSection(
  current: AdminSectionId,
  key: string,
  context: AdminKeyContext = {},
): AdminSectionId | null {
  if (context.ctrlKey || context.metaKey || context.shiftKey) {
    return null;
  }

  const inTabList = Boolean(context.inTabList);
  const altKey = Boolean(context.altKey);
  const isEditable = Boolean(context.isEditableTarget);

  if (!inTabList && isEditable && !altKey) {
    return null;
  }

  const currentIndex = Math.max(
    0,
    ADMIN_SECTIONS.findIndex(s => s.id === current),
  );
  const count = ADMIN_SECTIONS.length;

  if (key === 'ArrowRight' || (inTabList && key === 'ArrowDown')) {
    return ADMIN_SECTIONS[(currentIndex + 1) % count].id;
  }
  if (key === 'ArrowLeft' || (inTabList && key === 'ArrowUp')) {
    return ADMIN_SECTIONS[(currentIndex - 1 + count) % count].id;
  }
  if (inTabList && key === 'Home') {
    return ADMIN_SECTIONS[0].id;
  }
  if (inTabList && key === 'End') {
    return ADMIN_SECTIONS[count - 1].id;
  }

  return null;
}

export function isAdminSectionVisible(
  activeSection: AdminSectionId,
  section: Exclude<AdminSectionId, 'all'>,
): boolean {
  return activeSection === 'all' || activeSection === section;
}
