<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, ShieldAlert } from '@lucide/svelte';
  import HlsVideoPlayer from '$lib/components/HlsVideoPlayer.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  function confirmSevereAction(event: SubmitEvent) {
    const formEl = event.currentTarget as HTMLFormElement;
    const actionSelect = formEl.elements.namedItem('actionType') as HTMLSelectElement | null;
    const val = actionSelect?.value ?? '';
    if (val === 'BAN_USER' || val === 'REMOVE_VIDEO' || val === 'SUSPEND_USER') {
      if (!confirm(`Confirm severe moderation action "${val}"? This emits live enforcement events.`)) {
        event.preventDefault();
      }
    }
  }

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

    <div class="flex flex-col items-end gap-2">
      <div class="flex flex-wrap items-center gap-1.5 text-xs">
        {#each ['OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED', 'ALL'] as st (st)}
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
      <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span class="text-muted">Priority:</span>
        {#each ['ALL', 'URGENT', 'HIGH', 'MEDIUM', 'LOW'] as prio (prio)}
          <a
            href="/admin/moderation?status={data.status}&priority={prio}"
            class="rounded border px-2 py-0.5 font-medium transition-colors {data.priority === prio
              ? 'border-primary bg-primary/15 text-primary'
              : 'border-border bg-surface-elevated text-muted hover:text-foreground'}"
          >
            {prio}
          </a>
        {/each}
      </div>
    </div>
  </header>

  {#if data.canResolve}
    <details class="rounded-xl border border-border bg-surface-elevated p-4">
      <summary class="cursor-pointer text-xs font-semibold text-primary">
        + Apply Direct Moderation Action (Without Report)
      </summary>
      <form
        method="POST"
        action="?/directAction"
        use:enhance
        onsubmit={confirmSevereAction}
        class="mt-3 grid gap-2.5 md:grid-cols-6"
      >
        <select
          name="targetType"
          class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
        >
          <option value="VIDEO">VIDEO</option>
          <option value="USER">USER</option>
          <option value="COMMENT">COMMENT</option>
          <option value="SOUND">SOUND</option>
          <option value="DM_MESSAGE">DM_MESSAGE</option>
        </select>
        <input
          name="targetId"
          required
          placeholder="Target UUID"
          class="rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-foreground md:col-span-2"
        />
        <select
          name="actionType"
          class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
        >
          <option value="SHADOW_RESTRICT">Shadow-Restrict</option>
          <option value="REMOVE_VIDEO">Remove Video</option>
          <option value="STRIKE_USER">Strike User</option>
          <option value="SUSPEND_USER">Suspend User</option>
          <option value="BAN_USER">Permanent Ban</option>
          <option value="MUTE_SOUND">Mute Sound</option>
        </select>
        <input
          name="severityPoints"
          type="number"
          min="1"
          max="5"
          value="1"
          title="Strike points (1-5)"
          class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
        />
        <input
          name="suspendDurationHours"
          type="number"
          min="1"
          max="8760"
          placeholder="Suspend hrs"
          class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
        />
        <input
          name="reason"
          required
          placeholder="Moderation rationale (logged to Audit)"
          class="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-foreground md:col-span-4"
        />
        <button
          type="submit"
          class="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 md:col-span-2"
        >
          Execute Direct Action
        </button>
      </form>
    </details>
  {/if}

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

            {#if data.canResolve && (report.status === 'OPEN' || report.status === 'IN_REVIEW')}
              <form
                method="POST"
                action="?/resolve"
                use:enhance
                onsubmit={confirmSevereAction}
                class="mt-3 space-y-2.5 border-t border-border pt-3"
              >
                <input type="hidden" name="reportId" value={report.id} />
                <div class="grid gap-2 sm:grid-cols-6">
                  <select
                    name="actionType"
                    class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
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
                    name="severityPoints"
                    type="number"
                    min="1"
                    max="5"
                    value="1"
                    title="Severity strike points (1-5)"
                    class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
                  />
                  <input
                    name="suspendDurationHours"
                    type="number"
                    min="1"
                    max="8760"
                    placeholder="Suspend hrs"
                    class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
                  />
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
              <HlsVideoPlayer src={report.playbackPreviewUrl} />
            {:else}
              <p class="text-center text-xs text-muted">Non-video report ({report.targetType})</p>
            {/if}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
