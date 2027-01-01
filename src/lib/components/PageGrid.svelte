<script lang="ts">
	import type { GridDensity, PdfPageItem } from '../types/pdf';
	import { formatDimensions, getBadgeClass, normalizeRotation } from '../utils/format';

	interface Props {
		pages: PdfPageItem[];
		disabled?: boolean;
		density?: GridDensity;
		grayscaleImages?: boolean;
		onreorder: (fromIndex: number, toIndex: number) => void;
		onrotate: (pageId: string, delta: number) => void;
		onduplicate: (pageId: string) => void;
		onpreview: (pageId: string) => void;
		ontoggleSelect: (pageId: string, shiftKey: boolean) => void;
		onremove: (pageId: string) => void;
	}

	let {
		pages,
		disabled = false,
		density = 'normal',
		grayscaleImages = false,
		onreorder,
		onrotate,
		onduplicate,
		onpreview,
		ontoggleSelect,
		onremove
	}: Props = $props();

	let draggedIndex = $state<number | null>(null);
	let dragOverIndex = $state<number | null>(null);

	function getGridClasses(level: GridDensity): string {
		if (level === 'compact') {
			return 'grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6';
		}
		if (level === 'large') {
			return 'grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4';
		}
		return 'grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5';
	}

	function formatRotation(rotationDelta: number): string {
		return `${normalizeRotation(rotationDelta)}°`;
	}

	function getKindTag(item: PdfPageItem): string {
		if (item.kind === 'image') return 'img';
		if (item.kind === 'blank') return 'blank';
		return `p.${item.sourcePageIndex + 1}`;
	}

	function getItemTooltip(item: PdfPageItem): string {
		const dims = formatDimensions(item);
		if (item.kind === 'image') {
			return `${item.sourceName} (image • ${dims})`;
		}
		if (item.kind === 'blank') {
			return `Blank page (${dims})`;
		}
		return `${item.sourceName} (original page ${item.sourcePageIndex + 1} • ${dims})`;
	}

	function getBlankSheetStyle(item: PdfPageItem): string {
		const rot = normalizeRotation(item.rotationDelta);
		const isSwapped = rot === 90 || rot === 270;
		const effW = isSwapped ? item.height : item.width;
		const effH = isSwapped ? item.width : item.height;
		const ratio = Math.max(0.55, Math.min(1.8, effW / Math.max(1, effH)));
		if (ratio >= 1) {
			return `width: 82%; aspect-ratio: ${ratio.toFixed(3)};`;
		}
		return `height: 82%; aspect-ratio: ${ratio.toFixed(3)};`;
	}

	function handleDragStart(e: DragEvent, index: number) {
		if (disabled) {
			e.preventDefault();
			return;
		}
		draggedIndex = index;
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData('text/plain', String(index));
		}
	}

	function handleDragOver(e: DragEvent, index: number) {
		if (disabled || draggedIndex === null) return;
		if (e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = 'move';
		}
		if (dragOverIndex !== index) {
			dragOverIndex = index;
		}
	}

	function handleDragLeave(index: number) {
		if (dragOverIndex === index) {
			dragOverIndex = null;
		}
	}

	function handleDrop(e: DragEvent, targetIndex: number) {
		if (disabled) return;
		if (e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();

		const rawData = (e.dataTransfer?.getData('text/plain') ?? '').trim();
		const parsedFromData = /^\d+$/.test(rawData) ? Number(rawData) : NaN;
		const fromIndex = draggedIndex ?? parsedFromData;

		draggedIndex = null;
		dragOverIndex = null;

		if (
			Number.isNaN(fromIndex) ||
			fromIndex === targetIndex ||
			fromIndex < 0 ||
			fromIndex >= pages.length
		) {
			return;
		}

		onreorder(fromIndex, targetIndex);
	}

	function handleDragEnd() {
		draggedIndex = null;
		dragOverIndex = null;
	}
</script>

<div role="list" aria-label="PDF pages grid" class="grid {getGridClasses(density)}">
	{#each pages as pageItem, index (pageItem.id)}
		<div
			role="listitem"
			draggable={!disabled}
			ondragstart={(e) => handleDragStart(e, index)}
			ondragover={(e) => handleDragOver(e, index)}
			ondragleave={() => handleDragLeave(index)}
			ondrop={(e) => handleDrop(e, index)}
			ondragend={handleDragEnd}
			class="group relative flex flex-col overflow-hidden rounded-xl border bg-white shadow-sm transition select-none {disabled
				? 'cursor-default opacity-80'
				: 'cursor-grab active:cursor-grabbing'} {dragOverIndex === index && draggedIndex !== index
				? 'scale-[1.02] border-indigo-500 ring-2 ring-indigo-500/40'
				: pageItem.selected
					? 'border-indigo-500 ring-2 ring-indigo-500/25'
					: 'border-slate-200 hover:border-slate-300 hover:shadow-md'} {draggedIndex === index
				? 'opacity-40'
				: ''}"
		>
			<!-- Top bar: selection checkbox, index, quick preview/duplicate/remove -->
			<div class="flex items-center justify-between gap-1 border-b border-slate-100 px-1.5 py-1.5">
				<div class="flex min-w-0 items-center gap-1">
					<input
						type="checkbox"
						checked={pageItem.selected}
						{disabled}
						aria-label={`Select page ${index + 1}`}
						title="Click to select (Shift+Click for range)"
						onclick={(e) => {
							e.preventDefault();
							ontoggleSelect(pageItem.id, e.shiftKey);
						}}
						class="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed"
					/>
					<span class="truncate text-[11px] font-bold text-slate-700 tabular-nums">
						#{index + 1}
					</span>
				</div>

				<div class="flex shrink-0 items-center gap-0.5">
					<button
						type="button"
						{disabled}
						title="Preview larger"
						aria-label={`Preview page ${index + 1}`}
						onclick={() => onpreview(pageItem.id)}
						class="flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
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
							<path d="M11 8v6" />
							<path d="M8 11h6" />
						</svg>
					</button>

					<button
						type="button"
						{disabled}
						title="Duplicate page"
						aria-label={`Duplicate page ${index + 1}`}
						onclick={() => onduplicate(pageItem.id)}
						class="flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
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
							<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
							<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
						</svg>
					</button>

					<button
						type="button"
						{disabled}
						title="Remove page"
						aria-label={`Remove page ${index + 1}`}
						onclick={() => onremove(pageItem.id)}
						class="flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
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
							<path d="M18 6 6 18" />
							<path d="m6 6 12 12" />
						</svg>
					</button>
				</div>
			</div>

			<!-- Thumbnail preview area (click to toggle selection; Shift+Click for range) -->
			<button
				type="button"
				{disabled}
				title={getItemTooltip(pageItem)}
				onclick={(e) => ontoggleSelect(pageItem.id, e.shiftKey)}
				aria-label={`Toggle selection for page ${index + 1} from ${pageItem.sourceName}`}
				class="relative flex aspect-square w-full cursor-pointer items-center justify-center overflow-hidden bg-slate-100/70 p-2.5 focus:ring-2 focus:ring-indigo-500/40 focus:outline-none focus:ring-inset disabled:cursor-not-allowed"
			>
				{#if pageItem.rotationDelta !== 0}
					<span
						class="pointer-events-none absolute top-1.5 left-1.5 z-10 rounded bg-indigo-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-xs tabular-nums"
					>
						{formatRotation(pageItem.rotationDelta)}
					</span>
				{/if}

				{#if pageItem.kind === 'blank'}
					<div
						style={getBlankSheetStyle(pageItem)}
						class="flex flex-col items-center justify-center rounded-sm border border-dashed border-slate-300 bg-white px-2 text-center shadow-xs"
					>
						<span class="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
							Blank
						</span>
					</div>
				{:else if pageItem.thumbnailStatus === 'ready' && pageItem.thumbnailUrl}
					<img
						src={pageItem.thumbnailUrl}
						alt={pageItem.kind === 'image'
							? pageItem.sourceName
							: `Page ${pageItem.sourcePageIndex + 1} of ${pageItem.sourceName}`}
						draggable="false"
						style="transform: rotate({pageItem.rotationDelta}deg);"
						class="max-h-full max-w-full rounded-sm border border-slate-200/80 bg-white object-contain shadow-xs transition-transform duration-200 {pageItem.kind ===
							'image' && grayscaleImages
							? 'grayscale'
							: ''}"
					/>
				{:else if pageItem.thumbnailStatus === 'error'}
					<div class="flex flex-col items-center gap-1 text-center text-slate-400">
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.75"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-6 w-6 text-amber-500"
							aria-hidden="true"
						>
							<path
								d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"
							/>
							<path d="M12 9v4" />
							<path d="M12 17h.01" />
						</svg>
						<span class="text-[11px] font-medium">Preview unavailable</span>
					</div>
				{:else}
					<div class="flex flex-col items-center gap-2 text-slate-400">
						<div
							class="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-indigo-600"
						></div>
						<span class="text-[11px]">Rendering...</span>
					</div>
				{/if}
			</button>

			<!-- Source file metadata -->
			<div class="border-t border-slate-100 px-2 py-1.5">
				<span
					title={getItemTooltip(pageItem)}
					class="inline-flex w-full items-center justify-between gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset {getBadgeClass(
						pageItem.colorIndex,
						pageItem.kind
					)}"
				>
					<span class="truncate">{pageItem.sourceName}</span>
					<span class="shrink-0 opacity-80 tabular-nums">{getKindTag(pageItem)}</span>
				</span>
			</div>

			<!-- Quick action controls: reorder left/right & rotate -->
			<div
				class="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-1.5 py-1"
			>
				<div class="flex items-center gap-0.5">
					<button
						type="button"
						disabled={disabled || index === 0}
						title="Move left"
						aria-label={`Move page ${index + 1} left`}
						onclick={() => onreorder(index, index - 1)}
						class="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-500 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30"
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
					</button>

					<button
						type="button"
						disabled={disabled || index === pages.length - 1}
						title="Move right"
						aria-label={`Move page ${index + 1} right`}
						onclick={() => onreorder(index, index + 1)}
						class="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-500 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30"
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
							<path d="m9 18 6-6-6-6" />
						</svg>
					</button>
				</div>

				<div class="flex items-center gap-0.5">
					<button
						type="button"
						{disabled}
						title="Rotate 90° counter-clockwise"
						aria-label={`Rotate page ${index + 1} left`}
						onclick={() => onrotate(pageItem.id, -90)}
						class="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-500 transition hover:bg-white hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-30"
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
					</button>

					<button
						type="button"
						{disabled}
						title="Rotate 90° clockwise"
						aria-label={`Rotate page ${index + 1} right`}
						onclick={() => onrotate(pageItem.id, 90)}
						class="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-500 transition hover:bg-white hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-30"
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
					</button>
				</div>
			</div>
		</div>
	{/each}
</div>
