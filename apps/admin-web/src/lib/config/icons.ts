import type { Component } from 'svelte';
import {
  Clapperboard,
  Compass,
  Cpu,
  KeyRound,
  LayoutDashboard,
  MapPin,
  PanelLeft,
  ScrollText,
  ShieldAlert,
  Smartphone,
  Users,
} from '@lucide/svelte';

type IconComponent = Component<{ class?: string; size?: number }>;

export const ICON_REGISTRY: Record<string, IconComponent> = {
  'layout-dashboard': LayoutDashboard as IconComponent,
  'shield-alert': ShieldAlert as IconComponent,
  users: Users as IconComponent,
  clapperboard: Clapperboard as IconComponent,
  'map-pin': MapPin as IconComponent,
  compass: Compass as IconComponent,
  cpu: Cpu as IconComponent,
  'key-round': KeyRound as IconComponent,
  'panel-left': PanelLeft as IconComponent,
  'scroll-text': ScrollText as IconComponent,
  smartphone: Smartphone as IconComponent,
};

export const ICON_KEYS = Object.keys(ICON_REGISTRY);

export function getLucideIcon(key: string): IconComponent {
  return ICON_REGISTRY[key] ?? (LayoutDashboard as IconComponent);
}
