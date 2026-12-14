<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<div class="mx-auto max-w-5xl space-y-6">
  <header class="space-y-1">
    <p class="text-xs font-semibold tracking-wider text-primary uppercase">{data.phase}</p>
    <h1 class="text-2xl font-bold tracking-tight">Neira Operations Dashboard</h1>
    <p class="text-sm text-muted">
      Dynamic RBAC roles, hierarchical Lucide menus, and server-side route guards are wired and ready for Phase 4 screens.
    </p>
  </header>

  <section class="grid gap-4 sm:grid-cols-2">
    {#each data.services as svc (svc.name)}
      <div class="rounded-xl border border-border bg-surface-elevated p-4">
        <div class="flex items-center justify-between">
          <h2 class="font-semibold text-foreground">{svc.name}</h2>
          <span class="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-medium text-primary">
            {svc.port ? `:${svc.port}` : 'RabbitMQ Worker'}
          </span>
        </div>
        <p class="mt-1.5 text-sm text-muted">{svc.role}</p>
      </div>
    {/each}
  </section>
</div>
