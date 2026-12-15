<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import type { WhatsAppSessionStatus } from '@neira/contracts';
  import {
    AlertTriangle,
    CheckCircle2,
    LogOut,
    Plus,
    Power,
    PowerOff,
    QrCode,
    RefreshCw,
    Send,
    Smartphone,
    Trash2,
  } from '@lucide/svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let refreshing = $state(false);
  let autoPoll = $state(true);

  let connectedSessions = $derived(data.sessions.filter((s) => s.status === 'CONNECTED'));
  let pendingQrCount = $derived(
    data.sessions.filter((s) => s.status === 'QR_READY' || s.status === 'CONNECTING').length,
  );
  let totalMessagesSent = $derived(
    data.sessions.reduce((acc, s) => acc + s.messagesSentCount, 0),
  );

  $effect(() => {
    if (!autoPoll || pendingQrCount === 0) return;
    const timer = setInterval(() => {
      void invalidateAll();
    }, 4000);
    return () => clearInterval(timer);
  });

  async function manualRefresh() {
    refreshing = true;
    try {
      await invalidateAll();
    } finally {
      refreshing = false;
    }
  }

  function statusBadgeClasses(status: WhatsAppSessionStatus): string {
    switch (status) {
      case 'CONNECTED':
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
      case 'QR_READY':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      case 'CONNECTING':
        return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
      case 'LOGGED_OUT':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      default:
        return 'bg-slate-500/15 text-slate-300 border-slate-500/30';
    }
  }

  function formatTimestamp(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  }
</script>

<div class="mx-auto max-w-7xl space-y-6">
  <!-- Header -->
  <header class="flex flex-wrap items-start justify-between gap-4">
    <div class="space-y-1">
      <div class="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
        <Smartphone class="h-3.5 w-3.5" />
        <span>Baileys WhatsApp Gateway</span>
      </div>
      <h1 class="text-2xl font-bold tracking-tight text-foreground">WhatsApp API Management</h1>
      <p class="text-sm text-muted">
        Manage multi-session Baileys sockets, link OTP sender devices via QR code, test message delivery, and inspect audit logs.
      </p>
    </div>

    <div class="flex items-center gap-2.5">
      <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-xs text-muted">
        <input
          type="checkbox"
          bind:checked={autoPoll}
          class="h-3.5 w-3.5 rounded border-border accent-primary"
        />
        <span>Auto-poll QR (4s)</span>
      </label>

      <button
        type="button"
        onclick={manualRefresh}
        disabled={refreshing}
        class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-60"
      >
        <RefreshCw class="h-3.5 w-3.5 {refreshing ? 'animate-spin' : ''}" />
        <span>Refresh</span>
      </button>
    </div>
  </header>

  <!-- Service status & action alerts -->
  {#if !data.serviceOnline}
    <div class="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
      <AlertTriangle class="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
      <div class="space-y-1">
        <p class="font-semibold">WhatsApp Microservice Unreachable</p>
        <p class="text-xs text-amber-200/80">{data.serviceError}</p>
        <p class="text-xs text-amber-200/70">
          Start both the API Gateway and Baileys service locally with
          <code class="rounded bg-black/30 px-1.5 py-0.5 font-mono">pnpm dev:gateway</code> and
          <code class="rounded bg-black/30 px-1.5 py-0.5 font-mono">pnpm dev:whatsapp</code>.
        </p>
      </div>
    </div>
  {/if}

  {#if form?.error}
    <div class="flex items-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
      <AlertTriangle class="h-4 w-4 shrink-0 text-rose-400" />
      <span>{form.error}</span>
    </div>
  {:else if form?.success && form?.message}
    <div class="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
      <CheckCircle2 class="h-4 w-4 shrink-0 text-emerald-400" />
      <span>{form.message}</span>
    </div>
  {/if}

  <!-- KPI Summary Strip -->
  <section class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <div class="rounded-xl border border-border bg-surface-elevated p-4">
      <p class="text-xs font-medium text-muted">Total Sessions</p>
      <p class="mt-1 text-2xl font-bold text-foreground">{data.sessions.length}</p>
    </div>
    <div class="rounded-xl border border-border bg-surface-elevated p-4">
      <p class="text-xs font-medium text-muted">Connected Devices</p>
      <p class="mt-1 text-2xl font-bold text-emerald-400">{connectedSessions.length}</p>
    </div>
    <div class="rounded-xl border border-border bg-surface-elevated p-4">
      <p class="text-xs font-medium text-muted">Awaiting QR Scan</p>
      <p class="mt-1 text-2xl font-bold text-amber-400">{pendingQrCount}</p>
    </div>
    <div class="rounded-xl border border-border bg-surface-elevated p-4">
      <p class="text-xs font-medium text-muted">Messages Dispatched</p>
      <p class="mt-1 text-2xl font-bold text-primary">{totalMessagesSent}</p>
    </div>
  </section>

  <!-- Main Workspace: Sessions + Action Consoles -->
  <div class="grid gap-6 lg:grid-cols-3">
    <!-- Left 2 columns: Baileys Sessions -->
    <section class="space-y-4 lg:col-span-2">
      <div class="flex items-center justify-between">
        <h2 class="text-base font-semibold text-foreground">WhatsApp Sessions</h2>
        <span class="text-xs text-muted">OTP uses connected primary session automatically</span>
      </div>

      {#if data.sessions.length === 0}
        <div class="rounded-xl border border-dashed border-border bg-surface-elevated/60 p-8 text-center">
          <Smartphone class="mx-auto h-8 w-8 text-muted/70" />
          <p class="mt-2 text-sm font-medium text-foreground">No WhatsApp sessions configured</p>
          <p class="mt-1 text-xs text-muted">Create a Baileys session on the right and click Connect to generate a QR code.</p>
        </div>
      {:else}
        <div class="space-y-4">
          {#each data.sessions as session (session.id)}
            <article class="rounded-xl border border-border bg-surface-elevated p-5">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="space-y-1">
                  <div class="flex items-center gap-2.5">
                    <h3 class="text-base font-semibold text-foreground">{session.label}</h3>
                    <span
                      class="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide {statusBadgeClasses(session.status)}"
                    >
                      {session.status}
                    </span>
                  </div>
                  <p class="font-mono text-xs text-muted">ID: {session.id}</p>
                </div>

                {#if data.canManage}
                  <div class="flex flex-wrap items-center gap-2">
                    {#if session.status !== 'CONNECTED'}
                      <form method="POST" action="?/connect" use:enhance>
                        <input type="hidden" name="sessionId" value={session.id} />
                        <button
                          type="submit"
                          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                        >
                          <Power class="h-3.5 w-3.5" />
                          <span>{session.status === 'QR_READY' ? 'Refresh QR' : 'Connect'}</span>
                        </button>
                      </form>
                    {/if}

                    {#if session.status === 'CONNECTED' || session.status === 'CONNECTING' || session.status === 'QR_READY'}
                      <form method="POST" action="?/disconnect" use:enhance>
                        <input type="hidden" name="sessionId" value={session.id} />
                        <button
                          type="submit"
                          class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-amber-500/50 hover:text-amber-300"
                        >
                          <PowerOff class="h-3.5 w-3.5" />
                          <span>Disconnect</span>
                        </button>
                      </form>
                    {/if}

                    <form
                      method="POST"
                      action="?/logout"
                      use:enhance
                      onsubmit={(e) => {
                        if (!confirm(`Log out WhatsApp session "${session.label}" and wipe credentials?`)) e.preventDefault();
                      }}
                    >
                      <input type="hidden" name="sessionId" value={session.id} />
                      <button
                        type="submit"
                        title="Unlink WhatsApp device & wipe stored Baileys credentials"
                        class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:border-rose-500/50 hover:text-rose-300"
                      >
                        <LogOut class="h-3.5 w-3.5" />
                        <span>Logout</span>
                      </button>
                    </form>

                    <form
                      method="POST"
                      action="?/deleteSession"
                      use:enhance
                      onsubmit={(e) => {
                        if (!confirm(`Permanently delete WhatsApp session "${session.label}" (${session.id})?`)) e.preventDefault();
                      }}
                    >
                      <input type="hidden" name="sessionId" value={session.id} />
                      <button
                        type="submit"
                        title="Delete session"
                        class="inline-flex items-center rounded-lg border border-border bg-surface p-1.5 text-muted transition-colors hover:border-rose-500/50 hover:text-rose-300"
                      >
                        <Trash2 class="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </div>
                {/if}
              </div>

              <!-- Session metadata -->
              <dl class="mt-4 grid gap-3 rounded-lg bg-surface/70 p-3 text-xs sm:grid-cols-3">
                <div>
                  <dt class="text-muted">Linked Phone</dt>
                  <dd class="mt-0.5 font-mono text-foreground">{session.phoneNumber ?? 'Not linked'}</dd>
                </div>
                <div>
                  <dt class="text-muted">Messages Sent</dt>
                  <dd class="mt-0.5 font-semibold text-foreground">{session.messagesSentCount}</dd>
                </div>
                <div>
                  <dt class="text-muted">Last Connected</dt>
                  <dd class="mt-0.5 text-foreground">{formatTimestamp(session.lastConnectedAt)}</dd>
                </div>
              </dl>

              {#if session.lastError}
                <p class="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  Last error: {session.lastError}
                </p>
              {/if}

              <!-- QR Pairing Panel -->
              {#if session.status === 'QR_READY' && session.qrCodeDataUrl}
                <div class="mt-4 flex flex-col items-center gap-4 rounded-xl border border-amber-500/30 bg-surface p-4 sm:flex-row">
                  <div class="rounded-lg bg-white p-2.5 shadow-sm">
                    <img
                      src={session.qrCodeDataUrl}
                      alt="WhatsApp Pairing QR Code for {session.label}"
                      class="h-44 w-44"
                    />
                  </div>
                  <div class="space-y-2 text-xs">
                    <div class="flex items-center gap-1.5 font-semibold text-amber-300">
                      <QrCode class="h-4 w-4" />
                      <span>Scan to Link WhatsApp Device</span>
                    </div>
                    <ol class="list-inside list-decimal space-y-1 text-muted">
                      <li>Open WhatsApp on your dedicated OTP sender phone.</li>
                      <li>Tap <strong class="text-foreground">Menu / Settings → Linked Devices</strong>.</li>
                      <li>Tap <strong class="text-foreground">Link a Device</strong> and point at this QR code.</li>
                    </ol>
                    <p class="text-[11px] text-muted/80">
                      This page auto-refreshes every 4 seconds until the socket transitions to CONNECTED.
                    </p>
                  </div>
                </div>
              {/if}
            </article>
          {/each}
        </div>
      {/if}
    </section>

    <!-- Right Column: Create Session & Send Test Message -->
    <aside class="space-y-6">
      {#if data.canManage}
        <section class="rounded-xl border border-border bg-surface-elevated p-5">
          <div class="mb-3 flex items-center gap-2">
            <Plus class="h-4 w-4 text-primary" />
            <h2 class="text-sm font-semibold text-foreground">New Baileys Session</h2>
          </div>

          <form method="POST" action="?/createSession" use:enhance class="space-y-3">
            <div>
              <label for="wa-session-id" class="block text-xs font-medium text-muted">
                Session ID (slug)
              </label>
              <input
                id="wa-session-id"
                name="id"
                type="text"
                required
                placeholder="neira-otp-backup"
                pattern="[a-z0-9_-]+"
                title="Lowercase letters, numbers, hyphens, and underscores only"
                class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground placeholder:text-muted/60 focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label for="wa-session-label" class="block text-xs font-medium text-muted">
                Display Label
              </label>
              <input
                id="wa-session-label"
                name="label"
                type="text"
                required
                placeholder="Neira Backup OTP Line"
                class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground placeholder:text-muted/60 focus:border-primary focus:outline-none"
              />
            </div>

            <button
              type="submit"
              class="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Plus class="h-3.5 w-3.5" />
              <span>Create Session</span>
            </button>
          </form>
        </section>
      {/if}

      {#if data.canSend}
        <section class="rounded-xl border border-border bg-surface-elevated p-5">
          <div class="mb-3 flex items-center gap-2">
            <Send class="h-4 w-4 text-primary" />
            <h2 class="text-sm font-semibold text-foreground">Send Test Message</h2>
          </div>

          <form method="POST" action="?/sendTestMessage" use:enhance class="space-y-3">
            <div>
              <label for="wa-send-session" class="block text-xs font-medium text-muted">
                Sender Session
              </label>
              <select
                id="wa-send-session"
                name="sessionId"
                class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              >
                <option value="">Auto (Primary Connected)</option>
                {#each data.sessions as s (s.id)}
                  <option value={s.id} disabled={s.status !== 'CONNECTED'}>
                    {s.label} ({s.status})
                  </option>
                {/each}
              </select>
            </div>

            <div>
              <label for="wa-send-phone" class="block text-xs font-medium text-muted">
                Recipient Phone (E.164 or ID local)
              </label>
              <input
                id="wa-send-phone"
                name="toPhone"
                type="tel"
                required
                placeholder="+6281234567890"
                class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground placeholder:text-muted/60 focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label for="wa-send-text" class="block text-xs font-medium text-muted">
                Message Text
              </label>
              <textarea
                id="wa-send-text"
                name="text"
                rows="3"
                required
                placeholder="Hello from Neira WhatsApp Gateway!"
                class="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground placeholder:text-muted/60 focus:border-primary focus:outline-none"
              ></textarea>
            </div>

            <button
              type="submit"
              disabled={connectedSessions.length === 0}
              class="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send class="h-3.5 w-3.5" />
              <span>Send WhatsApp Message</span>
            </button>

            {#if connectedSessions.length === 0}
              <p class="text-[11px] text-muted">
                Connect and scan at least one WhatsApp session before sending test messages.
              </p>
            {/if}
          </form>
        </section>
      {/if}
    </aside>
  </div>

  <!-- Delivery Logs Table -->
  <section class="rounded-xl border border-border bg-surface-elevated">
    <div class="flex items-center justify-between border-b border-border px-5 py-3.5">
      <div>
        <h2 class="text-sm font-semibold text-foreground">Recent WhatsApp Delivery Logs</h2>
        <p class="text-xs text-muted">OTP payloads are automatically redacted before logging.</p>
      </div>
      <span class="text-xs text-muted">Showing latest {data.logs.length}</span>
    </div>

    {#if data.logs.length === 0}
      <p class="px-5 py-8 text-center text-xs text-muted">
        No WhatsApp messages have been dispatched yet.
      </p>
    {:else}
      <div class="overflow-x-auto">
        <table class="w-full text-left text-xs">
          <thead class="border-b border-border bg-surface/50 text-[11px] text-muted uppercase">
            <tr>
              <th class="px-4 py-2.5 font-medium">Timestamp</th>
              <th class="px-4 py-2.5 font-medium">Session</th>
              <th class="px-4 py-2.5 font-medium">Recipient</th>
              <th class="px-4 py-2.5 font-medium">Purpose</th>
              <th class="px-4 py-2.5 font-medium">Preview</th>
              <th class="px-4 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border/60">
            {#each data.logs as log (log.id)}
              <tr class="hover:bg-surface/40">
                <td class="whitespace-nowrap px-4 py-2.5 text-muted">{formatTimestamp(log.createdAt)}</td>
                <td class="whitespace-nowrap px-4 py-2.5 font-mono text-foreground">{log.sessionId}</td>
                <td class="whitespace-nowrap px-4 py-2.5 font-mono text-foreground">{log.toPhone}</td>
                <td class="whitespace-nowrap px-4 py-2.5">
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-semibold {log.purpose === 'OTP'
                      ? 'bg-primary/15 text-primary'
                      : 'bg-accent/15 text-amber-300'}"
                  >
                    {log.purpose}
                  </span>
                </td>
                <td class="max-w-xs truncate px-4 py-2.5 text-muted" title={log.errorMessage ?? log.previewText}>
                  {log.previewText}
                  {#if log.errorMessage}
                    <span class="block text-[11px] text-rose-300">{log.errorMessage}</span>
                  {/if}
                </td>
                <td class="whitespace-nowrap px-4 py-2.5">
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-semibold {log.status === 'SENT'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'}"
                  >
                    {log.status}
                  </span>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</div>
