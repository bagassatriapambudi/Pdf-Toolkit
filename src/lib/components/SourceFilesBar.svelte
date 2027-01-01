<script lang="ts">
	import type { ImageQualityMode, SourcePdfMeta } from '../types/pdf';
	import { formatBytes, getBadgeClass } from '../utils/format';

	interface Props {
		sources: SourcePdfMeta[];
		registeredSourceIds: string[];
		totalPages: number;
		blankPageCount: number;
		allSourcesReady: boolean;
		showSourceList: boolean;
		imageQuality: ImageQualityMode;
		disabled?: boolean;
		ontoggleList: () => void;
		onaddFiles: () => void;
		onopenInsertBlank: () => void;
		onsortSources: (direction: 'asc' | 'desc') => void;
		onselectSource: (sourceId: string) => void;
		onremoveSource: (sourceId: string) => void;
		onselectBlank: () => void;
		onremoveBlank: () => void;
		onclearAll: () => void;
	}

	let {
		sources,
		registeredSourceIds,
		totalPages,
		blankPageCount,
		allSourcesReady,
		showSourceList,
		imageQuality,
		disabled = false,
		ontoggleList,
		onaddFiles,
		onopenInsertBlank,
		onsortSources,
		onselectSource,
		onremoveSource,
		onselectBlank,
		onremoveBlank,
		onclearAll
	}: Props = $props();

	function getSourceCountLabel(src: SourcePdfMeta): string {
		if (src.kind === 'image') return 'img';
		return src.pageCount > 0 ? `${src.pageCount}p` : '...';
	}

	function getSourceSizeLabel(src: SourcePdfMeta): string {
		if (src.kind === 'image' && imageQuality !== 'original' && src.compactSize !== undefined) {
			return imageQuality === 'small'
				? `~${formatBytes(src.compactSize)}`
				: formatBytes(src.compactSize);
		}
		return formatBytes(src.size);
	}

	function getSourceChipTooltip(src: SourcePdfMeta): string {
		if (src.kind === 'image' && imageQuality === 'small') {
			return `Click to select "${src.name}" (Small / Email re-encodes further on export)`;
		}
		return `Click to select all pages from "${src.name}"`;
	}
</script>

<div class="rounded-xl border border-slate-200 bg-white shadow-sm">
	<div class="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			<span class="text-sm font-bold text-slate-900 tabular-nums">
				{totalPages} page{totalPages === 1 ? '' : 's'}
			</span>
			<span class="text-xs text-slate-400">•</span>
			<span class="text-xs font-medium text-slate-600 tabular-nums">
				{sources.length} source file{sources.length === 1 ? '' : 's'}
			</span>
			{#if blankPageCount > 0}
				<span class="text-xs text-slate-400">•</span>
				<span class="text-xs font-medium text-slate-500 tabular-nums">
					{blankPageCount} blank
				</span>
			{/if}

			{#if sources.length > 0 && !allSourcesReady}
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20"
				>
					<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500"></span>
					Preparing...
				</span>
			{:else}
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20"
				>
					<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
					Ready
				</span>
			{/if}
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				aria-expanded={showSourceList}
				onclick={ontoggleList}
				class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
			>
				<span>{showSourceList ? 'Hide Files' : 'Show Files'}</span>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-3.5 w-3.5 transition-transform {showSourceList ? 'rotate-180' : ''}"
					aria-hidden="true"
				>
					<path d="m6 9 6 6 6-6" />
				</svg>
			</button>

			<button
				type="button"
				{disabled}
				onclick={onopenInsertBlank}
				class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-3.5 w-3.5 text-slate-500"
					aria-hidden="true"
				>
					<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
					<path d="M14 2v4a2 2 0 0 0 2 2h4" />
					<path d="M12 11v6" />
					<path d="M9 14h6" />
				</svg>
				Insert Blank
			</button>

			<button
				type="button"
				{disabled}
				onclick={onaddFiles}
				class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-3.5 w-3.5"
					aria-hidden="true"
				>
					<path d="M5 12h14" />
					<path d="M12 5v14" />
				</svg>
				Add PDF / Images
			</button>

			<button
				type="button"
				{disabled}
				onclick={onclearAll}
				class="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
			>
				Clear All
			</button>
		</div>
	</div>

	{#if showSourceList}
		<div class="border-t border-slate-100 bg-slate-50/50 px-4 py-2.5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex max-h-24 flex-1 flex-wrap gap-2 overflow-y-auto">
					{#each sources as src (src.id)}
						<div
							class="inline-flex max-w-full items-center rounded-lg text-xs font-medium ring-1 ring-inset {getBadgeClass(
								src.colorIndex
							)}"
						>
							<button
								type="button"
								{disabled}
								title={getSourceChipTooltip(src)}
								onclick={() => onselectSource(src.id)}
								class="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-l-lg py-1 pr-1 pl-2.5 transition hover:bg-black/5 disabled:cursor-not-allowed"
							>
								{#if !registeredSourceIds.includes(src.id)}
									<span
										class="h-2 w-2 shrink-0 animate-pulse rounded-full bg-current opacity-60"
										aria-hidden="true"
									></span>
								{/if}
								<span class="max-w-44 truncate">{src.name}</span>
								<span class="shrink-0 tabular-nums opacity-75">
									{getSourceCountLabel(src)} • {getSourceSizeLabel(src)}
								</span>
							</button>
							<button
								type="button"
								{disabled}
								aria-label={`Remove ${src.name}`}
								title="Remove file"
								onclick={() => onremoveSource(src.id)}
								class="mr-1 cursor-pointer rounded p-0.5 opacity-70 transition hover:bg-black/10 hover:opacity-100 disabled:cursor-not-allowed"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									class="h-3 w-3"
									aria-hidden="true"
								>
									<path d="M18 6 6 18" />
									<path d="m6 6 12 12" />
								</svg>
							</button>
						</div>
					{/each}

					{#if blankPageCount > 0}
						<div
							class="inline-flex items-center rounded-lg text-xs font-medium ring-1 ring-inset {getBadgeClass(
								0,
								'blank'
							)}"
						>
							<button
								type="button"
								{disabled}
								title="Click to select all blank pages"
								onclick={onselectBlank}
								class="inline-flex cursor-pointer items-center gap-1.5 rounded-l-lg py-1 pr-1 pl-2.5 transition hover:bg-black/5 disabled:cursor-not-allowed"
							>
								<span>Blank pages</span>
								<span class="tabular-nums opacity-75">{blankPageCount}p</span>
							</button>
							<button
								type="button"
								{disabled}
								aria-label="Remove all blank pages"
								title="Remove all blank pages"
								onclick={onremoveBlank}
								class="mr-1 cursor-pointer rounded p-0.5 opacity-70 transition hover:bg-black/10 hover:opacity-100 disabled:cursor-not-allowed"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									class="h-3 w-3"
									aria-hidden="true"
								>
									<path d="M18 6 6 18" />
									<path d="m6 6 12 12" />
								</svg>
							</button>
						</div>
					{/if}
				</div>

				{#if sources.length > 1}
					<div class="flex shrink-0 items-center gap-1">
						<span class="text-[11px] font-medium text-slate-400">Sort:</span>
						<button
							type="button"
							{disabled}
							title="Sort pages by filename A to Z"
							onclick={() => onsortSources('asc')}
							class="cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
						>
							A→Z
						</button>
						<button
							type="button"
							{disabled}
							title="Sort pages by filename Z to A"
							onclick={() => onsortSources('desc')}
							class="cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
						>
							Z→A
						</button>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>
