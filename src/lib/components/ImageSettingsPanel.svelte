<script lang="ts">
	import type {
		ImageFitMode,
		ImageLayoutOptions,
		ImageMargin,
		ImageOrientation,
		ImagePageSize,
		ImageQualityMode,
		ImageSizeStats
	} from '../types/pdf';
	import { formatBytes } from '../utils/format';

	interface Props {
		imageCount: number;
		hasPdfSources: boolean;
		imageLayout: ImageLayoutOptions;
		sizeStats: ImageSizeStats;
		open: boolean;
		disabled?: boolean;
		ontoggleOpen: () => void;
		onupdate: (patch: Partial<ImageLayoutOptions>) => void;
	}

	let {
		imageCount,
		hasPdfSources,
		imageLayout,
		sizeStats,
		open,
		disabled = false,
		ontoggleOpen,
		onupdate
	}: Props = $props();

	const qualityOptions: { value: ImageQualityMode; label: string }[] = [
		{ value: 'original', label: 'Original' },
		{ value: 'compact', label: 'Compact' },
		{ value: 'small', label: 'Small' }
	];

	const pageSizeOptions: { value: ImagePageSize; label: string }[] = [
		{ value: 'a4', label: 'A4' },
		{ value: 'letter', label: 'Letter' },
		{ value: 'fit', label: 'Fit to Image' }
	];

	const orientationOptions: { value: ImageOrientation; label: string }[] = [
		{ value: 'auto', label: 'Auto' },
		{ value: 'portrait', label: 'Portrait' },
		{ value: 'landscape', label: 'Landscape' }
	];

	const marginOptions: { value: ImageMargin; label: string }[] = [
		{ value: 'none', label: 'None' },
		{ value: 'small', label: 'Small' },
		{ value: 'medium', label: 'Medium' }
	];

	const fitModeOptions: { value: ImageFitMode; label: string }[] = [
		{ value: 'contain', label: 'Contain' },
		{ value: 'cover', label: 'Cover' }
	];

	let qualityLabel = $derived(
		imageLayout.quality === 'small'
			? 'Small'
			: imageLayout.quality === 'compact'
				? 'Compact'
				: 'Original'
	);

	let qualityDescription = $derived(
		imageLayout.quality === 'small'
			? 'JPEG ~65%, max 1200px (on export)'
			: imageLayout.quality === 'compact'
				? 'JPEG ~80%, max 1600px'
				: 'Full original resolution'
	);

	let summaryText = $derived.by(() => {
		const base =
			imageLayout.pageSize === 'fit'
				? 'Fit to Image'
				: `${imageLayout.pageSize.toUpperCase()} • ${imageLayout.orientation}`;
		return imageLayout.grayscale ? `${base} • ${qualityLabel} • B&W` : `${base} • ${qualityLabel}`;
	});
</script>

<div class="rounded-xl border border-indigo-200/80 bg-white shadow-sm">
	<button
		type="button"
		aria-expanded={open}
		aria-controls="image-settings-body"
		onclick={ontoggleOpen}
		class="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left"
	>
		<div class="min-w-0">
			<div class="flex flex-wrap items-center gap-1.5">
				<h3 class="text-xs font-bold tracking-wide text-slate-800 uppercase">
					Image Settings ({imageCount})
				</h3>
				{#if sizeStats.readyCount > 0 && imageLayout.quality === 'compact' && sizeStats.savedBytes > 0}
					<span
						class="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 tabular-nums ring-1 ring-emerald-600/20 ring-inset"
					>
						-{sizeStats.savedPercent}%
					</span>
				{:else if imageLayout.quality === 'small'}
					<span
						class="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-600/20 ring-inset"
					>
						Email
					</span>
				{/if}
				{#if imageLayout.grayscale}
					<span
						class="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-500/20 ring-inset"
					>
						B&amp;W
					</span>
				{/if}
			</div>
			<p class="mt-0.5 truncate text-[11px] text-slate-500">{summaryText}</p>
		</div>

		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			class="h-4 w-4 shrink-0 text-slate-400 transition-transform {open ? 'rotate-180' : ''}"
			aria-hidden="true"
		>
			<path d="m6 9 6 6 6-6" />
		</svg>
	</button>

	{#if open}
		<div id="image-settings-body" class="space-y-3.5 border-t border-slate-100 px-4 pt-3.5 pb-4">
			{#if hasPdfSources}
				<p class="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500">
					Applies to image pages only; PDF pages keep their native size.
				</p>
			{/if}

			<!-- Photo Quality -->
			<div>
				<span class="mb-1.5 block text-xs font-medium text-slate-700">Photo Quality</span>
				<div class="grid grid-cols-3 gap-1.5">
					{#each qualityOptions as opt (opt.value)}
						<button
							type="button"
							{disabled}
							onclick={() => onupdate({ quality: opt.value })}
							class="cursor-pointer rounded-lg px-2 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 {imageLayout.quality ===
							opt.value
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
				<p class="mt-1 flex flex-wrap justify-between gap-1 text-[10px] text-slate-400">
					<span>{qualityDescription}</span>
					{#if sizeStats.readyCount > 0}
						<span class="font-medium text-indigo-600 tabular-nums">
							{#if imageLayout.quality === 'compact' && sizeStats.savedBytes > 0}
								{formatBytes(sizeStats.originalTotal)} → {formatBytes(sizeStats.compactTotal)}
							{:else if imageLayout.quality === 'small'}
								≤ {formatBytes(sizeStats.compactTotal)} (est.)
							{:else}
								{formatBytes(sizeStats.originalTotal)}
							{/if}
						</span>
					{/if}
				</p>
			</div>

			<!-- Grayscale Filter -->
			<label
				for="image-grayscale-toggle"
				class="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 transition hover:bg-slate-100/70"
			>
				<div class="min-w-0">
					<span class="block text-xs font-medium text-slate-700">Grayscale (B&amp;W)</span>
					<span class="block text-[10px] text-slate-500">
						Converts image pages to black &amp; white on export
					</span>
				</div>
				<input
					id="image-grayscale-toggle"
					type="checkbox"
					{disabled}
					checked={imageLayout.grayscale}
					onchange={(e) => onupdate({ grayscale: e.currentTarget.checked })}
					class="h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed"
				/>
			</label>

			<!-- Page Size -->
			<div>
				<span class="mb-1.5 block text-xs font-medium text-slate-700">Page Size</span>
				<div class="flex flex-wrap gap-1.5">
					{#each pageSizeOptions as opt (opt.value)}
						<button
							type="button"
							{disabled}
							onclick={() => onupdate({ pageSize: opt.value })}
							class="flex-1 cursor-pointer rounded-lg px-2 py-1.5 text-xs font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50 {imageLayout.pageSize ===
							opt.value
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
			</div>

			<!-- Orientation -->
			<div class={imageLayout.pageSize === 'fit' ? 'opacity-50' : ''}>
				<span class="mb-1.5 block text-xs font-medium text-slate-700">Orientation</span>
				<div class="grid grid-cols-3 gap-1.5">
					{#each orientationOptions as opt (opt.value)}
						<button
							type="button"
							disabled={disabled || imageLayout.pageSize === 'fit'}
							onclick={() => onupdate({ orientation: opt.value })}
							class="cursor-pointer rounded-lg px-2 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed {imageLayout.orientation ===
							opt.value
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
			</div>

			<!-- Margin -->
			<div>
				<span class="mb-1.5 block text-xs font-medium text-slate-700">Margin</span>
				<div class="grid grid-cols-3 gap-1.5">
					{#each marginOptions as opt (opt.value)}
						<button
							type="button"
							{disabled}
							onclick={() => onupdate({ margin: opt.value })}
							class="cursor-pointer rounded-lg px-2 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 {imageLayout.margin ===
							opt.value
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
			</div>

			<!-- Fit Mode -->
			<div class={imageLayout.pageSize === 'fit' ? 'opacity-50' : ''}>
				<span class="mb-1.5 block text-xs font-medium text-slate-700">Image Fit</span>
				<div class="grid grid-cols-2 gap-1.5">
					{#each fitModeOptions as opt (opt.value)}
						<button
							type="button"
							disabled={disabled || imageLayout.pageSize === 'fit'}
							onclick={() => onupdate({ fitMode: opt.value })}
							class="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed {imageLayout.fitMode ===
							opt.value
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</div>
