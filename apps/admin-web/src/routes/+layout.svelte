<script lang="ts">
  import '../app.css';
  import Sidebar from '$lib/components/Sidebar.svelte';
  import type { Snippet } from 'svelte';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: Snippet } = $props();
</script>

<div class="flex min-h-screen bg-surface text-foreground">
  {#if data.access}
    <Sidebar
      menuTree={data.access.menuTree}
      adminName={data.access.admin.fullName}
      roles={data.access.roles}
    />
  {/if}
  <main class="flex-1 overflow-y-auto p-6">
    {@render children()}
  </main>
</div>
