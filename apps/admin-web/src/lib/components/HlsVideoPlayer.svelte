<script lang="ts">
  import Hls from 'hls.js';

  let {
    src,
    poster = null,
    className = 'aspect-[9/16] max-h-56 w-full rounded bg-black object-contain',
  }: {
    src: string;
    poster?: string | null;
    className?: string;
  } = $props();

  let videoEl = $state<HTMLVideoElement | null>(null);
  let loadError = $state<string | null>(null);

  $effect(() => {
    const video = videoEl;
    const streamUrl = src;
    loadError = null;

    if (!video || !streamUrl) return;

    const isHls = streamUrl.includes('.m3u8');

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        xhrSetup: (xhr) => {
          xhr.withCredentials = false;
        },
      });

      hls.on(Hls.Events.ERROR, (_event, eventData) => {
        if (eventData.fatal) {
          if (eventData.type === Hls.ErrorTypes.NETWORK_ERROR) {
            loadError = 'Unable to load HLS stream via Gateway Media Proxy.';
          } else if (eventData.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            loadError = 'Fatal video playback error.';
            hls.destroy();
          }
        }
      });

      hls.loadSource(streamUrl);
      hls.attachMedia(video);

      return () => {
        hls.destroy();
      };
    }

    if (!isHls || video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = streamUrl;
      return () => {
        video.removeAttribute('src');
        video.load();
      };
    }

    loadError = 'HLS playback is not supported in this browser.';
  });
</script>

<div class="space-y-1.5">
  <!-- svelte-ignore a11y_media_has_caption -->
  <video
    bind:this={videoEl}
    poster={poster ?? undefined}
    controls
    playsinline
    preload="metadata"
    class={className}
  ></video>
  {#if loadError}
    <p class="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
      {loadError}
    </p>
  {/if}
</div>
