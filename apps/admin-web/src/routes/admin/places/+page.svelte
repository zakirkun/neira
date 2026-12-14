<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, MapPin, Plus, Trash2 } from '@lucide/svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="space-y-1">
    <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
      <MapPin class="h-3.5 w-3.5" />
      <span>Geo-Cultural Curation</span>
    </div>
    <h1 class="text-2xl font-bold tracking-tight text-foreground">Banda Neira Places</h1>
    <p class="text-sm text-muted">
      Curate PostGIS verified landmarks, islands, beaches, and spice-route sites featured across the mobile Places tab.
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
        <h2 class="text-sm font-semibold text-foreground">Add Verified Place</h2>
      </div>
      <form method="POST" action="?/createPlace" use:enhance class="grid gap-3 md:grid-cols-4">
        <input
          name="name"
          required
          placeholder="Benteng Belgica"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <input
          name="region"
          value="Banda Neira, Maluku"
          required
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        />
        <select
          name="category"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
        >
          <option value="LANDMARK">LANDMARK</option>
          <option value="ISLAND">ISLAND</option>
          <option value="BEACH">BEACH</option>
          <option value="VOLCANO">VOLCANO</option>
          <option value="CULINARY">CULINARY</option>
        </select>
        <div class="flex gap-2">
          <input
            name="latitude"
            type="number"
            step="any"
            required
            placeholder="-4.525"
            class="w-1/2 rounded-lg border border-border bg-surface px-2.5 py-2 font-mono text-xs text-foreground"
          />
          <input
            name="longitude"
            type="number"
            step="any"
            required
            placeholder="129.901"
            class="w-1/2 rounded-lg border border-border bg-surface px-2.5 py-2 font-mono text-xs text-foreground"
          />
        </div>
        <input
          name="description"
          placeholder="Historic 17th-century hilltop fort overlooking Gunung Api Banda..."
          class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground md:col-span-2"
        />
        <div class="flex items-center gap-4 text-xs">
          <label class="inline-flex items-center gap-1.5">
            <input type="checkbox" name="isVerified" checked class="accent-primary" />
            <span>Verified</span>
          </label>
          <label class="inline-flex items-center gap-1.5">
            <input type="checkbox" name="isFeatured" checked class="accent-primary" />
            <span>Featured</span>
          </label>
        </div>
        <button
          type="submit"
          class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          Create Place
        </button>
      </form>
    </section>
  {/if}

  <section class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
    {#each data.places as place (place.id)}
      <article class="rounded-xl border border-border bg-surface-elevated p-4 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="text-sm font-semibold text-foreground">{place.name}</h3>
            <p class="text-xs text-muted">{place.region} · {place.category}</p>
          </div>
          {#if place.isFeatured}
            <span class="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
              Featured
            </span>
          {/if}
        </div>
        <p class="font-mono text-[11px] text-muted">
          {place.latitude.toFixed(4)}, {place.longitude.toFixed(4)} · {place.videosCount} videos
        </p>
        {#if place.description}
          <p class="line-clamp-2 text-xs text-muted">{place.description}</p>
        {/if}
        {#if data.canWrite}
          <div class="flex items-center justify-between border-t border-border pt-2.5">
            <form method="POST" action="?/toggleFeatured" use:enhance>
              <input type="hidden" name="placeId" value={place.id} />
              <input type="hidden" name="isFeatured" value={String(!place.isFeatured)} />
              <button
                type="submit"
                class="rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-foreground hover:border-primary"
              >
                {place.isFeatured ? 'Unfeature' : 'Mark Featured'}
              </button>
            </form>
            <form method="POST" action="?/deletePlace" use:enhance>
              <input type="hidden" name="placeId" value={place.id} />
              <button type="submit" class="p-1 text-muted hover:text-rose-400" title="Delete place">
                <Trash2 class="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        {/if}
      </article>
    {/each}
  </section>
</div>
