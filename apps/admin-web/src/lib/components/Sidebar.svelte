<script lang="ts">
  import { page } from '$app/state';
  import { LogOut } from '@lucide/svelte';
  import type { MenuNode, MenuSectionGroup } from '@neira/contracts';
  import { getLucideIcon } from '$lib/config/icons';

  let {
    menuTree,
    adminName,
    roles,
  }: {
    menuTree: MenuNode[];
    adminName: string;
    roles: string[];
  } = $props();

  const sectionLabels: Record<MenuSectionGroup, string> = {
    OVERVIEW: 'Overview',
    TRUST_SAFETY: 'Trust & Safety',
    CONTENT: 'Content & Culture',
    SYSTEM: 'System & RBAC',
  };

  const sectionOrder: MenuSectionGroup[] = ['OVERVIEW', 'TRUST_SAFETY', 'CONTENT', 'SYSTEM'];

  let groupedMenus = $derived(
    sectionOrder
      .map((group) => ({
        group,
        title: sectionLabels[group],
        items: menuTree.filter((item) => item.sectionGroup === group),
      }))
      .filter((section) => section.items.length > 0),
  );

  function isRouteActive(routePath: string): boolean {
    if (routePath.includes('?')) {
      const [targetPath, targetQuery] = routePath.split('?');
      if (page.url.pathname !== targetPath) return false;
      const expected = new URLSearchParams(targetQuery);
      for (const [key, val] of expected.entries()) {
        if (page.url.searchParams.get(key) !== val) return false;
      }
      return true;
    }
    return page.url.pathname === routePath;
  }

  function confirmSignOut(event: SubmitEvent) {
    if (!confirm('Sign out of Neira Operations?')) {
      event.preventDefault();
    }
  }
</script>

{#snippet renderNodes(nodes: MenuNode[], depth: number)}
  <div class={depth > 0 ? 'ml-3.5 space-y-0.5 border-l border-sidebar-border pl-2.5' : 'space-y-0.5'}>
    {#each nodes as item (item.id)}
      {@const Icon = getLucideIcon(item.iconKey)}
      {@const isActive = isRouteActive(item.routePath)}
      <a
        href={item.routePath}
        aria-current={isActive ? 'page' : undefined}
        class="flex items-center rounded-md font-medium transition-colors {depth === 0
          ? 'gap-2.5 px-2.5 py-2 text-sm'
          : 'gap-2 px-2 py-1.5 text-xs'} {isActive
          ? 'bg-primary/15 text-primary'
          : 'text-muted hover:bg-sidebar-accent hover:text-foreground'}"
      >
        <Icon class={depth === 0 ? 'h-4 w-4 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />
        <span class="truncate">{item.label}</span>
      </a>

      {#if item.children && item.children.length > 0 && depth < 6}
        {@render renderNodes(item.children, depth + 1)}
      {/if}
    {/each}
  </div>
{/snippet}

<aside
  aria-label="Neira Admin Navigation"
  class="flex h-screen w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3 py-4"
>
  <div class="mb-6 flex items-center gap-2.5 px-2">
    <div
      class="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground"
    >
      N
    </div>
    <div>
      <div class="text-sm font-semibold tracking-tight text-foreground">Neira Ops</div>
      <div class="text-[11px] text-muted">Banda Neira Platform</div>
    </div>
  </div>

  <nav class="flex-1 space-y-5 overflow-y-auto pr-1">
    {#each groupedMenus as section (section.group)}
      <div>
        <div class="mb-1.5 px-2 text-[10px] font-semibold tracking-wider text-muted uppercase">
          {section.title}
        </div>
        {@render renderNodes(section.items, 0)}
      </div>
    {/each}
  </nav>

  <div class="mt-4 flex items-center justify-between gap-2 border-t border-sidebar-border px-2 pt-3">
    <div class="min-w-0">
      <div class="truncate text-xs font-medium text-foreground">{adminName}</div>
      <div class="truncate text-[11px] text-muted">{roles.join(', ') || 'staff'}</div>
    </div>
    <form method="POST" action="/logout" onsubmit={confirmSignOut}>
      <button
        type="submit"
        title="Sign Out"
        class="rounded-md p-1.5 text-muted transition-colors hover:bg-sidebar-accent hover:text-rose-300"
      >
        <LogOut class="h-4 w-4" />
      </button>
    </form>
  </div>
</aside>
