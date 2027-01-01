<script lang="ts">
	import ImageSettingsPanel from './ImageSettingsPanel.svelte';
	import PdfEnhancePanel from './PdfEnhancePanel.svelte';
	import type {
		ExportEnhancements,
		ExportTab,
		ImageLayoutOptions,
		ImageSizeStats,
		PageNumberOptions,
		PdfMetadataOptions,
		SplitMode,
		WatermarkOptions
	} from '../types/pdf';
	import {
		buildEvenRangeString,
		buildHalfSplitRangeString,
		buildOddRangeString,
		type ParsedRangesResult
	} from '../utils/ranges';

	interface Props {
		exportPanelEl?: HTMLElement | undefined;
		exportTab: ExportTab;
		onchangeTab: (tab: ExportTab) => void;
		outputName: string;
		onchangeOutputName: (value: string) => void;
		defaultOutputBaseName: string;
		splitBaseName: string;
		splitZipPreviewName: string;
		splitMode: SplitMode;
		onchangeSplitMode: (mode: SplitMode) => void;
		pagesPerSplit: number;
		onchangePagesPerSplit: (value: number) => void;
		customRanges: string;
		onchangeCustomRanges: (value: string) => void;
		rangePreview: ParsedRangesResult;
		rangeDirty: boolean;
		fixedSplitCount: number;
		pageCount: number;
		selectedCount: number;
		allSourcesReady: boolean;
		isExporting: boolean;
		isCancelling: boolean;
		exportProgress: string | null;
		mergeDisabledReason: string | null;
		splitDisabledReason: string | null;
		onexportMerge: (onlySelected: boolean) => void;
		onexportSplit: () => void;
		oncancelExport: () => void;
		hasImageSources: boolean;
		imageCount: number;
		hasPdfSources: boolean;
		imageLayout: ImageLayoutOptions;
		imageSizeStats: ImageSizeStats;
		imageSettingsOpen: boolean;
		ontoggleImageSettings: () => void;
		onupdateImageLayout: (patch: Partial<ImageLayoutOptions>) => void;
		enhancements: ExportEnhancements;
		enhancePanelOpen: boolean;
		ontoggleEnhancePanel: () => void;
		onupdatePageNumbers: (patch: Partial<PageNumberOptions>) => void;
		onupdateWatermark: (patch: Partial<WatermarkOptions>) => void;
		onupdateMetadata: (patch: Partial<PdfMetadataOptions>) => void;
		onresetEnhancements: () => void;
	}

	let {
		exportPanelEl = $bindable(),
		exportTab,
		onchangeTab,
		outputName,
		onchangeOutputName,
		defaultOutputBaseName,
		splitBaseName,
		splitZipPreviewName,
		splitMode,
		onchangeSplitMode,
		pagesPerSplit,
		onchangePagesPerSplit,
		customRanges,
		onchangeCustomRanges,
		rangePreview,
		rangeDirty,
		fixedSplitCount,
		pageCount,
		selectedCount,
		allSourcesReady,
		isExporting,
		isCancelling,
		exportProgress,
		mergeDisabledReason,
		splitDisabledReason,
		onexportMerge,
		onexportSplit,
		oncancelExport,
		hasImageSources,
		imageCount,
		hasPdfSources,
		imageLayout,
		imageSizeStats,
		imageSettingsOpen,
		ontoggleImageSettings,
		onupdateImageLayout,
		enhancements,
		enhancePanelOpen,
		ontoggleEnhancePanel,
		onupdatePageNumbers,
		onupdateWatermark,
		onupdateMetadata,
		onresetEnhancements
	}: Props = $props();

	let activeEnhancementLabels = $derived.by(() => {
		const labels: string[] = [];
		if (enhancements.pageNumbers.enabled) labels.push('Page Numbers');
		if (enhancements.watermark.enabled && enhancements.watermark.text.trim().length > 0) {
			labels.push('Watermark');
		}
		const hasMeta =
			enhancements.metadata.title.trim().length > 0 ||
			enhancements.metadata.author.trim().length > 0 ||
			enhancements.metadata.subject.trim().length > 0 ||
			enhancements.metadata.keywords.trim().length > 0;
		if (hasMeta) labels.push('Metadata');
		return labels;
	});

	let showRangeError = $derived(pageCount > 0 && Boolean(rangePreview.error) && rangeDirty);

	function handleExportTabKeydown(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		onchangeTab(exportTab === 'merge' ? 'split' : 'merge');
	}

	function handlePagesPerSplitInput(value: number) {
		if (Number.isFinite(value) && value >= 1) {
			onchangePagesPerSplit(Math.floor(value));
		}
	}

	function handlePagesPerSplitBlur(e: FocusEvent) {
		const input = e.currentTarget as HTMLInputElement;
		const parsed = input.valueAsNumber;
		const safe = Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
		input.value = String(safe);
		onchangePagesPerSplit(safe);
	}
</script>

<aside
	bind:this={exportPanelEl}
	id="export-panel"
	class="space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-0.5 lg:pb-1"
>
	<!-- Unified Tabbed Export Panel -->
	<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
		<div
			role="tablist"
			aria-label="Export mode"
			tabindex="-1"
			onkeydown={handleExportTabKeydown}
			class="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
		>
			<button
				id="tab-merge"
				type="button"
				role="tab"
				aria-selected={exportTab === 'merge'}
				aria-controls="panel-merge"
				onclick={() => onchangeTab('merge')}
				class="cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-semibold transition {exportTab ===
				'merge'
					? 'bg-white text-slate-900 shadow-sm'
					: 'text-slate-600 hover:text-slate-900'}"
			>
				Merge PDF
			</button>
			<button
				id="tab-split"
				type="button"
				role="tab"
				aria-selected={exportTab === 'split'}
				aria-controls="panel-split"
				onclick={() => onchangeTab('split')}
				class="cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-semibold transition {exportTab ===
				'split'
					? 'bg-white text-slate-900 shadow-sm'
					: 'text-slate-600 hover:text-slate-900'}"
			>
				Split ZIP
			</button>
		</div>

		{#if exportTab === 'merge'}
			<div id="panel-merge" role="tabpanel" aria-labelledby="tab-merge" class="mt-4 space-y-3.5">
				<p class="text-xs leading-relaxed text-slate-500">
					Exports the current page order, rotations, and settings into one PDF.
				</p>

				<div>
					<label for="output-name" class="mb-1 block text-xs font-medium text-slate-700">
						Output Filename
					</label>
					<div
						class="flex overflow-hidden rounded-lg border border-slate-300 bg-white transition focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20"
					>
						<input
							id="output-name"
							type="text"
							disabled={isExporting}
							value={outputName}
							oninput={(e) => onchangeOutputName(e.currentTarget.value)}
							placeholder={defaultOutputBaseName}
							class="min-w-0 flex-1 border-0 bg-transparent px-3 py-2 text-xs text-slate-900 focus:outline-none disabled:text-slate-400 sm:text-sm"
						/>
						<span
							class="flex shrink-0 items-center border-l border-slate-200 bg-slate-50 px-2.5 font-mono text-xs font-medium text-slate-500"
						>
							.pdf
						</span>
					</div>
				</div>

				{#if activeEnhancementLabels.length > 0}
					<p
						class="rounded-lg bg-indigo-50/70 px-2.5 py-1.5 text-[11px] font-medium text-indigo-700"
					>
						Includes: {activeEnhancementLabels.join(' • ')}
					</p>
				{/if}

				<div class="space-y-2 pt-0.5">
					<button
						type="button"
						disabled={isExporting || !allSourcesReady || pageCount === 0}
						onclick={() => onexportMerge(false)}
						class="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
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
							<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
							<polyline points="7 10 12 15 17 10" />
							<line x1="12" x2="12" y1="15" y2="3" />
						</svg>
						Download PDF ({pageCount}p)
					</button>

					{#if selectedCount > 0}
						<button
							type="button"
							disabled={isExporting || !allSourcesReady}
							onclick={() => onexportMerge(true)}
							class="w-full cursor-pointer rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40"
						>
							Extract Selected Only ({selectedCount}p)
						</button>
					{/if}

					{#if mergeDisabledReason}
						<p class="text-center text-[11px] text-slate-500">{mergeDisabledReason}</p>
					{/if}
				</div>
			</div>
		{:else}
			<div id="panel-split" role="tabpanel" aria-labelledby="tab-split" class="mt-4 space-y-3.5">
				<p class="text-xs leading-relaxed text-slate-500">
					Splits pages in the current grid order into multiple PDFs bundled in one .ZIP.
				</p>

				<div>
					<span class="mb-1.5 block text-xs font-medium text-slate-700">Split Mode</span>
					<div class="grid grid-cols-3 gap-1">
						<button
							type="button"
							disabled={isExporting}
							onclick={() => onchangeSplitMode('single')}
							class="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 {splitMode ===
							'single'
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							1 / PDF
						</button>
						<button
							type="button"
							disabled={isExporting}
							onclick={() => onchangeSplitMode('fixed')}
							class="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 {splitMode ===
							'fixed'
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							Every N
						</button>
						<button
							type="button"
							disabled={isExporting}
							onclick={() => onchangeSplitMode('ranges')}
							class="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 {splitMode ===
							'ranges'
								? 'bg-indigo-600 text-white'
								: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
						>
							Ranges
						</button>
					</div>
				</div>

				{#if splitMode === 'fixed'}
					<div class="flex items-center justify-between gap-2">
						<label for="pages-per-split" class="text-xs font-medium text-slate-700">
							Pages per PDF
						</label>
						<input
							id="pages-per-split"
							type="number"
							min="1"
							max={Math.max(1, pageCount)}
							disabled={isExporting}
							value={pagesPerSplit}
							oninput={(e) => handlePagesPerSplitInput(e.currentTarget.valueAsNumber)}
							onblur={handlePagesPerSplitBlur}
							class="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-center text-xs text-slate-900 tabular-nums focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:text-slate-400"
						/>
					</div>
				{:else if splitMode === 'ranges'}
					<div>
						<div class="mb-1 flex flex-wrap items-center justify-between gap-1">
							<label for="custom-ranges" class="text-xs font-medium text-slate-700">
								Custom Ranges
							</label>
							<div class="flex items-center gap-1">
								<button
									type="button"
									disabled={isExporting || pageCount < 1}
									onclick={() => onchangeCustomRanges(buildOddRangeString(pageCount))}
									class="cursor-pointer rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
								>
									Odd
								</button>
								<button
									type="button"
									disabled={isExporting || pageCount < 2}
									onclick={() => onchangeCustomRanges(buildEvenRangeString(pageCount))}
									class="cursor-pointer rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
								>
									Even
								</button>
								<button
									type="button"
									disabled={isExporting || pageCount < 2}
									onclick={() => onchangeCustomRanges(buildHalfSplitRangeString(pageCount))}
									class="cursor-pointer rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
								>
									Half &amp; Half
								</button>
							</div>
						</div>

						<input
							id="custom-ranges"
							type="text"
							disabled={isExporting}
							value={customRanges}
							oninput={(e) => onchangeCustomRanges(e.currentTarget.value)}
							placeholder="e.g., 1-2, 3, 4-5"
							class="w-full rounded-lg border px-3 py-1.5 font-mono text-xs text-slate-900 focus:ring-2 focus:outline-none disabled:text-slate-400 {showRangeError
								? 'border-red-300 focus:border-red-500 focus:ring-red-500/20'
								: 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-500/20'}"
						/>

						{#if showRangeError && rangePreview.error}
							<p class="mt-1 text-[11px] font-medium text-red-600">{rangePreview.error}</p>
						{:else if pageCount > 0 && rangePreview.error}
							<p class="mt-1 text-[11px] text-slate-500">
								Enter single pages or ranges between 1 and {pageCount}.
							</p>
						{/if}
					</div>
				{/if}

				<div>
					<label for="split-prefix" class="mb-1 block text-xs font-medium text-slate-700">
						Archive Base Name
					</label>
					<div
						class="flex overflow-hidden rounded-lg border border-slate-300 bg-white transition focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20"
					>
						<input
							id="split-prefix"
							type="text"
							disabled={isExporting}
							value={outputName}
							oninput={(e) => onchangeOutputName(e.currentTarget.value)}
							placeholder={splitBaseName}
							class="min-w-0 flex-1 border-0 bg-transparent px-3 py-1.5 text-xs text-slate-900 focus:outline-none disabled:text-slate-400"
						/>
						<span
							class="flex shrink-0 items-center border-l border-slate-200 bg-slate-50 px-2 font-mono text-[11px] font-medium text-slate-500"
						>
							-split.zip
						</span>
					</div>
				</div>

				<!-- Output Summary Pill -->
				<div class="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
					{#if splitMode === 'single'}
						Creates <strong class="text-slate-900 tabular-nums">{pageCount}</strong> separate PDF
						file{pageCount === 1 ? '' : 's'} (1 page each).
					{:else if splitMode === 'fixed'}
						Creates <strong class="text-slate-900 tabular-nums">{fixedSplitCount}</strong> PDF file{fixedSplitCount ===
						1
							? ''
							: 's'} (up to {Math.max(1, Math.floor(pagesPerSplit || 1))}p each).
					{:else if !rangePreview.error}
						Creates <strong class="text-slate-900 tabular-nums">
							{rangePreview.groups.length}
						</strong>
						PDF file{rangePreview.groups.length === 1 ? '' : 's'} from your ranges.
					{:else}
						Enter valid ranges between 1 and {pageCount}.
					{/if}
					<span class="mt-0.5 block truncate font-mono text-[10px] text-slate-400">
						{splitZipPreviewName}
					</span>
				</div>

				{#if activeEnhancementLabels.length > 0}
					<p
						class="rounded-lg bg-indigo-50/70 px-2.5 py-1.5 text-[11px] font-medium text-indigo-700"
					>
						Includes: {activeEnhancementLabels.join(' • ')}
					</p>
				{/if}

				<div class="space-y-1.5">
					<button
						type="button"
						disabled={isExporting ||
							!allSourcesReady ||
							pageCount === 0 ||
							(splitMode === 'ranges' && Boolean(rangePreview.error))}
						onclick={onexportSplit}
						class="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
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
							<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
							<polyline points="7 10 12 15 17 10" />
							<line x1="12" x2="12" y1="15" y2="3" />
						</svg>
						Download Split (.ZIP)
					</button>

					{#if splitDisabledReason}
						<p class="text-center text-[11px] text-slate-500">{splitDisabledReason}</p>
					{/if}
				</div>
			</div>
		{/if}

		{#if isExporting}
			<div
				class="mt-3.5 flex items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2.5 text-xs font-medium text-indigo-800"
			>
				<div class="flex min-w-0 items-center gap-2">
					<span
						class="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600"
						aria-hidden="true"
					></span>
					<span class="truncate">{exportProgress ?? 'Processing...'}</span>
				</div>
				<button
					type="button"
					disabled={isCancelling}
					onclick={oncancelExport}
					class="shrink-0 cursor-pointer rounded-md border border-indigo-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
				>
					{isCancelling ? 'Cancelling...' : 'Cancel'}
				</button>
			</div>
		{/if}
	</div>

	<!-- Collapsible Image Page Settings -->
	{#if hasImageSources}
		<ImageSettingsPanel
			{imageCount}
			{hasPdfSources}
			{imageLayout}
			sizeStats={imageSizeStats}
			open={imageSettingsOpen}
			disabled={isExporting}
			ontoggleOpen={ontoggleImageSettings}
			onupdate={onupdateImageLayout}
		/>
	{/if}

	<!-- Collapsible PDF Enhancements (Page Numbers, Watermark, Metadata) -->
	<PdfEnhancePanel
		{enhancements}
		totalPages={pageCount}
		open={enhancePanelOpen}
		disabled={isExporting}
		ontoggleOpen={ontoggleEnhancePanel}
		{onupdatePageNumbers}
		{onupdateWatermark}
		{onupdateMetadata}
		onreset={onresetEnhancements}
	/>
</aside>
