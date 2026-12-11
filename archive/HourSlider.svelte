<script lang="ts">
  let {
    hour,
    onHour
  }: {
    hour: number;
    onHour: (hour: number) => void;
  } = $props();

  const START_HOUR = 8;
  const END_HOUR = 19;
  const TICKS = [8, 12, 16, 19];

  function pad(value: number): string {
    return String(value).padStart(2, '0');
  }

  function label(value: number): string {
    return `${pad(value)}:00–${pad(value + 1)}:00`;
  }

  function onInput(event: Event): void {
    const value = Number((event.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(value)) {
      onHour(Math.min(END_HOUR, Math.max(START_HOUR, Math.round(value))));
    }
  }
</script>

<div class="hour-slider">
  <div class="hour-slider-head">
    <label class="hour-slider-label" for="room-hour">Hour</label>
    <output class="hour-slider-value" for="room-hour">{label(hour)}</output>
  </div>
  <input
    class="hour-slider-input"
    id="room-hour"
    type="range"
    min={START_HOUR}
    max={END_HOUR}
    step="1"
    value={hour}
    aria-valuetext={label(hour)}
    oninput={onInput}
  />
  <div class="hour-slider-ticks" aria-hidden="true">
    {#each TICKS as tick}
      <span>{pad(tick)}</span>
    {/each}
  </div>
</div>
