<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, Clapperboard } from '@lucide/svelte';
  import HlsVideoPlayer from '$lib/components/HlsVideoPlayer.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let previewVideoId = $state<string | null>(null);
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="flex flex-wrap items-end justify-between gap-4">
    <div class="space-y-1">
      <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
        <Clapperboard class="h-3.5 w-3.5" />
        <span>Content Catalog</span>
      </div>
      <h1 class="text-2xl font-bold tracking-tight text-foreground">Videos & Sounds Manager</h1>
    </div>

    <form method="GET" class="flex flex-wrap items-center gap-2">
      <input
        name="q"
        value={data.q}
        placeholder="Search video caption or sound..."
        class="w-60 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs text-foreground"
      />
      <select
        name="status"
        value={data.status}
        class="rounded-lg border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-foreground"
      >
        <option value="ALL">All Statuses</option>
        <option value="PUBLISHED">PUBLISHED</option>
        <option value="PROCESSING">PROCESSING</option>
        <option value="SHADOW_RESTRICTED">SHADOW_RESTRICTED</option>
        <option value="REMOVED">REMOVED</option>
      </select>
      <button
        type="submit"
        class="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground"
      >
        Filter
      </button>
    </form>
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
    <div class="border-b border-border px-5 py-3">
      <h2 class="text-sm font-semibold text-foreground">Published & Moderated Videos ({data.videos.length})</h2>
    </div>
    {#if data.videos.length === 0}
      <p class="px-5 py-8 text-center text-xs text-muted">No videos match the current search and status filter.</p>
    {:else}
    <div class="overflow-x-auto">
      <table class="w-full text-left text-xs">
        <thead class="border-b border-border bg-surface/50 text-[11px] text-muted uppercase">
          <tr>
            <th class="px-4 py-2.5">Caption & Author</th>
            <th class="px-4 py-2.5">Metrics</th>
            <th class="px-4 py-2.5">Status</th>
            <th class="px-4 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border/60">
          {#each data.videos as video (video.id)}
            <tr>
              <td class="max-w-md px-4 py-2.5">
                <div class="truncate font-medium text-foreground">{video.caption ?? '(No caption)'}</div>
                <div class="font-mono text-[11px] text-muted">@{video.authorUsername} · {video.id.slice(0, 8)}</div>
              </td>
              <td class="px-4 py-2.5 text-muted">{video.viewsCount} views · {video.likesCount} likes</td>
              <td class="px-4 py-2.5">
                <span class="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-foreground">
                  {video.status} / {video.visibility}
                </span>
              </td>
              <td class="px-4 py-2.5">
                <div class="flex flex-wrap gap-1.5">
                  {#if video.hlsMasterUrl}
                    <button
                      type="button"
                      onclick={() => (previewVideoId = previewVideoId === video.id ? null : video.id)}
                      class="rounded border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] text-primary"
                    >
                      {previewVideoId === video.id ? 'Hide' : 'Preview'}
                    </button>
                  {/if}
                  {#if data.canShadow}
                    <form method="POST" action="?/moderateVideo" use:enhance>
                      <input type="hidden" name="videoId" value={video.id} />
                      <input type="hidden" name="action" value="SHADOW_RESTRICT" />
                      <button
                        type="submit"
                        class="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300"
                      >
                        Shadow
                      </button>
                    </form>
                  {/if}
                  {#if data.canRemove}
                    <form
                      method="POST"
                      action="?/moderateVideo"
                      use:enhance
                      onsubmit={(e) => {
                        if (!confirm(`Remove video ${video.id.slice(0, 8)} by @${video.authorUsername}?`)) e.preventDefault();
                      }}
                    >
                      <input type="hidden" name="videoId" value={video.id} />
                      <input type="hidden" name="action" value="REMOVE" />
                      <button
                        type="submit"
                        class="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300"
                      >
                        Remove
                      </button>
                    </form>
                  {/if}
                  {#if data.canRemove && video.status !== 'PUBLISHED'}
                    <form method="POST" action="?/moderateVideo" use:enhance>
                      <input type="hidden" name="videoId" value={video.id} />
                      <input type="hidden" name="action" value="RESTORE" />
                      <button
                        type="submit"
                        class="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300"
                      >
                        Restore
                      </button>
                    </form>
                  {/if}
                </div>
              </td>
            </tr>
            {#if previewVideoId === video.id && video.hlsMasterUrl}
              <tr class="bg-surface/60">
                <td colspan="4" class="px-4 py-3">
                  <div class="max-w-xs">
                    <HlsVideoPlayer
                      src={video.hlsMasterUrl}
                      poster={video.posterUrl}
                      className="aspect-[9/16] max-h-64 w-full rounded bg-black object-contain"
                    />
                  </div>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
    {/if}
  </section>

  <section class="rounded-xl border border-border bg-surface-elevated">
    <div class="border-b border-border px-5 py-3">
      <h2 class="text-sm font-semibold text-foreground">Sounds Library & Copyright Mute ({data.sounds.length})</h2>
    </div>
    {#if data.sounds.length === 0}
      <p class="px-5 py-8 text-center text-xs text-muted">No sounds found in the audio catalog.</p>
    {:else}
    <div class="overflow-x-auto">
      <table class="w-full text-left text-xs">
        <thead class="border-b border-border bg-surface/50 text-[11px] text-muted uppercase">
          <tr>
            <th class="px-4 py-2.5">Title & Artist</th>
            <th class="px-4 py-2.5">Usage</th>
            <th class="px-4 py-2.5">Audio Status</th>
            <th class="px-4 py-2.5">Action</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border/60">
          {#each data.sounds as sound (sound.id)}
            <tr>
              <td class="px-4 py-2.5">
                <div class="font-medium text-foreground">{sound.title}</div>
                <div class="text-[11px] text-muted">{sound.artistName ?? 'Original Sound'}</div>
              </td>
              <td class="px-4 py-2.5 text-muted">{sound.usageCount} clips</td>
              <td class="px-4 py-2.5">
                <span
                  class="rounded-full px-2 py-0.5 text-[10px] font-semibold {sound.isMuted
                    ? 'bg-rose-500/15 text-rose-300'
                    : 'bg-emerald-500/15 text-emerald-300'}"
                >
                  {sound.isMuted ? 'MUTED' : 'ACTIVE'}
                </span>
              </td>
              <td class="px-4 py-2.5">
                {#if data.canMuteSound}
                  <form method="POST" action="?/toggleSoundMute" use:enhance>
                    <input type="hidden" name="soundId" value={sound.id} />
                    <input type="hidden" name="muted" value={String(!sound.isMuted)} />
                    <button
                      type="submit"
                      class="rounded border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary"
                    >
                      {sound.isMuted ? 'Unmute Sound' : 'Mute Sound'}
                    </button>
                  </form>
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
