<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  function healthBadgeClasses(health: string): string {
    switch (health) {
      case 'UP':
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
      case 'DEGRADED':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      case 'WORKER':
        return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
      default:
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    }
  }
</script>

<div class="mx-auto max-w-6xl space-y-6">
  <header class="flex flex-wrap items-start justify-between gap-4">
    <div class="space-y-1">
      <p class="text-xs font-semibold tracking-wider text-primary uppercase">
        Neira Operations Control Plane
      </p>
      <h1 class="text-2xl font-bold tracking-tight">Neira Operations Dashboard</h1>
      <p class="text-sm text-muted">
        Real-time Trust & Safety moderation queue, FFmpeg transcoding health, Banda Neira curation, and dynamic RBAC governance.
      </p>
    </div>
    <span
      class="rounded-full border px-3 py-1 text-xs font-semibold uppercase {data.overallHealth === 'ok'
        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
        : data.overallHealth === 'degraded'
          ? 'border-amber-500/30 bg-amber-500/15 text-amber-300'
          : 'border-rose-500/30 bg-rose-500/15 text-rose-300'}"
    >
      System: {data.overallHealth}
    </span>
  </header>

  {#if data.overview}
    <section class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <a
        href="/admin/moderation"
        class="rounded-xl border border-border bg-surface-elevated p-4 transition-colors hover:border-primary/50"
      >
        <p class="text-xs text-muted">Open Moderation Reports</p>
        <p class="mt-1 text-2xl font-bold text-amber-400">{data.overview.openReportsCount}</p>
        <p class="mt-1 text-[11px] text-rose-300">{data.overview.urgentReportsCount} urgent priority</p>
      </a>

      <a
        href="/admin/ops/transcoding"
        class="rounded-xl border border-border bg-surface-elevated p-4 transition-colors hover:border-primary/50"
      >
        <p class="text-xs text-muted">Failed Transcode Jobs</p>
        <p class="mt-1 text-2xl font-bold text-rose-400">{data.overview.failedTranscodeJobsCount}</p>
        <p class="mt-1 text-[11px] text-muted">{data.overview.queuedTranscodeJobsCount} currently queued</p>
      </a>

      <a
        href="/admin/users"
        class="rounded-xl border border-border bg-surface-elevated p-4 transition-colors hover:border-primary/50"
      >
        <p class="text-xs text-muted">Issued User Strikes</p>
        <p class="mt-1 text-2xl font-bold text-foreground">{data.overview.activeStrikesCount}</p>
        <p class="mt-1 text-[11px] text-muted">3+ pts suspend · 5+ pts ban</p>
      </a>

      <a
        href="/admin/rbac/roles"
        class="rounded-xl border border-border bg-surface-elevated p-4 transition-colors hover:border-primary/50"
      >
        <p class="text-xs text-muted">Dynamic RBAC Footprint</p>
        <p class="mt-1 text-2xl font-bold text-primary">
          {data.overview.totalRolesCount} roles · {data.overview.totalMenusCount} menus
        </p>
        <p class="mt-1 text-[11px] text-muted">{data.overview.totalStaffCount} staff accounts</p>
      </a>
    </section>
  {:else}
    <div class="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
      Live overview metrics unavailable — ensure <code class="font-mono">admin-rbac-service</code> (:3002) and <code class="font-mono">gateway-service</code> (:3000) are running.
    </div>
  {/if}

  <section class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {#each data.services as svc (svc.name)}
      <div class="rounded-xl border border-border bg-surface-elevated p-4">
        <div class="flex items-center justify-between gap-2">
          <h2 class="truncate text-sm font-semibold text-foreground">{svc.name}</h2>
          <div class="flex items-center gap-1.5">
            {#if svc.port}
              <span class="font-mono text-[11px] text-muted">:{svc.port}</span>
            {/if}
            <span class="rounded-full border px-2 py-0.5 text-[10px] font-semibold {healthBadgeClasses(svc.health)}">
              {svc.health}
            </span>
          </div>
        </div>
        <p class="mt-1.5 text-xs text-muted">{svc.role}</p>
      </div>
    {/each}
  </section>

  {#if data.overview && data.overview.recentAuditLogs.length > 0}
    <section class="rounded-xl border border-border bg-surface-elevated">
      <div class="flex items-center justify-between border-b border-border px-5 py-3">
        <h2 class="text-sm font-semibold text-foreground">Recent Admin Audit Activity</h2>
        <a href="/admin/audit-logs" class="text-xs font-medium text-primary hover:underline">
          View all logs →
        </a>
      </div>
      <div class="divide-y divide-border/60">
        {#each data.overview.recentAuditLogs as log (log.id)}
          <div class="flex items-center justify-between gap-4 px-5 py-2.5 text-xs">
            <div class="min-w-0">
              <span class="font-mono font-semibold text-primary">{log.action}</span>
              <span class="ml-2 text-muted">{log.adminEmail ?? 'system'}</span>
              {#if log.targetType}
                <span class="ml-2 text-muted/80">[{log.targetType}:{log.targetId?.slice(0, 8)}]</span>
              {/if}
            </div>
            <span class="shrink-0 text-[11px] text-muted">
              {new Date(log.createdAt).toLocaleString()}
            </span>
          </div>
        {/each}
      </div>
    </section>
  {/if}
</div>
