<script lang="ts">
	import { onMount } from 'svelte';
	import { notifications } from '$lib/components/notification/Notifications.svelte';
	import { electronEmitter, startgg } from '$lib/utils/store.svelte';

	let token = '';
	let slug = '';
	let loadedSlug = '';
	let bestOf: 3 | 5 = 3;

	$: if ($startgg && loadedSlug !== $startgg.slug) {
		slug = $startgg.slug;
		loadedSlug = $startgg.slug;
	}

	onMount(() => $electronEmitter.emit('StartggRefresh'));

	const save = () => {
		$electronEmitter.emit('SetStartggConfig', { slug, ...(token.trim() ? { token: token.trim() } : {}) });
		token = '';
		notifications.success('start.gg saved', 1500);
	};
	const chooseQueue = (event: Event) => {
		$electronEmitter.emit('SetStartggConfig', {
			selectedQueue: Number((event.currentTarget as HTMLSelectElement).value),
		});
	};
	const toggleAutoFollow = (event: Event) => {
		$electronEmitter.emit('SetStartggConfig', {
			autoFollow: (event.currentTarget as HTMLInputElement).checked,
		});
	};
	const setThreshold = (event: Event) => {
		$electronEmitter.emit('SetStartggConfig', {
			boThreshold: Number((event.currentTarget as HTMLInputElement).value) || 8,
		});
	};
</script>

<div class="startgg-panel border-secondary rounded">
	<div class="flex items-center justify-between gap-3">
		<span class="text-sm font-semibold text-secondary-color">start.gg</span>
		<button class="btn text-xs h-7 px-3 border-secondary rounded" on:click={() => $electronEmitter.emit('StartggRefresh')}>
			{$startgg?.syncing ? 'Refreshing…' : 'Refresh'}
		</button>
	</div>
	{#if !$startgg?.tokenSet}
		<label class="row">
			<span class="row-label">API token</span>
			<input class="row-input border-secondary" type="password" bind:value={token} placeholder="start.gg token" />
		</label>
	{/if}
	<label class="row">
		<span class="row-label">Tournament</span>
		<input class="row-input border-secondary" bind:value={slug} placeholder="https://start.gg/tournament/…" />
	</label>
	<div class="flex items-center gap-2">
		<button class="btn text-xs h-7 px-3 border-secondary rounded" on:click={save}>Save</button>
		{#if $startgg?.lastError}<span class="text-xs opacity-60">{$startgg.lastError}</span>{/if}
	</div>
	{#if $startgg && $startgg.queues.length > 0}
		<label class="row">
			<span class="row-label">Stream queue</span>
			<select class="row-input border-secondary" value={$startgg.selectedQueue} on:change={chooseQueue}>
				{#each $startgg.queues as queue, index}
					<option value={index}>{queue.streamName}{queue.activeSetId ? ' • active set' : ''}</option>
				{/each}
			</select>
		</label>
	{/if}
	{#if $startgg}
		<label class="toggle-row border-secondary">
			<span class="toggle-label text-secondary-color">Auto-start new sets</span>
			<input type="checkbox" class="toggle-check" checked={$startgg.autoFollow} on:change={toggleAutoFollow} />
		</label>
		{#if $startgg.autoFollow}
			<label class="row">
				<span class="row-label">Bo5 when the loser places top</span>
				<input
					class="row-input border-secondary"
					type="number"
					min="1"
					max="64"
					value={$startgg.boThreshold}
					on:change={setThreshold}
				/>
			</label>
		{/if}
	{/if}
	{#if $startgg?.activeSet}
		{@const set = $startgg.activeSet}
		<div class="active-set">
			<div class="text-xs">
				<span class="font-semibold">{set.p1Name}</span>
				<span class="opacity-50"> vs </span>
				<span class="font-semibold">{set.p2Name}</span>
				{#if set.round}<span class="opacity-50"> · {set.round}</span>{/if}
				{#if set.isDoubles}<span class="opacity-50"> · doubles</span>{/if}
			</div>
			<div class="flex items-center gap-2">
				<button class="btn text-xs h-7 px-2 border-secondary rounded" class:active-toggle={bestOf === 3} on:click={() => (bestOf = 3)}>Bo3</button>
				<button class="btn text-xs h-7 px-2 border-secondary rounded" class:active-toggle={bestOf === 5} on:click={() => (bestOf = 5)}>Bo5</button>
				<button class="btn text-xs h-7 px-3 border-secondary rounded" on:click={() => $electronEmitter.emit('StartggApplySet', bestOf)}>Start set</button>
			</div>
		</div>
	{:else if $startgg?.slug}
		<span class="text-xs opacity-40">No active set in the stream queue.</span>
	{/if}
</div>

<style>
	.startgg-panel { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.75rem 1rem; margin-bottom: 0.75rem; }
	.row { display: flex; align-items: center; gap: 0.5rem; }
	.row-label { font-size: 0.7rem; opacity: 0.55; width: 6rem; flex-shrink: 0; }
	.row-input { flex: 1; min-width: 0; height: 1.75rem; padding: 0 0.5rem; font-size: 0.75rem; background: transparent; color: var(--secondary-color); border-width: 1px; border-style: solid; border-radius: 0.25rem; outline: none; }
	.active-set { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
	.toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.35rem 0.6rem; border-width: 1px; border-style: solid; border-radius: 0.375rem; }
	.toggle-label { font-size: 0.75rem; }
	.toggle-check { width: 1rem; height: 1rem; accent-color: #4ade80; }
	.active-toggle { border-color: #4ade80; color: #4ade80; }
</style>
