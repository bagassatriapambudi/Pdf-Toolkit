<script lang="ts">
	import {
		PAPER_SIZES_PT,
		type BlankPageOrientation,
		type BlankPageSizePreset,
		type InsertBlankConfig,
		type InsertBlankPosition
	} from '../types/pdf';

	interface Props {
		hasSelection: boolean;
		referenceDimensions: { width: number; height: number } | null;
		oncancel: () => void;
		oninsert: (config: InsertBlankConfig) => void;
	}

	let { hasSelection, referenceDimensions, oncancel, oninsert }: Props = $props();

	let sizePreset = $state<BlankPageSizePreset>('a4');
	let orientation = $state<BlankPageOrientation>('portrait');
	let count = $state(1);
	let position = $state<InsertBlankPosition>('end');

	const PT_TO_MM = 0.352778;

	let resolvedDimensions = $derived.by(() => {
		if (sizePreset === 'match' && referenceDimensions) {
			return {
				width: Math.max(1, referenceDimensions.width),
				height: Math.max(1, referenceDimensions.height)
			};
		}
		const base = sizePreset === 'letter' ? PAPER_SIZES_PT.letter : PAPER_SIZES_PT.a4;
		return orientation === 'landscape'
			? { width: base.height, height: base.width }
			: { width: base.width, height: base.height };
	});

	let dimensionLabel = $derived(
		`${Math.round(resolvedDimensions.width)} × ${Math.round(resolvedDimensions.height)} pt (${Math.round(
			resolvedDimensions.width * PT_TO_MM
		)} × ${Math.round(resolvedDimensions.height * PT_TO_MM)} mm)`
	);

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			oncancel();
		}
	}

	function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		const safeCount = Math.min(20, Math.max(1, Math.floor(Number.isFinite(count) ? count : 1)));
		const safePosition: InsertBlankPosition =
			position === 'after-selected' && !hasSelection ? 'end' : position;
		oninsert({
			width: resolvedDimensions.width,
			height: resolvedDimensions.height,
			count: safeCount,
			position: safePosition
		});
	}

	$effect(() => {
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = previousOverflow;
		};
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
	<button
		type="button"
		tabindex="-1"
		aria-label="Close insert blank page modal"
		onclick={oncancel}
		class="fixed inset-0 cursor-pointer bg-slate-900/50 backdrop-blur-sm"
	></button>

	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="insert-blank-title"
		class="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
	>
		<form onsubmit={handleSubmit}>
			<div class="flex items-start justify-between gap-3">
				<div>
					<h2 id="insert-blank-title" class="text-base font-bold text-slate-900">
						Insert Blank Page
					</h2>
					<p class="mt-0.5 text-xs text-slate-500">
						Add white separator or note pages directly inside your grid.
					</p>
				</div>
				<button
					type="button"
					aria-label="Close modal"
					onclick={oncancel}
					class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-4 w-4"
						aria-hidden="true"
					>
						<path d="M18 6 6 18" />
						<path d="m6 6 12 12" />
					</svg>
				</button>
			</div>

			<div class="mt-4 space-y-4">
				<!-- Page Size -->
				<div>
					<span class="mb-1.5 block text-xs font-medium text-slate-700">Page Size</span>
					<div class="grid grid-cols-3 gap-1.5">
						<button
							type="button"
							onclick={() => (sizePreset = 'a4')}
							class="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-semibold transition {sizePreset ===
							'a4'
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							A4
						</button>
						<button
							type="button"
							onclick={() => (sizePreset = 'letter')}
							class="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-semibold transition {sizePreset ===
							'letter'
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							Letter
						</button>
						<button
							type="button"
							disabled={!referenceDimensions}
							onclick={() => (sizePreset = 'match')}
							class="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 {sizePreset ===
							'match'
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							Match Page
						</button>
					</div>
				</div>

				<!-- Orientation -->
				<div class={sizePreset === 'match' ? 'opacity-50' : ''}>
					<span class="mb-1.5 block text-xs font-medium text-slate-700">Orientation</span>
					<div class="grid grid-cols-2 gap-1.5">
						<button
							type="button"
							disabled={sizePreset === 'match'}
							onclick={() => (orientation = 'portrait')}
							class="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed {orientation ===
							'portrait'
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							Portrait
						</button>
						<button
							type="button"
							disabled={sizePreset === 'match'}
							onclick={() => (orientation = 'landscape')}
							class="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed {orientation ===
							'landscape'
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							Landscape
						</button>
					</div>
				</div>

				<!-- Count & Position -->
				<div class="grid grid-cols-[110px_minmax(0,1fr)] gap-3">
					<div>
						<label for="blank-page-count" class="mb-1.5 block text-xs font-medium text-slate-700">
							Copies
						</label>
						<input
							id="blank-page-count"
							type="number"
							min="1"
							max="20"
							bind:value={count}
							class="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 tabular-nums focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
						/>
					</div>

					<div>
						<label
							for="blank-page-position"
							class="mb-1.5 block text-xs font-medium text-slate-700"
						>
							Insert Position
						</label>
						<select
							id="blank-page-position"
							bind:value={position}
							class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
						>
							<option value="end">At end of grid</option>
							<option value="start">At beginning of grid</option>
							{#if hasSelection}
								<option value="after-selected">After last selected page</option>
							{/if}
						</select>
					</div>
				</div>

				<div class="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 tabular-nums">
					Output size: <strong class="text-slate-800">{dimensionLabel}</strong>
				</div>
			</div>

			<div class="mt-5 flex flex-wrap justify-end gap-2">
				<button
					type="button"
					onclick={oncancel}
					class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
				>
					Cancel
				</button>
				<button
					type="submit"
					class="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
				>
					Insert {Math.min(20, Math.max(1, Math.floor(Number.isFinite(count) ? count : 1)))} Blank Page{Math.min(
						20,
						Math.max(1, Math.floor(Number.isFinite(count) ? count : 1))
					) === 1
						? ''
						: 's'}
				</button>
			</div>
		</form>
	</div>
</div>
