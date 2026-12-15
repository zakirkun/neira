<script lang="ts">
  import { enhance } from '$app/forms';
  import { KeyRound, ShieldAlert } from '@lucide/svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<div class="flex min-h-[85vh] items-center justify-center">
  <div class="w-full max-w-md rounded-2xl border border-border bg-surface-elevated p-7 shadow-xl">
    <div class="mb-6 flex items-center gap-3">
      <div
        class="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground"
      >
        N
      </div>
      <div>
        <h1 class="text-lg font-bold tracking-tight text-foreground">Neira Operations Console</h1>
        <p class="text-xs text-muted">Dynamic RBAC, Moderation & Banda Neira Curation</p>
      </div>
    </div>

    {#if form?.error}
      <div class="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
        <ShieldAlert class="h-4 w-4 shrink-0 text-rose-400" />
        <span>{form.error}</span>
      </div>
    {/if}

    <form method="POST" use:enhance class="space-y-4">
      <input type="hidden" name="nextPath" value={data.nextPath} />

      <div>
        <label for="admin-email" class="block text-xs font-medium text-muted">Staff Email</label>
        <input
          id="admin-email"
          name="email"
          type="email"
          required
          value={form?.email ?? ''}
          placeholder="staff@neira.app"
          class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
        />
      </div>

      <div>
        <label for="admin-password" class="block text-xs font-medium text-muted">Password</label>
        <input
          id="admin-password"
          name="password"
          type="password"
          required
          placeholder="••••••••••••"
          class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
        />
      </div>

      <button
        type="submit"
        class="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
      >
        <KeyRound class="h-4 w-4" />
        <span>Sign In to Admin Panel</span>
      </button>
    </form>

    {#if data.isDev}
      <div class="mt-5 rounded-lg border border-border bg-surface/60 p-3 text-[11px] text-muted">
        <p class="font-semibold text-foreground">Local Dev Seed Accounts:</p>
        <p class="mt-1 font-mono">Super Admin: ops@neira.app (see seed.ts)</p>
        <p class="font-mono">Moderator: mod@neira.app (see seed.ts)</p>
      </div>
    {/if}
  </div>
</div>
