<script lang="ts">
  import { enhance } from '$app/forms';
  import { CheckCircle2, Users } from '@lucide/svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <header class="flex flex-wrap items-end justify-between gap-4">
    <div class="space-y-1">
      <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
        <Users class="h-3.5 w-3.5" />
        <span>Account Governance</span>
      </div>
      <h1 class="text-2xl font-bold tracking-tight text-foreground">Users & Strikes</h1>
    </div>

    <form method="GET" class="flex items-center gap-2">
      <input
        name="q"
        value={data.q}
        placeholder="Search username, email, phone..."
        class="w-64 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
      />
      <button
        type="submit"
        class="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground"
      >
        Search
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
      <h2 class="text-sm font-semibold text-foreground">Creator Accounts ({data.users.length})</h2>
    </div>
    {#if data.users.length === 0}
      <p class="px-5 py-8 text-center text-xs text-muted">No creator accounts match your search.</p>
    {:else}
    <div class="overflow-x-auto">
      <table class="w-full text-left text-xs">
        <thead class="border-b border-border bg-surface/50 text-[11px] text-muted uppercase">
          <tr>
            <th class="px-4 py-2.5">Account</th>
            <th class="px-4 py-2.5">Phone / Email</th>
            <th class="px-4 py-2.5">Reach</th>
            <th class="px-4 py-2.5">Status</th>
            <th class="px-4 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border/60">
          {#each data.users as u (u.id)}
            <tr>
              <td class="px-4 py-2.5">
                <div class="font-semibold text-foreground">{u.displayName}</div>
                <div class="font-mono text-[11px] text-muted">@{u.username}</div>
              </td>
              <td class="px-4 py-2.5 font-mono text-[11px] text-muted">
                <div>{u.phone ?? '—'}</div>
                <div>{u.email ?? ''}</div>
              </td>
              <td class="px-4 py-2.5 text-muted">
                {u.followersCount} followers · {u.likesReceivedCount} likes
              </td>
              <td class="px-4 py-2.5">
                <span
                  class="rounded-full px-2 py-0.5 text-[10px] font-semibold {u.status === 'ACTIVE'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'}"
                >
                  {u.status}
                </span>
              </td>
              <td class="px-4 py-2.5">
                <div class="flex flex-wrap items-center gap-1.5">
                  {#if data.canBan}
                    {#if u.status === 'ACTIVE'}
                      <form
                        method="POST"
                        action="?/setStatus"
                        use:enhance
                        onsubmit={(e) => {
                          if (!confirm(`Suspend @${u.username} and revoke active sessions?`)) e.preventDefault();
                        }}
                      >
                        <input type="hidden" name="userId" value={u.id} />
                        <input type="hidden" name="status" value="SUSPENDED" />
                        <button
                          type="submit"
                          class="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300"
                        >
                          Suspend
                        </button>
                      </form>
                      <form
                        method="POST"
                        action="?/setStatus"
                        use:enhance
                        onsubmit={(e) => {
                          if (!confirm(`Permanently ban @${u.username}?`)) e.preventDefault();
                        }}
                      >
                        <input type="hidden" name="userId" value={u.id} />
                        <input type="hidden" name="status" value="BANNED" />
                        <button
                          type="submit"
                          class="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300"
                        >
                          Ban
                        </button>
                      </form>
                    {:else}
                      <form method="POST" action="?/setStatus" use:enhance>
                        <input type="hidden" name="userId" value={u.id} />
                        <input type="hidden" name="status" value="ACTIVE" />
                        <button
                          type="submit"
                          class="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300"
                        >
                          Restore Active
                        </button>
                      </form>
                    {/if}
                  {/if}
                  {#if data.canStrike}
                    <details>
                      <summary class="cursor-pointer list-none rounded border border-border bg-surface px-2 py-1 text-[11px] text-muted hover:text-foreground">
                        + Strike
                      </summary>
                      <form method="POST" action="?/issueStrike" use:enhance class="mt-1.5 flex flex-wrap items-center gap-1">
                        <input type="hidden" name="userId" value={u.id} />
                        <input
                          name="severityPoints"
                          type="number"
                          min="1"
                          max="5"
                          value="1"
                          class="w-12 rounded border border-border bg-surface px-1.5 py-1 text-[11px] text-foreground"
                        />
                        <input
                          name="reason"
                          required
                          placeholder="Reason..."
                          class="w-36 rounded border border-border bg-surface px-2 py-1 text-[11px] text-foreground"
                        />
                        <button
                          type="submit"
                          class="rounded bg-rose-500/20 px-2 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30"
                        >
                          Issue
                        </button>
                      </form>
                    </details>
                  {/if}
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {/if}
  </section>

  <section class="rounded-xl border border-border bg-surface-elevated">
    <div class="border-b border-border px-5 py-3">
      <h2 class="text-sm font-semibold text-foreground">Strike Ledger ({data.strikes.length})</h2>
    </div>
    {#if data.strikes.length === 0}
      <p class="px-5 py-6 text-center text-xs text-muted">No user strikes recorded.</p>
    {:else}
      <div class="divide-y divide-border/60">
        {#each data.strikes as s (s.id)}
          <div class="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs">
            <div>
              <span class="font-mono text-foreground">{s.userId}</span>
              <span class="ml-2 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                +{s.severityPoints} pts
              </span>
              <span class="ml-2 text-muted">{s.reason}</span>
            </div>
            <span class="text-[11px] text-muted">{new Date(s.createdAt).toLocaleString()}</span>
          </div>
        {/each}
      </div>
    {/if}
  </section>
</div>
