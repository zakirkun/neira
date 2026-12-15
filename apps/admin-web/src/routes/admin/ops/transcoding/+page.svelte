<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, Cpu, RefreshCw } from '@lucide/svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="flex flex-wrap items-start justify-between gap-4">
    <div class="space-y-1">
      <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
        <Cpu class="h-3.5 w-3.5" />
        <span>FFmpeg CMAF/fMP4 Pipeline</span>
      </div>
      <h1 class="text-2xl font-bold tracking-tight text-foreground">Transcode Jobs Monitor</h1>
      <p class="text-sm text-muted">
        Track 4-rung ABR HLS transcoding jobs and manually re-queue failed clips to RabbitMQ.
      </p>
    </div>

    <div class="flex flex-wrap gap-1.5 text-xs">
      {#each ['ALL', 'FAILED', 'QUEUED', 'PROCESSING', 'COMPLETED'] as st (st)}
        <a
          href="/admin/ops/transcoding?status={st}"
          class="rounded-lg border px-3 py-1.5 font-medium {data.status === st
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

  <section class="rounded-xl border border-border bg-surface-elevated">
    {#if data.jobs.length === 0}
      <div class="p-10 text-center">
        <p class="text-sm font-medium text-foreground">No transcode jobs found</p>
        <p class="mt-1 text-xs text-muted">No {data.status.toLowerCase()} jobs match the current status filter.</p>
      </div>
    {:else}
    <div class="overflow-x-auto">
      <table class="w-full text-left text-xs">
        <thead class="border-b border-border bg-surface/50 text-[11px] text-muted uppercase">
          <tr>
            <th class="px-4 py-2.5">Video ID & Raw Object</th>
            <th class="px-4 py-2.5">Status</th>
            <th class="px-4 py-2.5">Attempts</th>
            <th class="px-4 py-2.5">Duration / Error</th>
            <th class="px-4 py-2.5">Action</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border/60">
          {#each data.jobs as job (job.id)}
            {@const canRetryJob = job.status === 'FAILED' || job.status === 'QUEUED'}
            <tr>
              <td class="px-4 py-2.5">
                <div class="font-mono text-foreground">{job.videoId}</div>
                <div class="max-w-xs truncate font-mono text-[10px] text-muted">{job.rawObjectKey}</div>
              </td>
              <td class="px-4 py-2.5">
                <span
                  class="rounded-full px-2 py-0.5 text-[10px] font-semibold {job.status === 'COMPLETED'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : job.status === 'FAILED'
                      ? 'bg-rose-500/15 text-rose-300'
                      : 'bg-sky-500/15 text-sky-300'}"
                >
                  {job.status}
                </span>
              </td>
              <td class="px-4 py-2.5 font-mono text-muted">#{job.attemptCount}</td>
              <td class="max-w-sm px-4 py-2.5 text-muted">
                {#if job.errorMessage}
                  <span class="text-rose-300">{job.errorMessage}</span>
                {:else if job.durationMs}
                  <span>{(job.durationMs / 1000).toFixed(1)}s clip</span>
                {:else}
                  <span>—</span>
                {/if}
              </td>
              <td class="px-4 py-2.5">
                {#if data.canRetry}
                  {#if canRetryJob}
                    <form
                      method="POST"
                      action="?/retry"
                      use:enhance
                      onsubmit={(e) => {
                        if (!confirm(`Re-queue video ${job.videoId} for FFmpeg transcoding?`)) e.preventDefault();
                      }}
                    >
                      <input type="hidden" name="videoId" value={job.videoId} />
                      <button
                        type="submit"
                        class="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/15 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/25"
                      >
                        <RefreshCw class="h-3 w-3" />
                        <span>Retry</span>
                      </button>
                    </form>
                  {:else}
                    <span class="text-[11px] text-muted/70">
                      {job.status === 'COMPLETED' ? 'Done' : 'Running'}
                    </span>
                  {/if}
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
