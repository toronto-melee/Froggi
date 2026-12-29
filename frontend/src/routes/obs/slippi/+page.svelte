<script lang="ts">
	import BackButton from '$lib/components/navigation/BackButton.svelte';
	import { notifications } from '$lib/components/notification/Notifications.svelte';
	import { ConnectionState } from '$lib/models/enum';
	import { dolphinState, electronEmitter, froggiSettings, isElectron } from '$lib/utils/store.svelte';

	const DEFAULT_PORT = 1667;

	let mode: 'dolphin' | 'relay' = 'dolphin';
	let port = DEFAULT_PORT;
	let realtime = false;
	let applied = false;

	$: if (!applied && $froggiSettings) {
		const stored = $froggiSettings.slippiConnection;
		mode = stored?.mode === 'relay' ? 'relay' : 'dolphin';
		port = Number(stored?.port) || DEFAULT_PORT;
		realtime = stored?.realtime === true;
		applied = true;
	}

	$: connected = $dolphinState === ConnectionState.Connected;
	$: connecting = $dolphinState === ConnectionState.Connecting;
	$: searching = $dolphinState === ConnectionState.Searching;
	$: portNumber = Number(port);
	$: portValid = Number.isInteger(portNumber) && portNumber > 0 && portNumber <= 65535;

	$: headline = connected
		? 'Connected'
		: connecting
		? mode === 'relay'
			? 'Connecting to console relay…'
			: 'Connecting…'
		: searching
		? 'Looking for Dolphin…'
		: 'Not connected';
	$: detail = mode === 'relay'
		? `Console relay on port ${port}`
		: 'Slippi Dolphin on this computer';

	const save = () => {
		if (mode === 'relay' && !portValid) return notifications.danger('Port must be 1–65535', 2000);
		$electronEmitter.emit('SetSlippiConnection', mode, portNumber, realtime);
		notifications.success(mode === 'relay' ? `Connecting to relay port ${portNumber}` : 'Connecting to Dolphin', 2000);
	};
</script>

<main class="flex justify-center">
	<div class="w-full max-w-xl flex flex-col gap-4">
		<BackButton />
		<div>
			<h1 class="font-bold text-3xl">Slippi Connection</h1>
			<p class="text-sm opacity-50 mt-1">Where Froggi gets its Slippi data: a local Dolphin or a console relay.</p>
		</div>

		<div class="dash-card border-secondary">
			<div class="status">
				<span class="dot" class:dot--ok={connected} class:dot--warn={!connected && (connecting || searching)}></span>
				<div class="flex flex-col min-w-0">
					<span class="font-semibold leading-tight">{headline}</span>
					<span class="text-sm opacity-55 mt-0.5 leading-snug">{detail}</span>
				</div>
			</div>
		</div>

		<div class="dash-card border-secondary">
			<p class="dash-label">Connection type</p>
			<div class="flex gap-2">
				<button class="btn text-xs h-8 px-4 border-secondary rounded" class:active-toggle={mode === 'dolphin'} on:click={() => (mode = 'dolphin')}>Dolphin</button>
				<button class="btn text-xs h-8 px-4 border-secondary rounded" class:active-toggle={mode === 'relay'} on:click={() => (mode = 'relay')}>Console relay</button>
			</div>
			{#if mode === 'relay'}
				<div class="fields">
					<label class="field field--port">
						<span class="field-label" class:field-label--bad={!portValid}>Port</span>
						<input class="field-input border-secondary" type="number" placeholder="1667" bind:value={port} />
					</label>
				</div>
				<label class="toggle-row border-secondary">
					<span class="toggle-label text-secondary-color">Real-time streaming</span>
					<input type="checkbox" class="toggle-check" bind:checked={realtime} />
				</label>
				<p class="hint">Set the same port in Slippi on the console. The Wii streams into this computer's port, so its IP address never matters.</p>
			{:else}
				<p class="hint">Froggi finds Slippi Dolphin on this computer by itself.</p>
			{/if}
			{#if $isElectron}
				<button class="btn text-xs h-8 px-4 border-secondary rounded self-start" on:click={save}>Save and reconnect</button>
			{/if}
		</div>
	</div>
</main>

<style>
	.dash-card { display: flex; flex-direction: column; gap: 0.75rem; padding: 1rem 1.25rem; border-radius: 0.25rem; }
	.dash-label { font-size: 0.7rem; text-transform: uppercase; opacity: 0.4; }
	.status { display: flex; align-items: center; gap: 0.9rem; }
	.dot { width: 0.7rem; height: 0.7rem; border-radius: 50%; background: #f87171; flex-shrink: 0; }
	.dot--ok { background: #4ade80; box-shadow: 0 0 8px #4ade80; }
	.dot--warn { background: #f59e0b; }
	.hint { font-size: 0.75rem; opacity: 0.45; line-height: 1.4; }
	.fields { display: grid; grid-template-columns: 6rem; gap: 0.6rem; }
	.field { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
	.field-label { font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.45; }
	.field-label--bad { color: #f87171; opacity: 0.9; }
	.field-input { height: 2rem; padding: 0 0.6rem; font-size: 0.8rem; background: transparent; color: var(--secondary-color); border-radius: 0.25rem; outline: none; min-width: 0; }
	.toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.6rem 0.85rem; border-width: 1px; border-style: solid; border-radius: 0.375rem; }
	.toggle-label { font-size: 0.8rem; }
	.toggle-check { width: 1.1rem; height: 1.1rem; accent-color: #4ade80; }
	.active-toggle { border-color: #4ade80; color: #4ade80; }
</style>
