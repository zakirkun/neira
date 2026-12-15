<script lang="ts">
  import { Download, ScrollText } from '@lucide/svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let exportUrl = $derived.by(() => {
    const qs = new URLSearchParams();
    if (data.action) qs.set('action', data.action);
    if (data.targetType) qs.set('targetType', data.targetType);
    const suffix = qs.toString();
    return `/admin/audit-logs/export${suffix ? `?${suffix}` : ''}`;
  });
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="flex flex-wrap items-start justify-between gap-4">
    <div class="space-y-1">
      <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
        <ScrollText class="h-3.5 w-3.5" />
        <span>Immutable Compliance Trail</span>
      </div>
      <h1 class="text-2xl font-bold tracking-tight text-foreground">Audit Logs</h1>
      <p class="text-sm text-muted">
        Append-only record of every RBAC role/menu edit, moderation decision, strike, and transcode retry.
      </p>
    </div>

    <a
      href={exportUrl}
      class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
    >
      <Download class="h-3.5 w-3.5" />
      <span>Export CSV</span>
    </a>
  </header>

  <form method="GET" class="flex flex-wrap items-center gap-2">
    <input
      name="action"
      value={data.action}
      placeholder="Filter action (e.g. RBAC_, MODERATION_)"
      class="w-64 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs text-foreground"
    />
    <select
      name="targetType"
      value={data.targetType}
      class="rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs text-foreground"
    >
      <option value="">All Target Types</option>
      <option value="ROLE">ROLE</option>
      <option value="MENU">MENU</option>
      <option value="ADMIN_USER">ADMIN_USER</option>
      <option value="VIDEO">VIDEO</option>
      <option value="USER">USER</option>
      <option value="SOUND">SOUND</option>
    </select>
    <button
      type="submit"
      class="rounded-lg border border-border bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-foreground hover:border-primary"
    >
      Apply Filters
    </button>
  </form>

  {#if data.serviceError}
    <div class="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
      {data.serviceError}
    </div>
  {/if}

  <section class="rounded-xl border border-border bg-surface-elevated">
    {#if data.logs.length === 0}
      <p class="px-5 py-10 text-center text-xs text-muted">No audit logs match the current filter.</p>
    {:else}
    <div class="overflow-x-auto">
      <table class="w-full text-left text-xs">
        <thead class="border-b border-border bg-surface/50 text-[11px] text-muted uppercase">
          <tr>
            <th class="px-4 py-2.5">Timestamp</th>
            <th class="px-4 py-2.5">Actor</th>
            <th class="px-4 py-2.5">Action</th>
            <th class="px-4 py-2.5">Target</th>
            <th class="px-4 py-2.5">State Diff</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border/60">
          {#each data.logs as log (log.id)}
            <tr class="align-top hover:bg-surface/40">
              <td class="whitespace-nowrap px-4 py-2.5 text-muted">
                {new Date(log.createdAt).toLocaleString()}
              </td>
              <td class="whitespace-nowrap px-4 py-2.5">
                <div class="font-medium text-foreground">{log.adminName ?? 'System'}</div>
                <div class="font-mono text-[10px] text-muted">{log.adminEmail ?? '—'}</div>
              </td>
              <td class="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-primary">
                {log.action}
              </td>
              <td class="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted">
                {log.targetType ?? '—'}{log.targetId ? `:${log.targetId.slice(0, 8)}` : ''}
              </td>
              <td class="max-w-md px-4 py-2.5 font-mono text-[10px] text-muted">
                {#if log.beforeState || log.afterState}
                  <details>
                    <summary class="cursor-pointer truncate text-primary hover:underline">
                      {log.afterState ? `after: ${JSON.stringify(log.afterState).slice(0, 72)}` : 'Inspect state diff'}
                    </summary>
                    <div class="mt-2 space-y-1.5 rounded border border-border bg-surface p-2">
                      {#if log.beforeState}
                        <div>
                          <div class="text-[9px] font-semibold text-amber-300 uppercase">Before</div>
                          <pre class="max-h-40 overflow-auto whitespace-pre-wrap text-[10px] text-muted">{JSON.stringify(log.beforeState, null, 2)}</pre>
                        </div>
                      {/if}
                      {#if log.afterState}
                        <div>
                          <div class="text-[9px] font-semibold text-emerald-300 uppercase">After</div>
                          <pre class="max-h-40 overflow-auto whitespace-pre-wrap text-[10px] text-foreground">{JSON.stringify(log.afterState, null, 2)}</pre>
                        </div>
                      {/if}
                    </div>
                  </details>
                {:else}
                  <span>—</span>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {/if}
  </section>
</div>
