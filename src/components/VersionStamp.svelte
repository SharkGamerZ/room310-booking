<script lang="ts">
  import { BUILD_SHA, BUILD_TIME, commitUrl, shortSha } from '../lib/build-info';

  const label = `v${shortSha(BUILD_SHA)}`;
  const href = commitUrl(BUILD_SHA);
  const title = BUILD_TIME ? `Build ${BUILD_SHA}, commit time ${BUILD_TIME}` : `Build ${BUILD_SHA}`;
</script>

{#if href}
  <a class="version-stamp" {href} {title} target="_blank" rel="noopener noreferrer">{label}</a>
{:else}
  <span class="version-stamp" {title}>{label}</span>
{/if}

<style>
  .version-stamp {
    font-variant-numeric: tabular-nums;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.85em;
    opacity: 0.7;
    color: inherit;
  }
  a.version-stamp:hover {
    opacity: 1;
  }
</style>
