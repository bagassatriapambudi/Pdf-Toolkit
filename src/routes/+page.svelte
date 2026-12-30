<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import PageGrid from '../lib/components/PageGrid.svelte';
	import { renderPdfThumbnails } from '../lib/utils/pdfPreview';
	import { isImageFile, prepareImageForPdf } from '../lib/utils/imagePrep';
	import {
		DEFAULT_IMAGE_LAYOUT,
		SOURCE_BADGE_STYLES,
		type ImageFitMode,
		type ImageLayoutOptions,
		type ImageMargin,
		type ImageOrientation,
		type ImagePageSize,
		type PdfPageItem,
		type PdfWorkerResponse,
		type SourcePdfMeta,
		type SplitGroupSpec,
		type WorkerPageSpec
	} from '../lib/types/pdf';

	type SplitMode = 'single' | 'fixed' | 'ranges';
	type ExportTab = 'merge' | 'split';

	let worker: Worker | null = null;
	// Non-reactive map used solely for imperative AbortController tracking
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const previewControllers = new Map<string, AbortController>();
	let dragDepth = 0;

	let sources = $state<SourcePdfMeta[]>([]);
	let registeredSourceIds = $state<string[]>([]);
	let pages = $state<PdfPageItem[]>([]);
	let nextColorIndex = 0;

	let isDraggingFiles = $state(false);
	let isExporting = $state(false);
	let exportProgress = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);

	let exportTab = $state<ExportTab>('merge');
	let showSourceList = $state(true);
	let imageSettingsOpen = $state(true);

	let outputName = $state('');
	let splitMode = $state<SplitMode>('single');
	let pagesPerSplit = $state(2);
	let customRanges = $state('1-2, 3-4');

	let imageLayout = $state<ImageLayoutOptions>({ ...DEFAULT_IMAGE_LAYOUT });

	// Leave confirmation modal state
	let showLeaveModal = $state(false);
	let pendingTarget = $state<URL | null>(null);
	let bypassLeaveGuard = false;

	let fileInputEl: HTMLInputElement | undefined = $state();
	let exportPanelEl: HTMLElement | undefined = $state();

	let selectedPages = $derived(pages.filter((p) => p.selected));
	let allSelected = $derived(pages.length > 0 && selectedPages.length === pages.length);
	let allSourcesReady = $derived(
		sources.length > 0 && sources.every((s) => registeredSourceIds.includes(s.id))
	);
	let hasWorkspaceData = $derived(sources.length > 0 || pages.length > 0);

	let imageSources = $derived(sources.filter((s) => s.kind === 'image'));
	let hasImageSources = $derived(imageSources.length > 0);
	let hasPdfSources = $derived(sources.some((s) => s.kind === 'pdf'));

	let imageSizeStats = $derived.by(() => {
		let originalTotal = 0;
		let compactTotal = 0;
		let readyCount = 0;

		for (const src of imageSources) {
			if (src.compactSize !== undefined) {
				originalTotal += src.size;
				compactTotal += src.compactSize;
				readyCount++;
			}
		}

		const savedBytes = Math.max(0, originalTotal - compactTotal);
		const savedPercent = originalTotal > 0 ? Math.round((savedBytes / originalTotal) * 100) : 0;

		return { originalTotal, compactTotal, savedBytes, savedPercent, readyCount };
	});

	let defaultOutputName = $derived.by(() => {
		if (sources.length === 0) return 'merged.pdf';
		if (sources.length === 1) {
			const base = stripSupportedExt(sources[0].name);
			return sources[0].kind === 'image' ? `${base}.pdf` : `${base}-organized.pdf`;
		}
		if (!hasPdfSources) return `images-${pages.length}-pages.pdf`;
		return `merged-${sources.length}-files.pdf`;
	});

	let defaultOutputBaseName = $derived(stripSupportedExt(defaultOutputName));

	let splitBaseName = $derived(
		stripSupportedExt(outputName.trim() || (sources.length === 1 ? sources[0].name : 'pdf'))
	);
	let splitZipPreviewName = $derived(`${splitBaseName}-split.zip`);

	let fixedSplitCount = $derived(
		pages.length === 0 ? 0 : Math.ceil(pages.length / Math.max(1, Math.floor(pagesPerSplit || 1)))
	);

	let rangePreview = $derived.by(() => {
		if (splitMode !== 'ranges' || pages.length === 0) {
			return { groups: [] as number[][], error: null as string | null };
		}
		return parseCustomRanges(customRanges, pages.length);
	});

	let mergeDisabledReason = $derived.by(() => {
		if (isExporting) return null;
		if (sources.length > 0 && !allSourcesReady) return 'Preparing files in browser…';
		if (pages.length === 0) return 'Add at least one page to export.';
		return null;
	});

	let splitDisabledReason = $derived.by(() => {
		if (isExporting) return null;
		if (sources.length > 0 && !allSourcesReady) return 'Preparing files in browser…';
		if (pages.length === 0) return 'Add at least one page to split.';
		if (splitMode === 'ranges' && rangePreview.error) return 'Fix custom page ranges above.';
		return null;
	});

	onMount(() => {
		worker = new Worker(new URL('../lib/workers/pdf.worker.ts', import.meta.url), {
			type: 'module'
		});

		worker.onmessage = (event: MessageEvent<PdfWorkerResponse>) => {
			const msg = event.data;

			switch (msg.type) {
				case 'source-registered': {
					if (!registeredSourceIds.includes(msg.sourceId)) {
						registeredSourceIds = [...registeredSourceIds, msg.sourceId];
					}
					break;
				}
				case 'source-removed':
				case 'reset-done': {
					break;
				}
				case 'progress': {
					exportProgress = msg.label;
					break;
				}
				case 'export-ready': {
					isExporting = false;
					exportProgress = null;
					downloadArrayBuffer(msg.buffer, msg.filename, msg.mimeType);
					statusMessage =
						msg.mimeType === 'application/zip'
							? `Exported ${msg.fileCount} PDF files (${msg.pageCount} pages) as ${msg.filename}.`
							: `Exported ${msg.pageCount} page(s) as ${msg.filename}.`;
					break;
				}
				case 'error': {
					if (msg.sourceId) {
						cleanupSource(msg.sourceId, false);
					}
					isExporting = false;
					exportProgress = null;
					errorMessage = msg.error;
					break;
				}
			}
		};
	});

	onDestroy(() => {
		worker?.terminate();
		for (const controller of previewControllers.values()) {
			controller.abort();
		}
		previewControllers.clear();
		revokeThumbnails(pages);
	});

	// Guard against accidental page reload or route navigation when files are loaded
	beforeNavigate(({ to, willUnload, cancel }) => {
		if (bypassLeaveGuard || !hasWorkspaceData) return;

		if (willUnload) {
			cancel();
			return;
		}

		if (to && to.url.pathname !== page.url.pathname) {
			cancel();
			pendingTarget = to.url;
			showLeaveModal = true;
		}
	});

	function cancelLeave() {
		showLeaveModal = false;
		pendingTarget = null;
	}

	async function confirmLeave() {
		const target = pendingTarget;
		showLeaveModal = false;
		pendingTarget = null;
		if (!target) return;

		bypassLeaveGuard = true;
		try {
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(target);
		} finally {
			bypassLeaveGuard = false;
		}
	}

	function handleModalKeydown(e: KeyboardEvent) {
		if (showLeaveModal && e.key === 'Escape') {
			cancelLeave();
		}
	}

	function scrollToExport() {
		exportPanelEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function stripSupportedExt(name: string): string {
		return name.replace(/\.(pdf|jpe?g|png|webp|avif|gif|bmp)$/i, '').trim() || 'document';
	}

	function formatBytes(bytes: number): string {
		if (bytes === 0) return '0 B';
		const k = 1024;
		const sizes = ['B', 'KB', 'MB', 'GB'];
		const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
		return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
	}

	function getBadgeClass(colorIndex: number): string {
		return SOURCE_BADGE_STYLES[colorIndex % SOURCE_BADGE_STYLES.length];
	}

	function revokeThumbnails(targetPages: PdfPageItem[]) {
		for (const item of targetPages) {
			if (item.thumbnailUrl) {
				URL.revokeObjectURL(item.thumbnailUrl);
			}
		}
	}

	function downloadArrayBuffer(buffer: ArrayBuffer, filename: string, mimeType: string) {
		const blob = new Blob([buffer], { type: mimeType });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	function toWorkerSpec(item: PdfPageItem): WorkerPageSpec {
		return {
			kind: item.kind,
			sourceId: item.sourceId,
			sourcePageIndex: item.sourcePageIndex,
			rotationDelta: item.rotationDelta
		};
	}

	function isPdfFile(file: File): boolean {
		return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
	}

	// Only activate file drop overlay when dragging OS files (ignore PageGrid internal drags)
	function onWorkspaceDragEnter(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		dragDepth++;
		if (!isExporting) isDraggingFiles = true;
	}

	function onWorkspaceDragOver(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
	}

	function onWorkspaceDragLeave(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) isDraggingFiles = false;
	}

	function onWorkspaceDrop(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		dragDepth = 0;
		isDraggingFiles = false;
		if (!isExporting) {
			void handleFiles(e.dataTransfer?.files ?? null);
		}
	}

	async function handleFiles(fileList: FileList | null) {
		if (!fileList || !worker) return;
		errorMessage = null;
		statusMessage = null;

		const files = Array.from(fileList);
		const supportedFiles = files.filter((f) => isPdfFile(f) || isImageFile(f));

		if (supportedFiles.length === 0) {
			errorMessage =
				'Please select valid PDF (.pdf) or image (.jpg, .png, .webp, .avif, .gif, .bmp) files.';
			return;
		}

		if (supportedFiles.length < files.length) {
			errorMessage = 'Some unsupported files were skipped. Only PDF and image files are accepted.';
		}

		for (const file of supportedFiles) {
			if (isPdfFile(file)) {
				await ingestPdfFile(file);
			} else {
				await ingestImageFile(file);
			}
		}
	}

	async function ingestPdfFile(file: File) {
		if (!worker) return;

		const sourceId = crypto.randomUUID();
		const colorIndex = nextColorIndex++;
		const rawBuffer = await file.arrayBuffer();
		const workerBuffer = rawBuffer.slice(0);
		const controller = new AbortController();

		previewControllers.set(sourceId, controller);

		const newSource: SourcePdfMeta = {
			id: sourceId,
			kind: 'pdf',
			name: file.name,
			size: file.size,
			pageCount: 0,
			colorIndex
		};
		sources = [...sources, newSource];

		worker.postMessage(
			{
				type: 'register-source',
				requestId: crypto.randomUUID(),
				sourceId,
				name: file.name,
				buffer: workerBuffer
			},
			[workerBuffer]
		);

		try {
			await renderPdfThumbnails(rawBuffer, {
				maxDimension: 280,
				signal: controller.signal,
				onMeta: (pageCount) => {
					sources = sources.map((s) => (s.id === sourceId ? { ...s, pageCount } : s));

					const placeholders: PdfPageItem[] = Array.from({ length: pageCount }, (_, i) => ({
						id: crypto.randomUUID(),
						kind: 'pdf',
						sourceId,
						sourceName: file.name,
						colorIndex,
						sourcePageIndex: i,
						originalRotation: 0,
						rotationDelta: 0,
						selected: false,
						width: 595,
						height: 842,
						thumbnailUrl: null,
						thumbnailStatus: 'pending'
					}));

					pages = [...pages, ...placeholders];
				},
				onPage: (preview) => {
					const idx = pages.findIndex(
						(p) => p.sourceId === sourceId && p.sourcePageIndex === preview.pageIndex
					);
					if (idx === -1) {
						URL.revokeObjectURL(preview.thumbnailUrl);
						return;
					}

					const previousUrl = pages[idx].thumbnailUrl;
					if (previousUrl) URL.revokeObjectURL(previousUrl);

					pages[idx] = {
						...pages[idx],
						width: preview.width,
						height: preview.height,
						originalRotation: preview.originalRotation,
						thumbnailUrl: preview.thumbnailUrl,
						thumbnailStatus: 'ready'
					};
				},
				onPageError: (pageIndex) => {
					const idx = pages.findIndex(
						(p) => p.sourceId === sourceId && p.sourcePageIndex === pageIndex
					);
					if (idx !== -1) {
						pages[idx] = { ...pages[idx], thumbnailStatus: 'error' };
					}
				}
			});
		} catch (err) {
			if (!controller.signal.aborted) {
				cleanupSource(sourceId, true);
				errorMessage = err instanceof Error ? err.message : `Failed to read "${file.name}".`;
			}
		} finally {
			previewControllers.delete(sourceId);
		}
	}

	async function ingestImageFile(file: File) {
		if (!worker) return;

		const sourceId = crypto.randomUUID();
		const colorIndex = nextColorIndex++;

		const newSource: SourcePdfMeta = {
			id: sourceId,
			kind: 'image',
			name: file.name,
			size: file.size,
			pageCount: 1,
			colorIndex
		};
		sources = [...sources, newSource];

		try {
			const prepared = await prepareImageForPdf(file);

			// Bail out cleanly if the user cleared or removed this file during decoding
			if (!sources.some((s) => s.id === sourceId)) {
				URL.revokeObjectURL(prepared.thumbnailUrl);
				return;
			}

			sources = sources.map((s) =>
				s.id === sourceId
					? {
							...s,
							size: prepared.originalSize,
							compactSize: prepared.compactSize,
							pageCount: 1
						}
					: s
			);

			const pageItem: PdfPageItem = {
				id: crypto.randomUUID(),
				kind: 'image',
				sourceId,
				sourceName: file.name,
				colorIndex,
				sourcePageIndex: 0,
				originalRotation: 0,
				rotationDelta: 0,
				selected: false,
				width: prepared.width,
				height: prepared.height,
				thumbnailUrl: prepared.thumbnailUrl,
				thumbnailStatus: 'ready'
			};

			pages = [...pages, pageItem];

			const transfer: Transferable[] = [prepared.originalBuffer];
			if (prepared.compactBuffer) {
				transfer.push(prepared.compactBuffer);
			}

			worker.postMessage(
				{
					type: 'register-image',
					requestId: crypto.randomUUID(),
					sourceId,
					name: file.name,
					mimeType: prepared.mimeType,
					width: prepared.width,
					height: prepared.height,
					originalBuffer: prepared.originalBuffer,
					compactBuffer: prepared.compactBuffer
				},
				transfer
			);
		} catch (err) {
			cleanupSource(sourceId, false);
			errorMessage = err instanceof Error ? err.message : `Failed to process "${file.name}".`;
		}
	}

	function cleanupSource(sourceId: string, notifyWorker: boolean) {
		const controller = previewControllers.get(sourceId);
		if (controller) {
			controller.abort();
			previewControllers.delete(sourceId);
		}

		const removedPages = pages.filter((p) => p.sourceId === sourceId);
		revokeThumbnails(removedPages);

		pages = pages.filter((p) => p.sourceId !== sourceId);
		sources = sources.filter((s) => s.id !== sourceId);
		registeredSourceIds = registeredSourceIds.filter((id) => id !== sourceId);

		if (notifyWorker && worker) {
			worker.postMessage({
				type: 'remove-source',
				requestId: crypto.randomUUID(),
				sourceId
			});
		}
	}

	function clearAll() {
		for (const controller of previewControllers.values()) {
			controller.abort();
		}
		previewControllers.clear();

		revokeThumbnails(pages);
		pages = [];
		sources = [];
		registeredSourceIds = [];
		outputName = '';
		exportTab = 'merge';
		showSourceList = true;
		imageSettingsOpen = true;
		errorMessage = null;
		statusMessage = null;
		exportProgress = null;

		worker?.postMessage({
			type: 'reset',
			requestId: crypto.randomUUID()
		});
	}

	function handleReorder(fromIndex: number, toIndex: number) {
		if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
		if (fromIndex >= pages.length || toIndex >= pages.length) return;

		const next = [...pages];
		const [moved] = next.splice(fromIndex, 1);
		next.splice(toIndex, 0, moved);
		pages = next;
	}

	function handleRotatePage(pageId: string, delta: number) {
		pages = pages.map((p) =>
			p.id === pageId ? { ...p, rotationDelta: (((p.rotationDelta + delta) % 360) + 360) % 360 } : p
		);
	}

	function rotateTargetPages(delta: number) {
		const hasSelection = selectedPages.length > 0;
		pages = pages.map((p) => {
			if (hasSelection && !p.selected) return p;
			return { ...p, rotationDelta: (((p.rotationDelta + delta) % 360) + 360) % 360 };
		});
	}

	function handleToggleSelect(pageId: string) {
		pages = pages.map((p) => (p.id === pageId ? { ...p, selected: !p.selected } : p));
	}

	function toggleSelectAll() {
		const nextState = !allSelected;
		pages = pages.map((p) => ({ ...p, selected: nextState }));
	}

	function handleRemovePage(pageId: string) {
		const target = pages.find((p) => p.id === pageId);
		if (!target) return;
		if (target.thumbnailUrl) URL.revokeObjectURL(target.thumbnailUrl);

		pages = pages.filter((p) => p.id !== pageId);

		const stillUsed = pages.some((p) => p.sourceId === target.sourceId);
		if (!stillUsed) {
			cleanupSource(target.sourceId, true);
		}
	}

	function removeSelectedPages() {
		if (selectedPages.length === 0) return;
		revokeThumbnails(selectedPages);
		pages = pages.filter((p) => !p.selected);

		const usedSourceIds = new Set(pages.map((p) => p.sourceId));
		for (const src of sources) {
			if (!usedSourceIds.has(src.id)) {
				cleanupSource(src.id, true);
			}
		}
	}

	function parseCustomRanges(
		input: string,
		totalPages: number
	): { groups: number[][]; error: string | null } {
		const trimmed = input.trim();
		if (!trimmed) {
			return { groups: [], error: 'Enter at least one range (e.g., 1-2, 3, 4-5).' };
		}

		const parts = trimmed
			.split(',')
			.map((p) => p.trim())
			.filter((p) => p.length > 0);

		if (parts.length === 0) {
			return { groups: [], error: 'Enter at least one valid page range.' };
		}

		const groups: number[][] = [];
		const rangePattern = /^(\d+)(?:\s*-\s*(\d+))?$/;

		for (const part of parts) {
			const match = rangePattern.exec(part);
			if (!match) {
				return {
					groups: [],
					error: `Invalid format "${part}". Use single pages (3) or ranges (1-4).`
				};
			}

			const start = Number(match[1]);
			const end = match[2] ? Number(match[2]) : start;

			if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
				return {
					groups: [],
					error: `Range "${part}" is out of bounds (available: 1–${totalPages}).`
				};
			}

			if (start > end) {
				return {
					groups: [],
					error: `Range "${part}" must go from smaller to larger page number.`
				};
			}

			const indices: number[] = [];
			for (let num = start; num <= end; num++) {
				indices.push(num - 1);
			}
			groups.push(indices);
		}

		return { groups, error: null };
	}

	function exportMergedPdf(onlySelected: boolean) {
		if (!worker || !allSourcesReady) return;
		const targetPages = onlySelected ? selectedPages : pages;
		if (targetPages.length === 0) return;

		errorMessage = null;
		statusMessage = null;
		isExporting = true;
		exportProgress = 'Preparing PDF...';

		const baseName = stripSupportedExt(outputName.trim() || defaultOutputName);
		const filename = onlySelected ? `${baseName}-selected.pdf` : `${baseName}.pdf`;

		worker.postMessage({
			type: 'build-pdf',
			requestId: crypto.randomUUID(),
			outputName: filename,
			pages: targetPages.map(toWorkerSpec),
			imageLayout: $state.snapshot(imageLayout)
		});
	}

	function exportSplitZip() {
		if (!worker || !allSourcesReady || pages.length === 0) return;

		errorMessage = null;
		statusMessage = null;

		const baseName = splitBaseName;
		const groups: SplitGroupSpec[] = [];

		if (splitMode === 'single') {
			for (let i = 0; i < pages.length; i++) {
				groups.push({
					filename: `${baseName}_page-${i + 1}.pdf`,
					pages: [toWorkerSpec(pages[i])]
				});
			}
		} else if (splitMode === 'fixed') {
			const chunkSize = Math.max(1, Math.floor(pagesPerSplit || 1));
			for (let i = 0; i < pages.length; i += chunkSize) {
				const slice = pages.slice(i, i + chunkSize);
				const startNum = i + 1;
				const endNum = i + slice.length;
				groups.push({
					filename:
						startNum === endNum
							? `${baseName}_page-${startNum}.pdf`
							: `${baseName}_pages-${startNum}-${endNum}.pdf`,
					pages: slice.map(toWorkerSpec)
				});
			}
		} else {
			if (rangePreview.error || rangePreview.groups.length === 0) {
				errorMessage = rangePreview.error ?? 'Invalid custom ranges.';
				return;
			}

			for (const indices of rangePreview.groups) {
				const startNum = indices[0] + 1;
				const endNum = indices[indices.length - 1] + 1;
				groups.push({
					filename:
						startNum === endNum
							? `${baseName}_page-${startNum}.pdf`
							: `${baseName}_pages-${startNum}-${endNum}.pdf`,
					pages: indices.map((idx) => toWorkerSpec(pages[idx]))
				});
			}
		}

		isExporting = true;
		exportProgress = `Preparing ${groups.length} split PDF(s)...`;

		worker.postMessage({
			type: 'split-zip',
			requestId: crypto.randomUUID(),
			zipName: `${baseName}-split.zip`,
			groups,
			imageLayout: $state.snapshot(imageLayout)
		});
	}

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
</script>

<svelte:window onkeydown={handleModalKeydown} />

<input
	bind:this={fileInputEl}
	type="file"
	accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp,.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp"
	multiple
	class="hidden"
	onchange={(e) => {
		void handleFiles(e.currentTarget.files);
		e.currentTarget.value = '';
	}}
/>

<div
	class="mx-auto w-full px-4 sm:px-6 {!hasWorkspaceData ? 'max-w-6xl py-8' : 'max-w-7xl py-4'}"
>
	{#if !hasWorkspaceData}
		<header class="mb-6 text-center">
			<h1 class="text-3xl font-bold tracking-tight text-slate-900">PDF Toolkit</h1>
			<p class="mt-2 text-sm text-slate-600">
				Merge, split, rotate, reorder PDFs, and convert images to PDF directly in your browser. 100%
				private with zero server uploads.
			</p>
		</header>
	{/if}

	<!-- Feedback Banners -->
	{#if errorMessage}
		<div
			role="alert"
			class="mb-3 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 sm:text-sm"
		>
			<span>{errorMessage}</span>
			<button
				type="button"
				onclick={() => (errorMessage = null)}
				aria-label="Dismiss error"
				class="shrink-0 cursor-pointer text-xs font-semibold text-red-600 hover:text-red-800"
			>
				Dismiss
			</button>
		</div>
	{/if}

	{#if statusMessage}
		<div
			class="mb-3 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 sm:text-sm"
		>
			<span>{statusMessage}</span>
			<button
				type="button"
				onclick={() => (statusMessage = null)}
				aria-label="Dismiss message"
				class="shrink-0 cursor-pointer text-xs font-semibold text-emerald-700 hover:text-emerald-900"
			>
				Dismiss
			</button>
		</div>
	{/if}

	{#if pages.length === 0 && sources.length === 0}
		<!-- Initial Empty Dropzone -->
		<button
			type="button"
			onclick={() => fileInputEl?.click()}
			ondragover={(e) => {
				e.preventDefault();
				isDraggingFiles = true;
			}}
			ondragleave={() => (isDraggingFiles = false)}
			ondrop={(e) => {
				e.preventDefault();
				isDraggingFiles = false;
				void handleFiles(e.dataTransfer?.files ?? null);
			}}
			class="flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition {isDraggingFiles
				? 'border-indigo-500 bg-indigo-50'
				: 'border-slate-300 bg-white hover:border-indigo-400 hover:bg-slate-50/80'}"
		>
			<div
				class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-600/15"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-7 w-7"
					aria-hidden="true"
				>
					<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
					<path d="M14 2v4a2 2 0 0 0 2 2h4" />
					<path d="M10 9H8" />
					<path d="M16 13H8" />
					<path d="M16 17H8" />
				</svg>
			</div>
			<p class="text-base font-semibold text-slate-800">
				Drag &amp; drop PDF or image files here, or click to browse
			</p>
			<p class="mt-1.5 text-xs text-slate-500">
				Accepts .pdf, .jpg, .png, .webp, .avif, .gif, and .bmp — mix documents and photos freely
			</p>
		</button>
	{:else}
		<!-- Active Workspace (Whole-page file dropzone) -->
		<div
			role="region"
			aria-label="PDF workspace"
			ondragenter={onWorkspaceDragEnter}
			ondragover={onWorkspaceDragOver}
			ondragleave={onWorkspaceDragLeave}
			ondrop={onWorkspaceDrop}
			class="relative space-y-4"
		>
			{#if isDraggingFiles}
				<div
					class="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-indigo-500 bg-indigo-50/90 backdrop-blur-[2px]"
				>
					<div class="rounded-xl bg-white px-6 py-4 text-center shadow-lg ring-1 ring-indigo-200">
						<p class="text-sm font-bold text-indigo-700">Drop PDF or image files to add them</p>
						<p class="mt-0.5 text-xs text-slate-500">
							New pages are appended to the end of your grid
						</p>
					</div>
				</div>
			{/if}

			<!-- Compact Top Bar + Collapsible Source Chips -->
			<div class="rounded-xl border border-slate-200 bg-white shadow-sm">
				<div class="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
					<div class="flex min-w-0 flex-wrap items-center gap-2">
						<span class="text-sm font-bold text-slate-900 tabular-nums">
							{pages.length} page{pages.length === 1 ? '' : 's'}
						</span>
						<span class="text-xs text-slate-400">·</span>
						<span class="text-xs font-medium text-slate-600 tabular-nums">
							{sources.length} source file{sources.length === 1 ? '' : 's'}
						</span>

						{#if !allSourcesReady}
							<span
								class="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20"
							>
								<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500"></span>
								Preparing…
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
							onclick={() => (showSourceList = !showSourceList)}
							class="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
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
							disabled={isExporting}
							onclick={() => fileInputEl?.click()}
							class="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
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
							disabled={isExporting}
							onclick={clearAll}
							class="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
						>
							Clear All
						</button>
					</div>
				</div>

				{#if showSourceList}
					<div
						class="max-h-24 overflow-y-auto border-t border-slate-100 bg-slate-50/50 px-4 py-2.5"
					>
						<div class="flex flex-wrap gap-2">
							{#each sources as src (src.id)}
								<div
									class="inline-flex max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ring-1 ring-inset {getBadgeClass(
										src.colorIndex
									)}"
								>
									{#if !registeredSourceIds.includes(src.id)}
										<span
											class="h-2 w-2 shrink-0 animate-pulse rounded-full bg-current opacity-60"
											aria-hidden="true"
										></span>
									{/if}

									<span class="max-w-48 truncate" title={src.name}>{src.name}</span>
									<span class="tabular-nums opacity-75">
										{src.kind === 'image'
											? 'img'
											: src.pageCount > 0
												? `${src.pageCount}p`
												: '...'} · {formatBytes(
											src.kind === 'image' &&
												imageLayout.quality === 'compact' &&
												src.compactSize !== undefined
												? src.compactSize
												: src.size
										)}
									</span>
									<button
										type="button"
										disabled={isExporting}
										aria-label={`Remove ${src.name}`}
										title="Remove file"
										onclick={() => cleanupSource(src.id, true)}
										class="cursor-pointer rounded p-0.5 opacity-70 transition hover:bg-black/10 hover:opacity-100 disabled:cursor-not-allowed"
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
						</div>
					</div>
				{/if}
			</div>

			<!-- Two-Column Studio Workspace -->
			<div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
				<!-- Left Main Column: Page Selection Toolbar + Thumbnail Grid -->
				<div class="min-w-0 space-y-3">
					<!-- Sticky Selection & Rotate Bar -->
					<div
						class="sticky top-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 shadow-sm backdrop-blur-sm"
					>
						<div class="flex flex-wrap items-center gap-2 text-xs">
							<button
								type="button"
								disabled={isExporting || pages.length === 0}
								onclick={toggleSelectAll}
								class="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
							>
								{allSelected ? 'Deselect All' : 'Select All'}
							</button>

							{#if selectedPages.length > 0}
								<span
									class="rounded-full bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/15 tabular-nums"
								>
									{selectedPages.length} selected
								</span>
							{:else}
								<span class="hidden text-slate-400 sm:inline">
									Drag to reorder · click thumbnails to select
								</span>
							{/if}
						</div>

						<div class="flex flex-wrap items-center gap-1.5 text-xs">
							<button
								type="button"
								disabled={isExporting || pages.length === 0}
								title={`Rotate ${selectedPages.length > 0 ? 'selected' : 'all'} pages left 90°`}
								onclick={() => rotateTargetPages(-90)}
								class="cursor-pointer inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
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
								<span class="hidden sm:inline">
									{selectedPages.length > 0 ? 'Selected' : 'All'}
								</span>
							</button>

							<button
								type="button"
								disabled={isExporting || pages.length === 0}
								title={`Rotate ${selectedPages.length > 0 ? 'selected' : 'all'} pages right 90°`}
								onclick={() => rotateTargetPages(90)}
								class="cursor-pointer inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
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
								<span class="hidden sm:inline">
									{selectedPages.length > 0 ? 'Selected' : 'All'}
								</span>
							</button>

							{#if selectedPages.length > 0}
								<button
									type="button"
									disabled={isExporting}
									onclick={removeSelectedPages}
									class="cursor-pointer inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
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
										<path d="M3 6h18" />
										<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
										<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
									</svg>
									Delete ({selectedPages.length})
								</button>
							{/if}
						</div>
					</div>

					<!-- Initial Reading State or Page Grid -->
					{#if pages.length === 0}
						<div
							class="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center"
						>
							<div
								class="mb-3 h-7 w-7 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600"
								aria-hidden="true"
							></div>
							<p class="text-sm font-semibold text-slate-800">Reading pages locally…</p>
							<p class="mt-1 text-xs text-slate-500">
								Thumbnails appear automatically as soon as your files are decoded.
							</p>
						</div>
					{:else}
						<PageGrid
							{pages}
							disabled={isExporting}
							onreorder={handleReorder}
							onrotate={handleRotatePage}
							ontoggleSelect={handleToggleSelect}
							onremove={handleRemovePage}
						/>
					{/if}
				</div>

				<!-- Right Sticky Sidebar: Export Controls + Image Settings -->
				<aside
					bind:this={exportPanelEl}
					id="export-panel"
					class="space-y-4 lg:sticky lg:top-3"
				>
					<!-- Unified Tabbed Export Panel -->
					<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
						<div
							role="tablist"
							aria-label="Export mode"
							class="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
						>
							<button
								id="tab-merge"
								type="button"
								role="tab"
								aria-selected={exportTab === 'merge'}
								aria-controls="panel-merge"
								onclick={() => (exportTab = 'merge')}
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
								onclick={() => (exportTab = 'split')}
								class="cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-semibold transition {exportTab ===
								'split'
									? 'bg-white text-slate-900 shadow-sm'
									: 'text-slate-600 hover:text-slate-900'}"
							>
								Split ZIP
							</button>
						</div>

						{#if exportTab === 'merge'}
							<div
								id="panel-merge"
								role="tabpanel"
								aria-labelledby="tab-merge"
								class="mt-4 space-y-3.5"
							>
								<p class="text-xs leading-relaxed text-slate-500">
									Exports the current page order, rotations, and image settings into one PDF.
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
											bind:value={outputName}
											disabled={isExporting}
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

								<div class="space-y-2 pt-0.5">
									<button
										type="button"
										disabled={isExporting || !allSourcesReady || pages.length === 0}
										onclick={() => exportMergedPdf(false)}
										class="cursor-pointer flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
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
										Download PDF ({pages.length}p)
									</button>

									{#if selectedPages.length > 0}
										<button
											type="button"
											disabled={isExporting || !allSourcesReady}
											onclick={() => exportMergedPdf(true)}
											class="cursor-pointer w-full rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40"
										>
											Extract Selected Only ({selectedPages.length}p)
										</button>
									{/if}

									{#if mergeDisabledReason}
										<p class="text-center text-[11px] text-slate-500">{mergeDisabledReason}</p>
									{/if}
								</div>
							</div>
						{:else}
							<div
								id="panel-split"
								role="tabpanel"
								aria-labelledby="tab-split"
								class="mt-4 space-y-3.5"
							>
								<p class="text-xs leading-relaxed text-slate-500">
									Splits pages in the current grid order into multiple PDFs bundled in one .ZIP.
								</p>

								<div>
									<span class="mb-1.5 block text-xs font-medium text-slate-700">Split Mode</span>
									<div class="grid grid-cols-3 gap-1">
										<button
											type="button"
											disabled={isExporting}
											onclick={() => (splitMode = 'single')}
											class="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-semibold transition {splitMode ===
											'single'
												? 'bg-indigo-600 text-white'
												: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
										>
											1 / PDF
										</button>
										<button
											type="button"
											disabled={isExporting}
											onclick={() => (splitMode = 'fixed')}
											class="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-semibold transition {splitMode ===
											'fixed'
												? 'bg-indigo-600 text-white'
												: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
										>
											Every N
										</button>
										<button
											type="button"
											disabled={isExporting}
											onclick={() => (splitMode = 'ranges')}
											class="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-semibold transition {splitMode ===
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
											max={Math.max(1, pages.length)}
											disabled={isExporting}
											bind:value={pagesPerSplit}
											class="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-center text-xs text-slate-900 tabular-nums focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
										/>
									</div>
								{:else if splitMode === 'ranges'}
									<div>
										<label for="custom-ranges" class="mb-1 block text-xs font-medium text-slate-700">
											Custom Ranges
										</label>
										<input
											id="custom-ranges"
											type="text"
											disabled={isExporting}
											bind:value={customRanges}
											placeholder="e.g., 1-2, 3, 4-5"
											class="w-full rounded-lg border px-3 py-1.5 font-mono text-xs text-slate-900 focus:ring-2 focus:outline-none {rangePreview.error
												? 'border-red-300 focus:border-red-500 focus:ring-red-500/20'
												: 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-500/20'}"
										/>
										{#if rangePreview.error}
											<p class="mt-1 text-[11px] font-medium text-red-600">
												{rangePreview.error}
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
											bind:value={outputName}
											disabled={isExporting}
											placeholder={sources.length === 1 ? stripSupportedExt(sources[0].name) : 'pdf'}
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
										Creates <strong class="text-slate-900">{pages.length}</strong> separate PDF
										file{pages.length === 1 ? '' : 's'} (1 page each).
									{:else if splitMode === 'fixed'}
										Creates <strong class="text-slate-900">{fixedSplitCount}</strong> PDF
										file{fixedSplitCount === 1 ? '' : 's'} (up to
										{Math.max(1, Math.floor(pagesPerSplit || 1))}p each).
									{:else if !rangePreview.error}
										Creates <strong class="text-slate-900">{rangePreview.groups.length}</strong> PDF
										file{rangePreview.groups.length === 1 ? '' : 's'} from your ranges.
									{:else}
										Enter valid ranges between 1 and {pages.length}.
									{/if}
									<span class="mt-0.5 block truncate font-mono text-[10px] text-slate-400">
										{splitZipPreviewName}
									</span>
								</div>

								<div class="space-y-1.5">
									<button
										type="button"
										disabled={isExporting ||
											!allSourcesReady ||
											pages.length === 0 ||
											(splitMode === 'ranges' && Boolean(rangePreview.error))}
										onclick={exportSplitZip}
										class="cursor-pointer flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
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
								class="mt-3.5 flex items-center gap-2.5 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2.5 text-xs font-medium text-indigo-800"
							>
								<span
									class="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600"
									aria-hidden="true"
								></span>
								<span class="truncate">{exportProgress ?? 'Processing…'}</span>
							</div>
						{/if}
					</div>

					<!-- Collapsible Image Page Settings -->
					{#if hasImageSources}
						<div class="rounded-xl border border-indigo-200/80 bg-white shadow-sm">
							<button
								type="button"
								aria-expanded={imageSettingsOpen}
								onclick={() => (imageSettingsOpen = !imageSettingsOpen)}
								class="cursor-pointer flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
							>
								<div class="min-w-0">
									<div class="flex flex-wrap items-center gap-1.5">
										<h3 class="text-xs font-bold tracking-wide text-slate-800 uppercase">
											Image Settings ({imageSources.length})
										</h3>
										{#if imageSizeStats.readyCount > 0 && imageLayout.quality === 'compact' && imageSizeStats.savedBytes > 0}
											<span
												class="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 tabular-nums"
											>
												−{imageSizeStats.savedPercent}%
											</span>
										{/if}
									</div>
									<p class="mt-0.5 truncate text-[11px] text-slate-500">
										{imageLayout.pageSize === 'fit'
											? 'Fit to Image'
											: `${imageLayout.pageSize.toUpperCase()} · ${imageLayout.orientation}`} ·
										{imageLayout.quality === 'compact' ? 'Compact' : 'Original'}
									</p>
								</div>

								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									class="h-4 w-4 shrink-0 text-slate-400 transition-transform {imageSettingsOpen
										? 'rotate-180'
										: ''}"
									aria-hidden="true"
								>
									<path d="m6 9 6 6 6-6" />
								</svg>
							</button>

							{#if imageSettingsOpen}
								<div class="space-y-3.5 border-t border-slate-100 px-4 pt-3.5 pb-4">
									{#if hasPdfSources}
										<p class="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500">
											Applies to image pages only; PDF pages keep their native size.
										</p>
									{/if}

									<!-- Photo Quality -->
									<div>
										<span class="mb-1.5 block text-xs font-medium text-slate-700">
											Photo Quality
										</span>
										<div class="grid grid-cols-2 gap-1.5">
											<button
												type="button"
												disabled={isExporting}
												onclick={() => (imageLayout.quality = 'compact')}
												class="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition {imageLayout.quality ===
												'compact'
													? 'bg-indigo-600 text-white'
													: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
											>
												Compact
											</button>
											<button
												type="button"
												disabled={isExporting}
												onclick={() => (imageLayout.quality = 'original')}
												class="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition {imageLayout.quality ===
												'original'
													? 'bg-indigo-600 text-white'
													: 'bg-slate-100 text-slate-700 hover:bg-slate-200'}"
											>
												Original
											</button>
										</div>
										<p class="mt-1 flex flex-wrap justify-between gap-1 text-[10px] text-slate-400">
											<span>
												{imageLayout.quality === 'compact'
													? 'JPEG ~80%, max 1600px'
													: 'Full original resolution'}
											</span>
											{#if imageSizeStats.readyCount > 0}
												<span class="font-medium text-indigo-600 tabular-nums">
													{#if imageLayout.quality === 'compact' && imageSizeStats.savedBytes > 0}
														{formatBytes(imageSizeStats.originalTotal)} →
														{formatBytes(imageSizeStats.compactTotal)}
													{:else}
														{formatBytes(imageSizeStats.originalTotal)}
													{/if}
												</span>
											{/if}
										</p>
									</div>

									<!-- Page Size -->
									<div>
										<span class="mb-1.5 block text-xs font-medium text-slate-700">Page Size</span>
										<div class="flex flex-wrap gap-1.5">
											{#each pageSizeOptions as opt (opt.value)}
												<button
													type="button"
													disabled={isExporting}
													onclick={() => (imageLayout.pageSize = opt.value)}
													class="cursor-pointer flex-1 rounded-lg px-2 py-1.5 text-xs font-medium whitespace-nowrap transition {imageLayout.pageSize ===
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
													disabled={isExporting || imageLayout.pageSize === 'fit'}
													onclick={() => (imageLayout.orientation = opt.value)}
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
													disabled={isExporting}
													onclick={() => (imageLayout.margin = opt.value)}
													class="cursor-pointer rounded-lg px-2 py-1.5 text-xs font-medium transition {imageLayout.margin ===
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
													disabled={isExporting || imageLayout.pageSize === 'fit'}
													onclick={() => (imageLayout.fitMode = opt.value)}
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
					{/if}
				</aside>
			</div>

			<!-- Mobile Quick Jump to Export Panel -->
			{#if pages.length > 0}
				<div
					class="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-900/95 px-4 py-2.5 text-white shadow-lg backdrop-blur-sm lg:hidden"
				>
					<div class="min-w-0 text-xs">
						<span class="font-semibold tabular-nums">
							{pages.length} page{pages.length === 1 ? '' : 's'}
						</span>
						{#if selectedPages.length > 0}
							<span class="ml-1.5 text-indigo-300 tabular-nums">
								({selectedPages.length} selected)
							</span>
						{/if}
					</div>
					<button
						type="button"
						onclick={scrollToExport}
						class="cursor-pointer shrink-0 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400"
					>
						Export ↓
					</button>
				</div>
			{/if}
		</div>
	{/if}
</div>

<!-- Leave Confirmation Modal -->
{#if showLeaveModal}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			tabindex="-1"
			aria-label="Cancel navigation"
			onclick={cancelLeave}
			class="fixed inset-0 cursor-pointer bg-slate-900/50 backdrop-blur-sm"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="leave-modal-title"
			class="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
		>
			<div class="flex items-start gap-3">
				<div
					class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-5 w-5"
						aria-hidden="true"
					>
						<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
						<path d="M12 9v4" />
						<path d="M12 17h.01" />
					</svg>
				</div>

				<div class="flex-1">
					<h2 id="leave-modal-title" class="text-base font-bold text-slate-900">
						Leave toolkit and reset workspace?
					</h2>
					<p class="mt-1.5 text-sm leading-relaxed text-slate-600">
						You currently have <strong>{sources.length} file(s)</strong> ({pages.length} pages)
						loaded in memory. Navigating away will terminate the local worker and discard your
						current order, rotations, and image settings.
					</p>
					<p class="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
						Tip: Stay on this page and download your merged PDF or split ZIP archive first if you
						want to keep your changes.
					</p>
				</div>
			</div>

			<div class="mt-5 flex flex-wrap justify-end gap-2">
				<button
					type="button"
					onclick={cancelLeave}
					class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
				>
					Stay &amp; Keep Files
				</button>
				<button
					type="button"
					onclick={confirmLeave}
					class="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-red-700"
				>
					Leave &amp; Reset
				</button>
			</div>
		</div>
	</div>
{/if}
