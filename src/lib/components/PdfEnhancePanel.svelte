<script lang="ts">
	import type {
		ExportEnhancements,
		PageNumberColor,
		PageNumberFormat,
		PageNumberOptions,
		PageNumberPosition,
		PdfMetadataOptions,
		WatermarkAngle,
		WatermarkColor,
		WatermarkOptions
	} from '../types/pdf';

	type EnhanceTab = 'numbers' | 'watermark' | 'metadata';

	interface Props {
		enhancements: ExportEnhancements;
		totalPages: number;
		open: boolean;
		disabled?: boolean;
		ontoggleOpen: () => void;
		onupdatePageNumbers: (patch: Partial<PageNumberOptions>) => void;
		onupdateWatermark: (patch: Partial<WatermarkOptions>) => void;
		onupdateMetadata: (patch: Partial<PdfMetadataOptions>) => void;
		onreset: () => void;
	}

	let {
		enhancements,
		totalPages,
		open,
		disabled = false,
		ontoggleOpen,
		onupdatePageNumbers,
		onupdateWatermark,
		onupdateMetadata,
		onreset
	}: Props = $props();

	let activeTab = $state<EnhanceTab>('numbers');

	const enhanceTabs: { id: EnhanceTab; label: string }[] = [
		{ id: 'numbers', label: 'Numbers' },
		{ id: 'watermark', label: 'Watermark' },
		{ id: 'metadata', label: 'Metadata' }
	];

	const positionOptions: { value: PageNumberPosition; label: string }[] = [
		{ value: 'top-left', label: 'Top L' },
		{ value: 'top-center', label: 'Top C' },
		{ value: 'top-right', label: 'Top R' },
		{ value: 'bottom-left', label: 'Bot L' },
		{ value: 'bottom-center', label: 'Bot C' },
		{ value: 'bottom-right', label: 'Bot R' }
	];

	const formatOptions: { value: PageNumberFormat; label: string }[] = [
		{ value: 'number', label: '1' },
		{ value: 'x-of-y', label: '1 / 5' },
		{ value: 'page-x-of-y', label: 'Page 1 of 5' }
	];

	const pageNumberColorOptions: { value: PageNumberColor; label: string }[] = [
		{ value: 'slate', label: 'Slate' },
		{ value: 'black', label: 'Black' },
		{ value: 'gray', label: 'Gray' }
	];

	const watermarkAngleOptions: { value: WatermarkAngle; label: string }[] = [
		{ value: -45, label: 'Diagonal (-45°)' },
		{ value: 0, label: 'Horizontal (0°)' }
	];

	const watermarkColorOptions: { value: WatermarkColor; label: string }[] = [
		{ value: 'gray', label: 'Gray' },
		{ value: 'red', label: 'Red' },
		{ value: 'indigo', label: 'Indigo' },
		{ value: 'slate', label: 'Slate' }
	];

	const watermarkPresets = ['CONFIDENTIAL', 'DRAFT', 'COPY', 'INTERNAL'];

	let hasMetadata = $derived(
		enhancements.metadata.title.trim().length > 0 ||
			enhancements.metadata.author.trim().length > 0 ||
			enhancements.metadata.subject.trim().length > 0 ||
			enhancements.metadata.keywords.trim().length > 0
	);

	let hasWatermarkActive = $derived(
		enhancements.watermark.enabled && enhancements.watermark.text.trim().length > 0
	);

	let activeCount = $derived(
		(enhancements.pageNumbers.enabled ? 1 : 0) +
			(hasWatermarkActive ? 1 : 0) +
			(hasMetadata ? 1 : 0)
	);

	let summaryText = $derived.by(() => {
		const activeLabels: string[] = [];
		if (enhancements.pageNumbers.enabled) activeLabels.push('Page #');
		if (hasWatermarkActive) activeLabels.push('Watermark');
		if (hasMetadata) activeLabels.push('Metadata');
		return activeLabels.length > 0
			? activeLabels.join(' • ')
			: 'Optional page numbers, watermark & metadata';
	});

	let pageNumberPreview = $derived.by(() => {
		const start = Math.max(
			1,
			Math.floor(Number.isFinite(enhancements.pageNumbers.startAt) ? enhancements.pageNumbers.startAt : 1)
		);
		const effectiveCount = Math.max(1, totalPages || 5);
		const total = Math.max(
			start,
			start + (enhancements.pageNumbers.skipFirst ? effectiveCount - 2 : effectiveCount - 1)
		);
		let core: string;
		if (enhancements.pageNumbers.format === 'number') {
			core = String(start);
		} else if (enhancements.pageNumbers.format === 'page-x-of-y') {
			core = `Page ${start} of ${total}`;
		} else {
			core = `${start} / ${total}`;
		}
		const prefix = enhancements.pageNumbers.prefix.trim();
		return prefix ? `${prefix} ${core}` : core;
	});

	function isTabActive(id: EnhanceTab): boolean {
		if (id === 'numbers') return enhancements.pageNumbers.enabled;
		if (id === 'watermark') return hasWatermarkActive;
		return hasMetadata;
	}

	function handleStartAtInput(value: number) {
		if (Number.isFinite(value) && value >= 1) {
			onupdatePageNumbers({ startAt: Math.floor(value) });
		}
	}

	function handleStartAtBlur(e: FocusEvent) {
		const input = e.currentTarget as HTMLInputElement;
		const parsed = input.valueAsNumber;
		const safe = Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
		input.value = String(safe);
		onupdatePageNumbers({ startAt: safe });
	}

	function handleTabKeydown(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		const currentIndex = enhanceTabs.findIndex((t) => t.id === activeTab);
		const offset = e.key === 'ArrowRight' ? 1 : -1;
		const nextIndex = (currentIndex + offset + enhanceTabs.length) % enhanceTabs.length;
		activeTab = enhanceTabs[nextIndex].id;
	}
</script>

<div class="rounded-xl border border-slate-200 bg-white shadow-sm">
	<button
		type="button"
		aria-expanded={open}
		aria-controls="pdf-enhance-body"
		onclick={ontoggleOpen}
		class="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left"
	>
		<div class="min-w-0">
			<div class="flex flex-wrap items-center gap-1.5">
				<h3 class="text-xs font-bold tracking-wide text-slate-800 uppercase">PDF Enhancements</h3>
				{#if activeCount > 0}
					<span
						class="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20 tabular-nums"
					>
						{activeCount} active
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
		<div id="pdf-enhance-body" class="space-y-3.5 border-t border-slate-100 px-4 pt-3 pb-4">
			<!-- Sub-tabs -->
			<div
				role="tablist"
				aria-label="PDF enhancement options"
				tabindex="-1"
				onkeydown={handleTabKeydown}
				class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1"
			>
				{#each enhanceTabs as tab (tab.id)}
					<button
						id={`enhance-tab-${tab.id}`}
						type="button"
						role="tab"
						aria-selected={activeTab === tab.id}
						aria-controls={`enhance-panel-${tab.id}`}
						onclick={() => (activeTab = tab.id)}
						class="inline-flex cursor-pointer items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition {activeTab ===
						tab.id
							? 'bg-white text-slate-900 shadow-sm'
							: 'text-slate-600 hover:text-slate-900'}"
					>
						<span>{tab.label}</span>
						{#if isTabActive(tab.id)}
							<span class="h-1.5 w-1.5 rounded-full bg-indigo-500" aria-hidden="true"></span>
						{/if}
					</button>
				{/each}
			</div>

			{#if activeTab === 'numbers'}
				<div
					id="enhance-panel-numbers"
					role="tabpanel"
					aria-labelledby="enhance-tab-numbers"
					class="space-y-3"
				>
					<label
						for="page-numbers-enabled"
						class="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
					>
						<span class="text-xs font-medium text-slate-700">Add page numbers on export</span>
						<input
							id="page-numbers-enabled"
							type="checkbox"
							{disabled}
							checked={enhancements.pageNumbers.enabled}
							onchange={(e) => onupdatePageNumbers({ enabled: e.currentTarget.checked })}
							class="h-4 w-4 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed"
						/>
					</label>

					{#if enhancements.pageNumbers.enabled}
						<div>
							<span class="mb-1.5 block text-xs font-medium text-slate-700">Position</span>
							<div class="grid grid-cols-3 gap-1">
								{#each positionOptions as opt (opt.value)}
									<button
										type="button"
										{disabled}
										onclick={() => onupdatePageNumbers({ position: opt.value })}
										class="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 {enhancements
											.pageNumbers.position === opt.value
											? 'bg-indigo-600 text-white'
											: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
									>
										{opt.label}
									</button>
								{/each}
							</div>
						</div>

						<div>
							<span class="mb-1.5 block text-xs font-medium text-slate-700">Format</span>
							<div class="grid grid-cols-3 gap-1">
								{#each formatOptions as opt (opt.value)}
									<button
										type="button"
										{disabled}
										onclick={() => onupdatePageNumbers({ format: opt.value })}
										class="cursor-pointer rounded-lg px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50 {enhancements
											.pageNumbers.format === opt.value
											? 'bg-indigo-600 text-white'
											: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
									>
										{opt.label}
									</button>
								{/each}
							</div>
						</div>

						<div class="grid grid-cols-[minmax(0,1fr)_76px] gap-2">
							<div>
								<label for="page-number-prefix" class="mb-1 block text-xs font-medium text-slate-700">
									Prefix (optional)
								</label>
								<input
									id="page-number-prefix"
									type="text"
									{disabled}
									value={enhancements.pageNumbers.prefix}
									oninput={(e) => onupdatePageNumbers({ prefix: e.currentTarget.value })}
									placeholder="e.g., Sec A -"
									class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:text-slate-400"
								/>
							</div>

							<div>
								<label for="page-number-start" class="mb-1 block text-xs font-medium text-slate-700">
									Start at
								</label>
								<input
									id="page-number-start"
									type="number"
									min="1"
									{disabled}
									value={enhancements.pageNumbers.startAt}
									oninput={(e) => handleStartAtInput(e.currentTarget.valueAsNumber)}
									onblur={handleStartAtBlur}
									class="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-center text-xs text-slate-900 tabular-nums focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:text-slate-400"
								/>
							</div>
						</div>

						<div class="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5">
							<div>
								<label
									for="page-number-size"
									class="mb-1 flex items-center justify-between text-xs font-medium text-slate-700"
								>
									<span>Font Size</span>
									<span class="font-normal text-slate-500 tabular-nums">
										{enhancements.pageNumbers.fontSize} pt
									</span>
								</label>
								<input
									id="page-number-size"
									type="range"
									min="6"
									max="36"
									step="1"
									{disabled}
									value={enhancements.pageNumbers.fontSize}
									oninput={(e) =>
										onupdatePageNumbers({ fontSize: e.currentTarget.valueAsNumber })}
									class="w-full cursor-pointer accent-indigo-600 disabled:cursor-not-allowed"
								/>
							</div>

							<div class="flex gap-1">
								{#each pageNumberColorOptions as opt (opt.value)}
									<button
										type="button"
										{disabled}
										onclick={() => onupdatePageNumbers({ color: opt.value })}
										class="cursor-pointer rounded-md px-2 py-1 text-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 {enhancements
											.pageNumbers.color === opt.value
											? 'bg-indigo-600 text-white'
											: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
									>
										{opt.label}
									</button>
								{/each}
							</div>
						</div>

						<label
							for="page-numbers-skip-first"
							class="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
						>
							<input
								id="page-numbers-skip-first"
								type="checkbox"
								{disabled}
								checked={enhancements.pageNumbers.skipFirst}
								onchange={(e) => onupdatePageNumbers({ skipFirst: e.currentTarget.checked })}
								class="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed"
							/>
							<span>Skip first page (cover)</span>
						</label>

						<div class="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
							Label preview: <strong class="font-mono text-slate-900">{pageNumberPreview}</strong>
						</div>
					{/if}
				</div>
			{:else if activeTab === 'watermark'}
				<div
					id="enhance-panel-watermark"
					role="tabpanel"
					aria-labelledby="enhance-tab-watermark"
					class="space-y-3"
				>
					<label
						for="watermark-enabled"
						class="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
					>
						<span class="text-xs font-medium text-slate-700">Apply text watermark on export</span>
						<input
							id="watermark-enabled"
							type="checkbox"
							{disabled}
							checked={enhancements.watermark.enabled}
							onchange={(e) => onupdateWatermark({ enabled: e.currentTarget.checked })}
							class="h-4 w-4 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed"
						/>
					</label>

					{#if enhancements.watermark.enabled}
						<div>
							<label for="watermark-text" class="mb-1 block text-xs font-medium text-slate-700">
								Watermark Text
							</label>
							<input
								id="watermark-text"
								type="text"
								{disabled}
								value={enhancements.watermark.text}
								oninput={(e) => onupdateWatermark({ text: e.currentTarget.value })}
								placeholder="CONFIDENTIAL"
								class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:text-slate-400"
							/>
							<div class="mt-1.5 flex flex-wrap gap-1">
								{#each watermarkPresets as preset (preset)}
									<button
										type="button"
										{disabled}
										onclick={() => onupdateWatermark({ text: preset })}
										class="cursor-pointer rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
									>
										{preset}
									</button>
								{/each}
							</div>
							{#if !enhancements.watermark.text.trim()}
								<p class="mt-1 text-[10px] font-medium text-amber-700">
									Enter text above to draw the watermark on export.
								</p>
							{/if}
						</div>

						<div>
							<span class="mb-1.5 block text-xs font-medium text-slate-700">Angle</span>
							<div class="grid grid-cols-2 gap-1.5">
								{#each watermarkAngleOptions as opt (opt.value)}
									<button
										type="button"
										{disabled}
										onclick={() => onupdateWatermark({ angle: opt.value })}
										class="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 {enhancements
											.watermark.angle === opt.value
											? 'bg-indigo-600 text-white'
											: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
									>
										{opt.label}
									</button>
								{/each}
							</div>
						</div>

						<div>
							<span class="mb-1.5 block text-xs font-medium text-slate-700">Color</span>
							<div class="grid grid-cols-4 gap-1">
								{#each watermarkColorOptions as opt (opt.value)}
									<button
										type="button"
										{disabled}
										onclick={() => onupdateWatermark({ color: opt.value })}
										class="cursor-pointer rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 {enhancements
											.watermark.color === opt.value
											? 'bg-indigo-600 text-white'
											: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
									>
										{opt.label}
									</button>
								{/each}
							</div>
						</div>

						<div class="grid grid-cols-2 gap-3">
							<div>
								<label
									for="watermark-opacity"
									class="mb-1 flex items-center justify-between text-xs font-medium text-slate-700"
								>
									<span>Opacity</span>
									<span class="font-normal text-slate-500 tabular-nums">
										{Math.round(enhancements.watermark.opacity * 100)}%
									</span>
								</label>
								<input
									id="watermark-opacity"
									type="range"
									min="0.05"
									max="0.9"
									step="0.05"
									{disabled}
									value={enhancements.watermark.opacity}
									oninput={(e) => onupdateWatermark({ opacity: e.currentTarget.valueAsNumber })}
									class="w-full cursor-pointer accent-indigo-600 disabled:cursor-not-allowed"
								/>
							</div>

							<div>
								<label
									for="watermark-size"
									class="mb-1 flex items-center justify-between text-xs font-medium text-slate-700"
								>
									<span>Size</span>
									<span class="font-normal text-slate-500 tabular-nums">
										{enhancements.watermark.fontSize} pt
									</span>
								</label>
								<input
									id="watermark-size"
									type="range"
									min="16"
									max="120"
									step="2"
									{disabled}
									value={enhancements.watermark.fontSize}
									oninput={(e) => onupdateWatermark({ fontSize: e.currentTarget.valueAsNumber })}
									class="w-full cursor-pointer accent-indigo-600 disabled:cursor-not-allowed"
								/>
							</div>
						</div>

						<p class="text-[10px] leading-relaxed text-slate-400">
							Non-Latin or emoji characters are replaced with <code>?</code> for standard PDF fonts.
						</p>
					{/if}
				</div>
			{:else}
				<div
					id="enhance-panel-metadata"
					role="tabpanel"
					aria-labelledby="enhance-tab-metadata"
					class="space-y-2.5"
				>
					<div>
						<label for="meta-title" class="mb-1 block text-xs font-medium text-slate-700">
							Title
						</label>
						<input
							id="meta-title"
							type="text"
							{disabled}
							value={enhancements.metadata.title}
							oninput={(e) => onupdateMetadata({ title: e.currentTarget.value })}
							placeholder="Document title"
							class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:text-slate-400"
						/>
					</div>

					<div>
						<label for="meta-author" class="mb-1 block text-xs font-medium text-slate-700">
							Author
						</label>
						<input
							id="meta-author"
							type="text"
							{disabled}
							value={enhancements.metadata.author}
							oninput={(e) => onupdateMetadata({ author: e.currentTarget.value })}
							placeholder="Author name"
							class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:text-slate-400"
						/>
					</div>

					<div>
						<label for="meta-subject" class="mb-1 block text-xs font-medium text-slate-700">
							Subject
						</label>
						<input
							id="meta-subject"
							type="text"
							{disabled}
							value={enhancements.metadata.subject}
							oninput={(e) => onupdateMetadata({ subject: e.currentTarget.value })}
							placeholder="Brief description"
							class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:text-slate-400"
						/>
					</div>

					<div>
						<label for="meta-keywords" class="mb-1 block text-xs font-medium text-slate-700">
							Keywords
						</label>
						<input
							id="meta-keywords"
							type="text"
							{disabled}
							value={enhancements.metadata.keywords}
							oninput={(e) => onupdateMetadata({ keywords: e.currentTarget.value })}
							placeholder="report, 2027, draft"
							class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:text-slate-400"
						/>
					</div>

					<p class="text-[10px] leading-relaxed text-slate-400">
						Applied to exported PDFs (or each file in split ZIP). Empty fields are omitted.
					</p>
				</div>
			{/if}

			{#if activeCount > 0}
				<div class="flex justify-end border-t border-slate-100 pt-2">
					<button
						type="button"
						{disabled}
						onclick={onreset}
						class="cursor-pointer text-[11px] font-medium text-slate-500 transition hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
					>
						Reset enhancements
					</button>
				</div>
			{/if}
		</div>
	{/if}
</div>
