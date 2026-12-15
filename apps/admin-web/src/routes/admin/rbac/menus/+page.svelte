<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, PanelLeft, Plus, ShieldAlert, Trash2 } from '@lucide/svelte';
  import { ICON_KEYS, getLucideIcon } from '$lib/config/icons';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let selectedIcon = $state('layout-dashboard');
  let SelectedPreviewIcon = $derived(getLucideIcon(selectedIcon));
  let editingMenuId = $state<string | null>(null);
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="space-y-1">
    <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
      <PanelLeft class="h-3.5 w-3.5" />
      <span>Dynamic Navigation Architecture</span>
    </div>
    <h1 class="text-2xl font-bold tracking-tight text-foreground">Dynamic Menu Tree Builder</h1>
    <p class="text-sm text-muted">
      Configure sidebar groups, nested child routes, Lucide icons, sort order, and required RBAC permissions dynamically from PostgreSQL.
    </p>
  </header>

  {#if data.serviceError}
    <div class="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
      {data.serviceError}
    </div>
  {/if}

  {#if form?.error}
    <div class="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
      <ShieldAlert class="h-4 w-4 shrink-0 text-rose-400" />
      <span>{form.error}</span>
    </div>
  {:else if form?.success && form?.message}
    <div class="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
      <CheckCircle2 class="h-4 w-4 shrink-0 text-emerald-400" />
      <span>{form.message}</span>
    </div>
  {/if}

  {#if data.canWrite}
    <section class="rounded-xl border border-border bg-surface-elevated p-5">
      <div class="mb-4 flex items-center gap-2">
        <Plus class="h-4 w-4 text-primary" />
        <h2 class="text-sm font-semibold text-foreground">Add Dynamic Menu Node</h2>
      </div>

      <form method="POST" action="?/createMenu" use:enhance class="grid gap-4 md:grid-cols-3">
        <div>
          <label for="menu-code" class="block text-xs text-muted">Menu Code</label>
          <input
            id="menu-code"
            name="code"
            required
            pattern="[a-z0-9_]+"
            placeholder="nav_custom_reports"
            class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground"
          />
        </div>

        <div>
          <label for="menu-label" class="block text-xs text-muted">Sidebar Label</label>
          <input
            id="menu-label"
            name="label"
            required
            placeholder="Escalated Appeals"
            class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
          />
        </div>

        <div>
          <label for="menu-route" class="block text-xs text-muted">Route Path</label>
          <input
            id="menu-route"
            name="routePath"
            required
            placeholder="/admin/moderation?priority=URGENT"
            class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground"
          />
        </div>

        <div>
          <label for="menu-section" class="block text-xs text-muted">Section Group</label>
          <select
            id="menu-section"
            name="sectionGroup"
            class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
          >
            <option value="OVERVIEW">OVERVIEW</option>
            <option value="TRUST_SAFETY">TRUST_SAFETY</option>
            <option value="CONTENT">CONTENT</option>
            <option value="SYSTEM" selected>SYSTEM</option>
          </select>
        </div>

        <div>
          <label for="menu-parent" class="block text-xs text-muted">Parent Menu (Optional Nesting)</label>
          <select
            id="menu-parent"
            name="parentId"
            class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
          >
            <option value="">None (Top-level item)</option>
            {#each data.menus as item (item.id)}
              <option value={item.id}>{item.label} ({item.code})</option>
            {/each}
          </select>
        </div>

        <div>
          <label for="menu-icon" class="block text-xs text-muted">Lucide Icon & Sort Order</label>
          <div class="mt-1 flex items-center gap-2">
            <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-primary">
              <SelectedPreviewIcon class="h-4 w-4" />
            </div>
            <select
              id="menu-icon"
              name="iconKey"
              bind:value={selectedIcon}
              class="flex-1 rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-foreground"
            >
              {#each ICON_KEYS as iconKey (iconKey)}
                <option value={iconKey}>{iconKey}</option>
              {/each}
            </select>
            <input
              name="sortOrder"
              type="number"
              value="95"
              class="w-20 rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-foreground"
            />
          </div>
        </div>

        <div class="md:col-span-2">
          <label for="menu-perms" class="block text-xs text-muted">Required Permissions (Hold Ctrl/Cmd to multi-select)</label>
          <select
            id="menu-perms"
            name="requiredPermissions"
            multiple
            size="3"
            class="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-[11px] text-foreground"
          >
            {#each data.permissions as perm (perm.id)}
              <option value={perm.code}>{perm.code}</option>
            {/each}
          </select>
        </div>

        <div class="flex flex-col justify-between gap-3">
          <label class="mt-5 inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" name="isVisible" checked class="h-4 w-4 accent-primary" />
            <span>Visible in Sidebar</span>
          </label>
          <button
            type="submit"
            class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            <Plus class="h-3.5 w-3.5" />
            <span>Add Menu Item</span>
          </button>
        </div>
      </form>
    </section>
  {/if}

  <!-- Existing Menus Table -->
  <section class="rounded-xl border border-border bg-surface-elevated">
    <div class="border-b border-border px-5 py-3.5">
      <h2 class="text-sm font-semibold text-foreground">Navigation Nodes ({data.menus.length})</h2>
    </div>
    {#if data.menus.length === 0}
      <div class="p-10 text-center">
        <p class="text-sm font-medium text-foreground">No dynamic menus configured</p>
        <p class="mt-1 text-xs text-muted">Add a navigation node above to populate the sidebar.</p>
      </div>
    {:else}
    <div class="overflow-x-auto">
      <table class="w-full text-left text-xs">
        <thead class="border-b border-border bg-surface/50 text-[11px] text-muted uppercase">
          <tr>
            <th class="px-4 py-2.5">Order</th>
            <th class="px-4 py-2.5">Menu</th>
            <th class="px-4 py-2.5">Route</th>
            <th class="px-4 py-2.5">Section</th>
            <th class="px-4 py-2.5">Required Permissions</th>
            <th class="px-4 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border/60">
          {#each data.menus as item (item.id)}
            {@const Icon = getLucideIcon(item.iconKey)}
            <tr class="hover:bg-surface/40">
              <td class="px-4 py-2.5 font-mono text-muted">{item.sortOrder}</td>
              <td class="px-4 py-2.5">
                <div class="flex items-center gap-2">
                  <Icon class="h-4 w-4 text-primary" />
                  <div>
                    <div class="font-medium text-foreground">
                      {item.label}
                      {#if !item.isVisible}
                        <span class="ml-1 rounded bg-white/10 px-1 py-0.5 text-[9px] text-muted">Hidden</span>
                      {/if}
                    </div>
                    <div class="font-mono text-[10px] text-muted">{item.code}</div>
                  </div>
                </div>
              </td>
              <td class="px-4 py-2.5 font-mono text-muted">{item.routePath}</td>
              <td class="px-4 py-2.5 text-muted">{item.sectionGroup}</td>
              <td class="px-4 py-2.5">
                <div class="flex flex-wrap gap-1">
                  {#each item.requiredPermissions as p (p)}
                    <span class="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                      {p}
                    </span>
                  {/each}
                </div>
              </td>
              <td class="px-4 py-2.5">
                {#if data.canWrite}
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      onclick={() => (editingMenuId = editingMenuId === item.id ? null : item.id)}
                      class="rounded border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary"
                    >
                      {editingMenuId === item.id ? 'Close' : 'Edit'}
                    </button>
                    <form
                      method="POST"
                      action="?/deleteMenu"
                      use:enhance
                      onsubmit={(e) => {
                        if (!confirm(`Delete dynamic menu "${item.label}" (${item.code})?`)) e.preventDefault();
                      }}
                    >
                      <input type="hidden" name="menuId" value={item.id} />
                      <button
                        type="submit"
                        title="Delete menu item"
                        class="rounded p-1 text-muted hover:text-rose-400"
                      >
                        <Trash2 class="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </div>
                {/if}
              </td>
            </tr>
            {#if data.canWrite && editingMenuId === item.id}
              <tr class="bg-surface/60">
                <td colspan="6" class="px-5 py-4">
                  <form
                    method="POST"
                    action="?/updateMenu"
                    use:enhance={() => {
                      return async ({ result, update }) => {
                        if (result.type === 'success') editingMenuId = null;
                        await update();
                      };
                    }}
                    class="grid gap-3 md:grid-cols-4"
                  >
                    <input type="hidden" name="menuId" value={item.id} />
                    <input type="hidden" name="editPermissions" value="1" />
                    <div>
                      <label for="edit-label-{item.id}" class="block text-[11px] text-muted">Label</label>
                      <input
                        id="edit-label-{item.id}"
                        name="label"
                        required
                        value={item.label}
                        class="mt-1 w-full rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
                      />
                    </div>
                    <div>
                      <label for="edit-route-{item.id}" class="block text-[11px] text-muted">Route Path</label>
                      <input
                        id="edit-route-{item.id}"
                        name="routePath"
                        required
                        value={item.routePath}
                        class="mt-1 w-full rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-foreground"
                      />
                    </div>
                    <div>
                      <label for="edit-section-{item.id}" class="block text-[11px] text-muted">Section</label>
                      <select
                        id="edit-section-{item.id}"
                        name="sectionGroup"
                        class="mt-1 w-full rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
                      >
                        {#each ['OVERVIEW', 'TRUST_SAFETY', 'CONTENT', 'SYSTEM'] as grp (grp)}
                          <option value={grp} selected={item.sectionGroup === grp}>{grp}</option>
                        {/each}
                      </select>
                    </div>
                    <div class="grid grid-cols-2 gap-2">
                      <div>
                        <label for="edit-icon-{item.id}" class="block text-[11px] text-muted">Icon</label>
                        <select
                          id="edit-icon-{item.id}"
                          name="iconKey"
                          class="mt-1 w-full rounded border border-border bg-surface px-2 py-1.5 text-xs text-foreground"
                        >
                          {#each ICON_KEYS as k (k)}
                            <option value={k} selected={item.iconKey === k}>{k}</option>
                          {/each}
                        </select>
                      </div>
                      <div>
                        <label for="edit-order-{item.id}" class="block text-[11px] text-muted">Sort Order</label>
                        <input
                          id="edit-order-{item.id}"
                          name="sortOrder"
                          type="number"
                          min="0"
                          max="9999"
                          value={item.sortOrder}
                          class="mt-1 w-full rounded border border-border bg-surface px-2 py-1.5 text-xs text-foreground"
                        />
                      </div>
                    </div>
                    <div>
                      <label for="edit-parent-{item.id}" class="block text-[11px] text-muted">Parent Menu</label>
                      <select
                        id="edit-parent-{item.id}"
                        name="parentId"
                        class="mt-1 w-full rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
                      >
                        <option value="" selected={!item.parentId}>None (Top-level)</option>
                        {#each data.menus.filter((m) => m.id !== item.id) as candidate (candidate.id)}
                          <option value={candidate.id} selected={item.parentId === candidate.id}>
                            {candidate.label} ({candidate.code})
                          </option>
                        {/each}
                      </select>
                    </div>
                    <div class="md:col-span-2">
                      <label for="edit-perms-{item.id}" class="block text-[11px] text-muted">Required Permissions</label>
                      <select
                        id="edit-perms-{item.id}"
                        name="requiredPermissions"
                        multiple
                        size="3"
                        class="mt-1 w-full rounded border border-border bg-surface px-2 py-1 font-mono text-[11px] text-foreground"
                      >
                        {#each data.permissions as perm (perm.id)}
                          <option value={perm.code} selected={item.requiredPermissions.includes(perm.code)}>
                            {perm.code}
                          </option>
                        {/each}
                      </select>
                    </div>
                    <div class="flex flex-col justify-end gap-2">
                      <label class="inline-flex items-center gap-1.5 text-xs text-foreground">
                        <input type="checkbox" name="isVisible" checked={item.isVisible} class="accent-primary" />
                        <span>Visible in Sidebar</span>
                      </label>
                      <button
                        type="submit"
                        class="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                      >
                        Save Menu Changes
                      </button>
                    </div>
                  </form>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
    {/if}
  </section>
</div>
