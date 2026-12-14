<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, PanelLeft, Plus, ShieldAlert, Trash2 } from '@lucide/svelte';
  import { ICON_KEYS, getLucideIcon } from '$lib/config/icons';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let selectedIcon = $state('layout-dashboard');
  let SelectedPreviewIcon = $derived(getLucideIcon(selectedIcon));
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
                    <div class="font-medium text-foreground">{item.label}</div>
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
                    <form method="POST" action="?/updateMenu" use:enhance class="flex items-center gap-1.5">
                      <input type="hidden" name="menuId" value={item.id} />
                      <input type="hidden" name="label" value={item.label} />
                      <input type="hidden" name="routePath" value={item.routePath} />
                      <input type="hidden" name="iconKey" value={item.iconKey} />
                      <input type="hidden" name="sectionGroup" value={item.sectionGroup} />
                      <input
                        name="sortOrder"
                        type="number"
                        value={item.sortOrder}
                        class="w-14 rounded border border-border bg-surface px-1.5 py-1 text-[11px]"
                      />
                      <label class="inline-flex items-center gap-1 text-[11px] text-muted">
                        <input type="checkbox" name="isVisible" checked={item.isVisible} class="accent-primary" />
                        <span>Vis</span>
                      </label>
                      <button
                        type="submit"
                        class="rounded bg-primary/15 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/25"
                      >
                        Save
                      </button>
                    </form>
                    <form method="POST" action="?/deleteMenu" use:enhance>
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
          {/each}
        </tbody>
      </table>
    </div>
  </section>
</div>
