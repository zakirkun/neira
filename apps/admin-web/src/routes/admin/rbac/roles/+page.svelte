<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, KeyRound, Plus, ShieldAlert, Trash2, Users } from '@lucide/svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let selectedRoleId = $state<string>('');

  $effect(() => {
    if (!selectedRoleId && data.roles.length > 0) {
      selectedRoleId = data.roles[0].id;
    }
  });

  let selectedRole = $derived(
    data.roles.find((r) => r.id === selectedRoleId) ?? data.roles[0] ?? null,
  );

  let permissionsByModule = $derived.by(() => {
    const groups = new Map<string, typeof data.permissions>();
    for (const perm of data.permissions) {
      const list = groups.get(perm.module) ?? [];
      list.push(perm);
      groups.set(perm.module, list);
    }
    return Array.from(groups.entries());
  });
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="space-y-1">
    <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
      <KeyRound class="h-3.5 w-3.5" />
      <span>Dynamic RBAC Governance</span>
    </div>
    <h1 class="text-2xl font-bold tracking-tight text-foreground">Roles & Permission Matrix</h1>
    <p class="text-sm text-muted">
      Create custom roles, assign granular <code class="font-mono">module:resource:action</code> permissions, and manage staff role assignments with instant Redis invalidation.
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

  <div class="grid gap-6 lg:grid-cols-3">
    <!-- Left Column: Role List + Create Role -->
    <aside class="space-y-5">
      <section class="rounded-xl border border-border bg-surface-elevated p-4">
        <h2 class="mb-3 text-sm font-semibold text-foreground">Configured Roles ({data.roles.length})</h2>
        <div class="space-y-2">
          {#each data.roles as role (role.id)}
            <div
              class="flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 transition-colors {selectedRole?.id === role.id
                ? 'border-primary bg-primary/10'
                : 'border-border bg-surface hover:border-primary/40'}"
            >
              <button
                type="button"
                onclick={() => (selectedRoleId = role.id)}
                class="min-w-0 flex-1 text-left"
              >
                <div class="flex items-center gap-2">
                  <span class="truncate text-xs font-semibold text-foreground">{role.name}</span>
                  {#if role.isSystem}
                    <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-muted">System</span>
                  {/if}
                </div>
                <p class="mt-0.5 truncate font-mono text-[11px] text-muted">
                  {role.code} · {role.permissions.length} perms · {role.assignedStaffCount} staff
                </p>
              </button>

              {#if data.canWrite && !role.isSystem}
                <form
                  method="POST"
                  action="?/deleteRole"
                  use:enhance
                  onsubmit={(e) => {
                    if (!confirm(`Delete custom role "${role.name}" (${role.code})?`)) e.preventDefault();
                  }}
                >
                  <input type="hidden" name="roleId" value={role.id} />
                  <button
                    type="submit"
                    title="Delete custom role"
                    class="rounded p-1 text-muted hover:text-rose-400"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </button>
                </form>
              {/if}
            </div>
          {/each}
        </div>
      </section>

      {#if data.canWrite}
        <section class="rounded-xl border border-border bg-surface-elevated p-4">
          <div class="mb-3 flex items-center gap-2">
            <Plus class="h-4 w-4 text-primary" />
            <h2 class="text-sm font-semibold text-foreground">Create Custom Role</h2>
          </div>
          <form method="POST" action="?/createRole" use:enhance class="space-y-3">
            <div>
              <label for="role-code" class="block text-xs text-muted">Role Code</label>
              <input
                id="role-code"
                name="code"
                required
                pattern="[a-z0-9_]+"
                placeholder="banda_curator_jr"
                class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label for="role-name" class="block text-xs text-muted">Display Name</label>
              <input
                id="role-name"
                name="name"
                required
                placeholder="Banda Cultural Editor"
                class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label for="role-desc" class="block text-xs text-muted">Description</label>
              <input
                id="role-desc"
                name="description"
                placeholder="Curates verified Banda Neira Places"
                class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <button
              type="submit"
              class="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
            >
              <Plus class="h-3.5 w-3.5" />
              <span>Create Role</span>
            </button>
          </form>
        </section>
      {/if}
    </aside>

    <!-- Right 2 Columns: Permission Matrix for Selected Role -->
    <section class="rounded-xl border border-border bg-surface-elevated p-5 lg:col-span-2">
      {#if selectedRole}
        {#key selectedRole.id}
          <form method="POST" action="?/updatePermissions" use:enhance class="space-y-5">
            <input type="hidden" name="roleId" value={selectedRole.id} />

            <div class="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              {#if data.canWrite && !selectedRole.isSystem}
                <div class="flex-1 space-y-2">
                  <div class="grid gap-2 sm:grid-cols-2">
                    <input
                      name="name"
                      required
                      value={selectedRole.name}
                      aria-label="Role Display Name"
                      class="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-foreground"
                    />
                    <input
                      name="description"
                      value={selectedRole.description ?? ''}
                      placeholder="Role description..."
                      aria-label="Role Description"
                      class="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-foreground"
                    />
                  </div>
                  <p class="font-mono text-[11px] text-muted">Code: {selectedRole.code}</p>
                </div>
              {:else}
                <div>
                  <h2 class="text-base font-bold text-foreground">{selectedRole.name}</h2>
                  <p class="text-xs text-muted">
                    {selectedRole.description ?? selectedRole.code}
                  </p>
                </div>
              {/if}
              {#if data.canWrite}
                <button
                  type="submit"
                  class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
                >
                  Save Permission Matrix
                </button>
              {/if}
            </div>

            <div class="grid gap-4 md:grid-cols-2">
              {#each permissionsByModule as [moduleName, perms] (moduleName)}
                <fieldset class="rounded-lg border border-border bg-surface/60 p-3.5">
                  <legend class="px-1.5 text-[11px] font-semibold tracking-wider text-primary uppercase">
                    {moduleName}
                  </legend>
                  <div class="mt-1 space-y-2">
                    {#each perms as perm (perm.id)}
                      <label class="flex cursor-pointer items-start gap-2.5 text-xs">
                        <input
                          type="checkbox"
                          name="permissionCodes"
                          value={perm.code}
                          checked={selectedRole.permissions.includes(perm.code)}
                          disabled={!data.canWrite}
                          class="mt-0.5 h-3.5 w-3.5 rounded border-border accent-primary"
                        />
                        <span class="min-w-0">
                          <span class="block font-mono text-[11px] text-foreground">{perm.code}</span>
                          <span class="block text-[11px] text-muted">{perm.description ?? ''}</span>
                        </span>
                      </label>
                    {/each}
                  </div>
                </fieldset>
              {/each}
            </div>
          </form>
        {/key}
      {:else}
        <p class="text-sm text-muted">Select or create a role to configure its permission matrix.</p>
      {/if}
    </section>
  </div>

  <!-- Staff Accounts & Role Assignment -->
  <section class="rounded-xl border border-border bg-surface-elevated p-5 space-y-5">
    <div class="flex items-center gap-2">
      <Users class="h-4 w-4 text-primary" />
      <h2 class="text-base font-semibold text-foreground">Admin Staff Accounts & Role Assignment</h2>
    </div>

    {#if data.canWrite}
      <form
        method="POST"
        action="?/createStaff"
        use:enhance
        class="grid gap-3 rounded-lg border border-border bg-surface/60 p-4 md:grid-cols-5"
      >
        <input
          name="fullName"
          required
          placeholder="Staff Full Name"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <input
          name="email"
          type="email"
          required
          placeholder="curator@neira.app"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <input
          name="password"
          type="password"
          required
          minlength="8"
          placeholder="Initial password (8+)"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <select
          name="roleIds"
          multiple
          size="2"
          aria-label="Initial roles (multi-select)"
          class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
        >
          {#each data.roles as role (role.id)}
            <option value={role.id}>{role.name}</option>
          {/each}
        </select>
        <button
          type="submit"
          class="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          Add Staff User
        </button>
      </form>
    {/if}

    <div class="overflow-x-auto">
      <table class="w-full text-left text-xs">
        <thead class="border-b border-border text-[11px] text-muted uppercase">
          <tr>
            <th class="px-3 py-2">Staff Member</th>
            <th class="px-3 py-2">Email</th>
            <th class="px-3 py-2">Assigned Roles</th>
            <th class="px-3 py-2">Last Login</th>
            {#if data.canWrite}
              <th class="px-3 py-2">Account Controls</th>
            {/if}
          </tr>
        </thead>
        <tbody class="divide-y divide-border/60">
          {#each data.staff as member (member.id)}
            <tr>
              <td class="px-3 py-2.5 font-medium text-foreground">
                <div>
                  {member.fullName}
                  {#if member.isSuperAdmin}
                    <span class="ml-1.5 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">
                      Super Admin
                    </span>
                  {/if}
                  {#if !member.isActive}
                    <span class="ml-1.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-300">
                      Inactive
                    </span>
                  {/if}
                </div>
              </td>
              <td class="px-3 py-2.5 font-mono text-muted">{member.email}</td>
              <td class="px-3 py-2.5">
                {#if data.canWrite}
                  <form method="POST" action="?/assignStaffRoles" use:enhance class="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="staffId" value={member.id} />
                    {#each data.roles as role (role.id)}
                      <label class="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px]">
                        <input
                          type="checkbox"
                          name="roleIds"
                          value={role.id}
                          checked={member.roles.some((r) => r.id === role.id)}
                          class="h-3 w-3 accent-primary"
                        />
                        <span>{role.code}</span>
                      </label>
                    {/each}
                    <button
                      type="submit"
                      class="rounded bg-primary/15 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/25"
                    >
                      Save
                    </button>
                  </form>
                {:else}
                  <span class="text-muted">{member.roles.map((r) => r.name).join(', ') || 'None'}</span>
                {/if}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-muted">
                {member.lastLoginAt ? new Date(member.lastLoginAt).toLocaleString() : 'Never'}
              </td>
              {#if data.canWrite}
                <td class="px-3 py-2.5">
                  <div class="flex flex-wrap items-center gap-1.5">
                    {#if !member.isSuperAdmin}
                      <form
                        method="POST"
                        action="?/updateStaff"
                        use:enhance
                        onsubmit={(e) => {
                          const verb = member.isActive ? 'deactivate' : 'reactivate';
                          if (!confirm(`Are you sure you want to ${verb} ${member.email}?`)) e.preventDefault();
                        }}
                      >
                        <input type="hidden" name="staffId" value={member.id} />
                        <input type="hidden" name="isActive" value={String(!member.isActive)} />
                        <button
                          type="submit"
                          class="rounded border px-2 py-1 text-[11px] font-medium {member.isActive
                            ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                            : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'}"
                        >
                          {member.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </form>
                    {/if}
                    <details class="relative">
                      <summary class="cursor-pointer list-none rounded border border-border bg-surface px-2 py-1 text-[11px] text-muted hover:text-foreground">
                        Reset PW
                      </summary>
                      <form method="POST" action="?/updateStaff" use:enhance class="mt-1.5 flex items-center gap-1">
                        <input type="hidden" name="staffId" value={member.id} />
                        <input
                          name="newPassword"
                          type="password"
                          required
                          minlength="8"
                          placeholder="New pw (8+)"
                          class="w-28 rounded border border-border bg-surface px-2 py-1 text-[11px] text-foreground"
                        />
                        <button
                          type="submit"
                          class="rounded bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground"
                        >
                          Set
                        </button>
                      </form>
                    </details>
                  </div>
                </td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
</div>
