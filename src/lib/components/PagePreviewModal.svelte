<script lang="ts">
	import type { PdfPageItem } from '../types/pdf';
	import { formatDimensions, normalizeRotation } from '../utils/format';
	import { renderSinglePdfPagePreview } from '../utils/pdfPreview';

	interface Props {
		pageItem: PdfPageItem;
		pageIndex: number;
		totalPages: number;
		sourceFile: File | null;
		grayscaleImages?: boolean;
		disabled?: boolean;
		onclose: () => void;
		onnavigate: (offset: -1 | 1) => void;
		ontoggleSelect: (pageId: string) => void;
		onrotate: (pageId: string, delta: number) => void;
		onduplicate: (pageId: string) => void;
		onremove: (pageId: string) => void;
	}

	let {
		pageItem,
		pageIndex,
		totalPages,
		sourceFile,
		grayscaleImages = false,
		disabled = false,
		onclose,
		onnavigate,
		ontoggleSelect,
		onrotate,
		onduplicate,
		onremove
	}: Props = $props();

	let highResUrl = $state<string | null>(null);
	let isLoading = $state(false);
	let loadError = $state<string | null>(null);
	let isZoomed = $state(false);

	let rotation = $derived(normalizeRotation(pageItem.rotationDelta));
	let isRotatedQuarter = $derived(rotation === 90 || rotation === 270);
	let displayUrl = $derived(highResUrl ?? pageItem.thumbnailUrl);
	let effectiveDims = $derived(formatDimensions(pageItem));
	let originLabel = $derived(
		pageItem.kind === 'blank'
			? 'Blank page'
			: pageItem.kind === 'image'
				? 'Image'
				: `Original p.${pageItem.sourcePageIndex + 1}`
	);

	function getBlankPreviewStyle(item: PdfPageItem, rot: number, zoomed: boolean): string {
		const swapped = rot === 90 || rot === 270;
		const effW = swapped ? item.height : item.width;
		const effH = swapped ? item.width : item.height;
		const ratio = Math.max(0.55, Math.min(1.8, effW / Math.max(1, effH)));
		if (zoomed) {
			return ratio >= 1
				? `width: 960px; aspect-ratio: ${ratio.toFixed(3)};`
				: `height: 960px; aspect-ratio: ${ratio.toFixed(3)};`;
		}
		return ratio >= 1
			? `width: min(82vw, 720px); aspect-ratio: ${ratio.toFixed(3)};`
			: `height: min(64vh, 620px); aspect-ratio: ${ratio.toFixed(3)};`;
	}

	function handleKeydown(e: KeyboardEvent) {
		const target = e.target as HTMLElement | null;
		const tagName = target?.tagName ?? '';
		const isTyping = tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT';

		if (e.key === 'Escape') {
			e.preventDefault();
			onclose();
			return;
		}
		if (isTyping) return;

		if (e.key === 'ArrowLeft' && pageIndex > 0) {
			e.preventDefault();
			onnavigate(-1);
			return;
		}
		if (e.key === 'ArrowRight' && pageIndex < totalPages - 1) {
			e.preventDefault();
			onnavigate(1);
			return;
		}
		if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey && !disabled) {
			e.preventDefault();
			onrotate(pageItem.id, e.shiftKey ? -90 : 90);
		}
	}

	$effect(() => {
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = previousOverflow;
		};
	});

	$effect(() => {
		const itemId = pageItem.id;
		const itemKind = pageItem.kind;
		const pageIdx = pageItem.sourcePageIndex;
		const file = sourceFile;

		void itemId;
		highResUrl = null;
		loadError = null;
		isZoomed = false;

		if (itemKind === 'blank') {
			isLoading = false;
			return;
		}

		if (itemKind === 'image') {
			isLoading = false;
			if (!file) return;
			const objectUrl = URL.createObjectURL(file);
			highResUrl = objectUrl;
			return () => {
				URL.revokeObjectURL(objectUrl);
			};
		}

		if (!file) {
			isLoading = false;
			loadError = 'Original PDF handle is unavailable. Showing thumbnail preview.';
			return;
		}

		const controller = new AbortController();
		let createdUrl: string | null = null;
		isLoading = true;

		void renderSinglePdfPagePreview(file, pageIdx, 1400, controller.signal)
			.then((preview) => {
				if (controller.signal.aborted || !preview) {
					if (preview) URL.revokeObjectURL(preview.thumbnailUrl);
					return;
				}
				createdUrl = preview.thumbnailUrl;
				highResUrl = preview.thumbnailUrl;
				isLoading = false;
			})
			.catch((err: unknown) => {
				if (controller.signal.aborted) return;
				loadError =
					err instanceof Error ? err.message : 'Failed to render high-resolution preview.';
				isLoading = false;
			});

		return () => {
			controller.abort();
			if (createdUrl) {
				URL.revokeObjectURL(createdUrl);
			}
		};
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
	<button
		type="button"
		tabindex="-1"
		aria-label="Close preview"
		onclick={onclose}
		class="fixed inset-0 cursor-pointer bg-slate-900/65 backdrop-blur-sm"
	></button>

	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="page-preview-title"
		class="relative z-10 flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
	>
		<!-- Modal Header -->
		<div
			class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3"
		>
			<div class="min-w-0">
				<h2
					id="page-preview-title"
					class="flex items-center gap-2 text-sm font-bold text-slate-900"
				>
					<span class="tabular-nums">Page {pageIndex + 1} of {totalPages}</span>
					{#if rotation !== 0}
						<span
							class="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700 tabular-nums"
						>
							{rotation}°
						</span>
					{/if}
				</h2>
				<p class="mt-0.5 truncate text-xs text-slate-500">
					{pageItem.sourceName} • {originLabel} • {effectiveDims}
				</p>
			</div>

			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={() => (isZoomed = !isZoomed)}
					class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-3.5 w-3.5"
						aria-hidden="true"
					>
						<circle cx="11" cy="11" r="8" />
						<path d="m21 21-4.3-4.3" />
						{#if isZoomed}
							<path d="M8 11h6" />
						{:else}
							<path d="M11 8v6" />
							<path d="M8 11h6" />
						{/if}
					</svg>
					{isZoomed ? 'Fit' : 'Zoom'}
				</button>

				<button
					type="button"
					aria-label="Close preview modal"
					onclick={onclose}
					class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-4.5 w-4.5"
						aria-hidden="true"
					>
						<path d="M18 6 6 18" />
						<path d="m6 6 12 12" />
					</svg>
				</button>
			</div>
		</div>

		<!-- Preview Canvas Area -->
		<div class="relative flex flex-1 items-center justify-center overflow-auto bg-slate-100 p-4 sm:p-6">
			{#if isLoading}
				<div
					class="pointer-events-none absolute top-3 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900/85 px-3 py-1.5 text-xs font-medium text-white shadow-sm"
				>
					<span
						class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
						aria-hidden="true"
					></span>
					Rendering sharp preview...
				</div>
			{/if}

			{#if loadError}
				<div
					class="pointer-events-none absolute bottom-3 left-1/2 z-20 max-w-md -translate-x-1/2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-xs text-amber-800 shadow-sm"
				>
					{loadError}
				</div>
			{/if}

			<div class="m-auto flex items-center justify-center">
				{#if pageItem.kind === 'blank'}
					<div
						style={getBlankPreviewStyle(pageItem, rotation, isZoomed)}
						class="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-center shadow-md"
					>
						<span class="text-sm font-semibold tracking-wider text-slate-400 uppercase">
							Blank Page
						</span>
						<span class="mt-1 text-xs text-slate-400 tabular-nums">{effectiveDims}</span>
					</div>
				{:else if displayUrl}
					<img
						src={displayUrl}
						alt={pageItem.kind === 'image'
							? pageItem.sourceName
							: `Page ${pageItem.sourcePageIndex + 1} of ${pageItem.sourceName}`}
						style="transform: rotate({rotation}deg);"
						class="rounded-md border border-slate-200 bg-white object-contain shadow-md transition-transform duration-200 {isZoomed
							? 'max-h-[1400px] max-w-[1400px] min-w-[780px]'
							: isRotatedQuarter
								? 'max-h-[58vh] max-w-[58vh]'
								: 'max-h-[65vh] max-w-full'} {pageItem.kind === 'image' && grayscaleImages
							? 'grayscale'
							: ''}"
					/>
				{:else}
					<div
						class="flex h-64 w-52 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 shadow-sm"
					>
						<span class="text-xs font-medium">Preview unavailable</span>
					</div>
				{/if}
			</div>
		</div>

		<!-- Modal Footer Controls -->
		<div
			class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-2.5"
		>
			<div class="flex items-center gap-1.5">
				<button
					type="button"
					disabled={pageIndex <= 0}
					onclick={() => onnavigate(-1)}
					class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-3.5 w-3.5"
						aria-hidden="true"
					>
						<path d="m15 18-6-6 6-6" />
					</svg>
					Prev
				</button>

				<button
					type="button"
					disabled={pageIndex >= totalPages - 1}
					onclick={() => onnavigate(1)}
					class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
				>
					Next
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-3.5 w-3.5"
						aria-hidden="true"
					>
						<path d="m9 18 6-6-6-6" />
					</svg>
				</button>

				<button
					type="button"
					{disabled}
					onclick={() => ontoggleSelect(pageItem.id)}
					class="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 {pageItem.selected
						? 'border-indigo-300 bg-indigo-50 text-indigo-700'
						: 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'}"
				>
					{pageItem.selected ? 'Selected' : 'Select'}
				</button>
			</div>

			<div class="flex flex-wrap items-center gap-1.5">
				<button
					type="button"
					{disabled}
					title="Rotate 90° counter-clockwise (Shift+R)"
					onclick={() => onrotate(pageItem.id, -90)}
					class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-3.5 w-3.5"
						aria-hidden="true"
					>
						<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
						<path d="M3 3v5h5" />
					</svg>
					-90°
				</button>

				<button
					type="button"
					{disabled}
					title="Rotate 90° clockwise (R)"
					onclick={() => onrotate(pageItem.id, 90)}
					class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-3.5 w-3.5"
						aria-hidden="true"
					>
						<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
						<path d="M21 3v5h-5" />
					</svg>
					+90°
				</button>

				<button
					type="button"
					{disabled}
					onclick={() => onduplicate(pageItem.id)}
					class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
				>
					Duplicate
				</button>

				<button
					type="button"
					{disabled}
					onclick={() => onremove(pageItem.id)}
					class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
				>
					Remove
				</button>
			</div>
		</div>
	</div>
</div>
