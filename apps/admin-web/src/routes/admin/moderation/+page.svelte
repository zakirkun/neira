<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, ShieldAlert } from '@lucide/svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  function priorityClasses(priority: string): string {
    switch (priority) {
      case 'URGENT':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
      case 'HIGH':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      case 'MEDIUM':
        return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
      default:
        return 'bg-slate-500/20 text-slate-300 border-slate-500/40';
    }
  }
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="flex flex-wrap items-start justify-between gap-4">
    <div class="space-y-1">
      <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
        <ShieldAlert class="h-3.5 w-3.5" />
        <span>Trust & Safety Triage</span>
      </div>
      <h1 class="text-2xl font-bold tracking-tight text-foreground">Moderation Queue</h1>
      <p class="text-sm text-muted">
        Prioritized reports sorted URGENT → LOW. Video previews stream strictly via the rate-limited Gateway Media Proxy.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2 text-xs">
      {#each ['OPEN', 'RESOLVED', 'DISMISSED', 'ALL'] as st (st)}
        <a
          href="/admin/moderation?status={st}&priority={data.priority}"
          class="rounded-lg border px-3 py-1.5 font-medium transition-colors {data.status === st
            ? 'border-primary bg-primary/15 text-primary'
            : 'border-border bg-surface-elevated text-muted hover:text-foreground'}"
        >
          {st}
        </a>
      {/each}
    </div>
  </header>

  {#if data.serviceError}
    <div class="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
      {data.serviceError}
    </div>
  {/if}

  {#if form?.error}
    <div class="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
      {form.error}
    </div>
  {:else if form?.success && form?.message}
    <div class="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
      <CheckCircle2 class="h-4 w-4 text-emerald-400" />
      <span>{form.message}</span>
    </div>
  {/if}

  {#if data.reports.length === 0}
    <div class="rounded-xl border border-dashed border-border bg-surface-elevated/60 p-10 text-center">
      <p class="text-sm font-medium text-foreground">Moderation queue is clear</p>
      <p class="mt-1 text-xs text-muted">No {data.status.toLowerCase()} reports match the current filter.</p>
    </div>
  {:else}
    <div class="space-y-4">
      {#each data.reports as report (report.id)}
        <article class="grid gap-4 rounded-xl border border-border bg-surface-elevated p-5 lg:grid-cols-3">
          <div class="space-y-2 lg:col-span-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {priorityClasses(report.priority)}">
                {report.priority}
              </span>
              <span class="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-foreground">
                {report.targetType}
              </span>
              <span class="rounded bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                {report.reasonCode}
              </span>
              <span class="text-[11px] text-muted">{new Date(report.createdAt).toLocaleString()}</span>
            </div>

            <p class="font-mono text-xs text-muted">Target ID: {report.targetId}</p>
            {#if report.details}
              <p class="text-sm text-foreground">{report.details}</p>
            {/if}

            {#if data.canResolve && report.status === 'OPEN'}
              <form method="POST" action="?/resolve" use:enhance class="mt-3 space-y-2.5 border-t border-border pt-3">
                <input type="hidden" name="reportId" value={report.id} />
                <div class="grid gap-2 sm:grid-cols-3">
                  <select
                    name="actionType"
                    class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
                  >
                    <option value="DISMISS">Dismiss (No Violation)</option>
                    <option value="SHADOW_RESTRICT">Shadow-Restrict Video</option>
                    <option value="REMOVE_VIDEO">Remove Video + Strike</option>
                    <option value="STRIKE_USER">Issue User Strike</option>
                    <option value="SUSPEND_USER">Suspend Account</option>
                    <option value="BAN_USER">Permanent Ban</option>
                    <option value="MUTE_SOUND">Mute Audio Track</option>
                  </select>
                  <input
                    name="reason"
                    required
                    placeholder="Moderation rationale (logged to Audit)"
                    class="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-foreground sm:col-span-2"
                  />
                </div>
                <button
                  type="submit"
                  class="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                >
                  Apply Moderation Action & Emit Event
                </button>
              </form>
            {/if}
          </div>

          <div class="flex flex-col justify-center rounded-lg border border-border bg-surface p-3">
            {#if report.playbackPreviewUrl}
              <p class="mb-2 text-[11px] font-medium text-muted">Gateway HLS Video Preview</p>
              <!-- svelte-ignore a11y_media_has_caption -->
              <video
                src={report.playbackPreviewUrl}
                controls
                playsinline
                preload="metadata"
                class="aspect-[9/16] max-h-56 w-full rounded bg-black object-contain"
              ></video>
            {:else}
              <p class="text-center text-xs text-muted">Non-video report ({report.targetType})</p>
            {/if}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
