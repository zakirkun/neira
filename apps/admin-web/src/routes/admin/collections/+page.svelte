<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, Compass, Plus, Trash2 } from '@lucide/svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let editingCollectionId = $state<string | null>(null);
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="space-y-1">
    <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
      <Compass class="h-3.5 w-3.5" />
      <span>Editorial Storytelling</span>
    </div>
    <h1 class="text-2xl font-bold tracking-tight text-foreground">Curated Story Collections</h1>
    <p class="text-sm text-muted">
      Build themed "Neira Trails" playlists (e.g., Spice Route Heritage, Sunrise Over Gunung Api) displayed on the mobile Places tab.
    </p>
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

  {#if data.canWrite}
    <section class="rounded-xl border border-border bg-surface-elevated p-5">
      <div class="mb-3 flex items-center gap-2">
        <Plus class="h-4 w-4 text-primary" />
        <h2 class="text-sm font-semibold text-foreground">New Story Collection</h2>
      </div>
      <form method="POST" action="?/createCollection" use:enhance class="grid gap-3 md:grid-cols-3">
        <input
          name="title"
          required
          placeholder="Spice Route Heritage Trail"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <input
          name="subtitle"
          placeholder="Nutmeg groves, colonial forts & Maluku ocean stories"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <select
          name="placeId"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        >
          <option value="">Link to Place (optional)</option>
          {#each data.places as place (place.id)}
            <option value={place.id}>{place.name}</option>
          {/each}
        </select>
        <input
          name="regionTag"
          value="Banda Neira"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <input
          name="coverUrl"
          type="url"
          placeholder="Cover image URL (optional)"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <div class="flex items-center justify-between gap-3 text-xs">
          <input
            name="sortOrder"
            type="number"
            min="0"
            max="9999"
            value="10"
            class="w-20 rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-foreground"
          />
          <label class="inline-flex items-center gap-1.5">
            <input type="checkbox" name="isFeatured" checked class="accent-primary" />
            <span>Published</span>
          </label>
          <button
            type="submit"
            class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            Create Collection
          </button>
        </div>
      </form>
    </section>
  {/if}

  {#if data.collections.length === 0}
    <div class="rounded-xl border border-dashed border-border bg-surface-elevated/60 p-10 text-center">
      <p class="text-sm font-medium text-foreground">No curated story collections yet</p>
      <p class="mt-1 text-xs text-muted">Create a themed Neira Trail above to feature videos on the mobile Places tab.</p>
    </div>
  {:else}
  <section class="space-y-4">
    {#each data.collections as col (col.id)}
      <article class="rounded-xl border border-border bg-surface-elevated p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <h3 class="text-sm font-semibold text-foreground">{col.title}</h3>
              <span class="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                {col.itemsCount} videos
              </span>
              {#if col.isFeatured}
                <span class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Published
                </span>
              {/if}
            </div>
            <p class="mt-1 text-xs text-muted">{col.subtitle ?? col.slug}</p>
          </div>

          {#if data.canWrite}
            <div class="flex items-center gap-2">
              <button
                type="button"
                onclick={() => (editingCollectionId = editingCollectionId === col.id ? null : col.id)}
                class="rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-muted hover:border-primary hover:text-foreground"
              >
                {editingCollectionId === col.id ? 'Close' : 'Edit'}
              </button>
              <form
                method="POST"
                action="?/deleteCollection"
                use:enhance
                onsubmit={(e) => {
                  if (!confirm(`Delete curated collection "${col.title}"?`)) e.preventDefault();
                }}
              >
                <input type="hidden" name="collectionId" value={col.id} />
                <button type="submit" class="p-1 text-muted hover:text-rose-400" title="Delete collection">
                  <Trash2 class="h-4 w-4" />
                </button>
              </form>
            </div>
          {/if}
        </div>

        {#if data.canWrite && editingCollectionId === col.id}
          <form
            method="POST"
            action="?/updateCollection"
            use:enhance={() => {
              return async ({ result, update }) => {
                if (result.type === 'success') editingCollectionId = null;
                await update();
              };
            }}
            class="mt-3 grid gap-2.5 border-t border-border pt-3 md:grid-cols-3"
          >
            <input type="hidden" name="collectionId" value={col.id} />
            <input
              name="title"
              required
              value={col.title}
              class="rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
            />
            <input
              name="subtitle"
              value={col.subtitle ?? ''}
              placeholder="Subtitle"
              class="rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
            />
            <select
              name="placeId"
              class="rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
            >
              <option value="" selected={!col.placeId}>Link to Place (optional)</option>
              {#each data.places as place (place.id)}
                <option value={place.id} selected={col.placeId === place.id}>{place.name}</option>
              {/each}
            </select>
            <input
              name="regionTag"
              value={col.description ?? 'Banda Neira'}
              placeholder="Region Tag"
              class="rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
            />
            <input
              name="coverUrl"
              type="url"
              value={col.coverUrl ?? ''}
              placeholder="Cover URL (optional)"
              class="rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
            />
            <div class="flex items-center justify-between gap-2 text-xs">
              <input
                name="sortOrder"
                type="number"
                min="0"
                max="9999"
                value={col.sortOrder}
                class="w-20 rounded border border-border bg-surface px-2 py-1.5 text-xs text-foreground"
              />
              <label class="inline-flex items-center gap-1">
                <input type="checkbox" name="isFeatured" checked={col.isFeatured} class="accent-primary" />
                <span>Published</span>
              </label>
              <button
                type="submit"
                class="rounded bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
              >
                Save
              </button>
            </div>
          </form>
        {/if}

        {#if data.canWrite}
          <form method="POST" action="?/addVideo" use:enhance class="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <input type="hidden" name="collectionId" value={col.id} />
            <input
              name="videoId"
              required
              placeholder="Video UUID to append to collection"
              class="min-w-64 flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 font-mono text-xs text-foreground"
            />
            <input
              name="sortOrder"
              type="number"
              min="0"
              max="9999"
              value={col.itemsCount + 1}
              class="w-20 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
            />
            <button
              type="submit"
              class="rounded-lg border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/25"
            >
              Attach Video
            </button>
          </form>
        {/if}
      </article>
    {/each}
  </section>
  {/if}
</div>
